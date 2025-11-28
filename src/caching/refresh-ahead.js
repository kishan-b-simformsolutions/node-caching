const memoryCache = require('./memory-cache');
const redisCache = require('./redis-cache');
const database = require('../config/database');


class RefreshAheadStrategy {
    constructor(options = {}) {
        this.useRedis = options.useRedis !== false;
        this.useMemory = options.useMemory !== false;
        this.ttl = options.ttl || 600; // 10 minutes default
        this.keyPrefix = options.keyPrefix || 'refresh-ahead:';
        this.refreshThreshold = options.refreshThreshold || 0.2; // Refresh when 20% TTL remaining
        this.refreshInterval = options.refreshInterval || 60000; // Check every minute
        this.maxConcurrentRefresh = options.maxConcurrentRefresh || 5;
        
        this.accessTracker = new Map();
        this.refreshQueue = new Set();
        this.refreshTimer = null;
        this.activeRefreshes = 0;
        
        this.stats = {
            reads: 0,
            writes: 0,
            cacheHits: 0,
            cacheMisses: 0,
            refreshes: 0,
            proactiveRefreshes: 0,
            dbQueries: 0,
            errors: 0
        };
        
        this.startRefreshProcess();
        
    }

    getCacheKey(key) {
        return `${this.keyPrefix}${key}`;
    }

    startRefreshProcess() {
        if (this.refreshTimer) {
            clearInterval(this.refreshTimer);
        }
        
        this.refreshTimer = setInterval(async () => {
            await this.processRefreshQueue();
        }, this.refreshInterval);
        
    }

    stopRefreshProcess() {
        if (this.refreshTimer) {
            clearInterval(this.refreshTimer);
            this.refreshTimer = null;
            console.log('⏹️  Refresh-Ahead process stopped');
        }
    }

    trackAccess(key) {
        const now = Date.now();
        const access = this.accessTracker.get(key) || { count: 0, lastAccess: now, firstAccess: now };
        
        access.count++;
        access.lastAccess = now;
        
        this.accessTracker.set(key, access);
        
        if (access.count === 1) {
            setTimeout(() => {
                const current = this.accessTracker.get(key);
                if (current && now - current.lastAccess > 3600000) {
                    this.accessTracker.delete(key);
                }
            }, 3600000);
        }
    }

    async shouldRefresh(key, cacheKey) {
        try {
            const access = this.accessTracker.get(key);
            if (!access || access.count < 2) {
                return false; // Not frequently accessed
            }
            
            if (this.useRedis && redisCache.isAvailable()) {
                const ttl = await redisCache.ttl(cacheKey);
                if (ttl > 0) {
                    const remainingRatio = ttl / this.ttl;
                    return remainingRatio <= this.refreshThreshold;
                }
            }
            
            if (this.useMemory) {
                const ttl = await memoryCache.ttl(cacheKey);
                if (ttl && ttl > 0) {
                    const remainingRatio = (ttl - Date.now()) / (this.ttl * 1000);
                    return remainingRatio <= this.refreshThreshold;
                }
            }
            
            return false;
        } catch (error) {
            console.warn(`⚠️  Error checking refresh condition for ${key}:`, error.message);
            return false;
        }
    }

    async read(key, fetchFunction) {
        const cacheKey = this.getCacheKey(key);
        this.stats.reads++;
        this.trackAccess(key);
        
        try {
            if (this.useMemory) {
                const memoryResult = await memoryCache.get(cacheKey);
                if (memoryResult !== null) {
                    this.stats.cacheHits++;
                    console.log(`✅ Refresh-Ahead MEMORY HIT: ${key}`);
                    
                    this.scheduleRefreshIfNeeded(key, cacheKey, fetchFunction);
                    
                    return {
                        data: memoryResult,
                        source: 'memory-cache',
                        cached: true
                    };
                }
            }

            if (this.useRedis && redisCache.isAvailable()) {
                try {
                    const redisResult = await redisCache.get(cacheKey);
                    if (redisResult !== null) {
                        this.stats.cacheHits++;
                        console.log(`✅ Refresh-Ahead REDIS HIT: ${key}`);
                        
                        if (this.useMemory) {
                            await memoryCache.set(cacheKey, redisResult, this.ttl);
                        }
                        
                        this.scheduleRefreshIfNeeded(key, cacheKey, fetchFunction);
                        
                        return {
                            data: redisResult,
                            source: 'redis-cache',
                            cached: true
                        };
                    }
                } catch (redisError) {
                    console.warn(`⚠️  Redis error in Refresh-Ahead read: ${redisError.message}`);
                }
            }

            console.log(`❌ Refresh-Ahead CACHE MISS: ${key}`);
            this.stats.cacheMisses++;
            
            const result = await this.fetchAndCache(key, cacheKey, fetchFunction);
            return result;
            
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Refresh-Ahead read error for key ${key}:`, error.message);
            throw error;
        }
    }

    async fetchAndCache(key, cacheKey, fetchFunction) {
        const startTime = Date.now();
        
        try {
            this.stats.dbQueries++;
            
            let dbResult;
            if (fetchFunction) {
                dbResult = await fetchFunction(key);
            } else {
                dbResult = await database.findUserById(key);
            }
            
            const dbDuration = Date.now() - startTime;
            
            if (dbResult !== null && dbResult !== undefined) {
                await this.setCaches(cacheKey, dbResult);
                
                return {
                    data: dbResult,
                    source: 'database',
                    cached: false,
                    dbDuration
                };
            }
            
            return {
                data: null,
                source: 'database',
                cached: false,
                dbDuration
            };
            
        } catch (error) {
            console.error(`❌ Refresh-Ahead fetch error for key ${key}:`, error.message);
            throw error;
        }
    }

    async scheduleRefreshIfNeeded(key, cacheKey, fetchFunction) {
        try {
            const needsRefresh = await this.shouldRefresh(key, cacheKey);
            if (needsRefresh && !this.refreshQueue.has(key)) {
                this.refreshQueue.add(key);
                console.log(`⏰ Refresh-Ahead scheduled refresh for: ${key}`);
                
                this.refreshQueue[key + '_fetchFunction'] = fetchFunction;
            }
        } catch (error) {
            console.warn(`⚠️  Error scheduling refresh for ${key}:`, error.message);
        }
    }

    async processRefreshQueue() {
        if (this.refreshQueue.size === 0 || this.activeRefreshes >= this.maxConcurrentRefresh) {
            return;
        }
        
        const keysToRefresh = Array.from(this.refreshQueue)
            .slice(0, this.maxConcurrentRefresh - this.activeRefreshes);
        
        for (const key of keysToRefresh) {
            this.refreshQueue.delete(key);
            this.proactiveRefresh(key);
        }
    }

    async proactiveRefresh(key) {
        if (this.activeRefreshes >= this.maxConcurrentRefresh) {
            return;
        }
        
        this.activeRefreshes++;
        
        try {
            const cacheKey = this.getCacheKey(key);
            const fetchFunction = this.refreshQueue[key + '_fetchFunction'];
            
            
            const result = await this.fetchAndCache(key, cacheKey, fetchFunction);
            
            if (result.data !== null) {
                this.stats.proactiveRefreshes++;
                console.log(`✅ Refresh-Ahead proactive refresh completed: ${key}`);
            }
            
            delete this.refreshQueue[key + '_fetchFunction'];
            
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Refresh-Ahead proactive refresh error for ${key}:`, error.message);
        } finally {
            this.activeRefreshes--;
        }
    }

    async write(key, data, updateData = null) {
        const cacheKey = this.getCacheKey(key);
        this.stats.writes++;
        
        try {
            let dbResult;
            const startTime = Date.now();
            
            if (updateData) {
                dbResult = await database.updateUser(key, updateData);
            } else {
                dbResult = await database.createUser(data);
            }
            
            const dbDuration = Date.now() - startTime;
            
            if (dbResult) {
                const actualKey = updateData ? key : dbResult.id;
                const actualCacheKey = this.getCacheKey(actualKey);
                
                await this.setCaches(actualCacheKey, dbResult);
                
                this.trackAccess(actualKey);
                
                console.log(`✅ Refresh-Ahead write completed: ${actualKey} (${dbDuration}ms)`);
                
                return {
                    data: dbResult,
                    success: true,
                    dbDuration
                };
            }
            
            throw new Error('Database write failed');
            
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Refresh-Ahead write error for key ${key}:`, error.message);
            throw error;
        }
    }

    async setCaches(cacheKey, data) {
        const promises = [];
        
        if (this.useMemory) {
            promises.push(
                memoryCache.set(cacheKey, data, this.ttl)
                    .catch(error => console.warn(`⚠️  Memory cache set failed: ${error.message}`))
            );
        }
        
        if (this.useRedis && redisCache.isAvailable()) {
            promises.push(
                redisCache.set(cacheKey, data, this.ttl)
                    .catch(error => console.warn(`⚠️  Redis cache set failed: ${error.message}`))
            );
        }
        
        return await Promise.allSettled(promises);
    }

    getStats() {
        const hitRate = this.stats.reads > 0 
            ? (this.stats.cacheHits / this.stats.reads * 100).toFixed(2)
            : 0;
            
        return {
            strategy: 'Refresh-Ahead',
            ...this.stats,
            hitRate: `${hitRate}%`,
            activeRefreshes: this.activeRefreshes,
            queuedRefreshes: this.refreshQueue.size,
            trackedItems: this.accessTracker.size,
            configuration: {
                useRedis: this.useRedis,
                useMemory: this.useMemory,
                ttl: this.ttl,
                keyPrefix: this.keyPrefix,
                refreshThreshold: this.refreshThreshold,
                refreshInterval: this.refreshInterval,
                maxConcurrentRefresh: this.maxConcurrentRefresh
            }
        };
    }

    getAccessTracking() {
        const tracking = Array.from(this.accessTracker.entries()).map(([key, data]) => ({
            key,
            accessCount: data.count,
            lastAccess: new Date(data.lastAccess).toISOString(),
            age: Date.now() - data.firstAccess
        }));
        
        return {
            totalTracked: tracking.length,
            items: tracking.sort((a, b) => b.accessCount - a.accessCount)
        };
    }

    async clear() {
        try {
            this.accessTracker.clear();
            this.refreshQueue.clear();
            
            const promises = [];
            
            if (this.useMemory) {
                const memoryKeys = memoryCache.getKeys().filter(key => key.startsWith(this.keyPrefix));
                for (const key of memoryKeys) {
                    promises.push(memoryCache.del(key));
                }
            }
            
            if (this.useRedis && redisCache.isAvailable()) {
                const redisKeys = await redisCache.getKeys(`${this.keyPrefix}*`);
                for (const key of redisKeys) {
                    promises.push(redisCache.del(key));
                }
            }
            
            await Promise.allSettled(promises);
            console.log('🧹 Refresh-Ahead cleared all cache entries and tracking');
            return true;
        } catch (error) {
            this.stats.errors++;
            console.error('❌ Refresh-Ahead clear error:', error.message);
            return false;
        }
    }

    resetStats() {
        this.stats = {
            reads: 0,
            writes: 0,
            cacheHits: 0,
            cacheMisses: 0,
            refreshes: 0,
            proactiveRefreshes: 0,
            dbQueries: 0,
            errors: 0
        };
    }

    destroy() {
        this.stopRefreshProcess();
        this.accessTracker.clear();
        this.refreshQueue.clear();
        console.log('💀 Refresh-Ahead strategy destroyed');
    }
}

const refreshAheadStrategy = new RefreshAheadStrategy();

process.on('SIGTERM', () => refreshAheadStrategy.destroy());
process.on('SIGINT', () => refreshAheadStrategy.destroy());

module.exports = {
    RefreshAheadStrategy,
    default: refreshAheadStrategy
};