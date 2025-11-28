const memoryCache = require('./memory-cache');
const redisCache = require('./redis-cache');
const database = require('../config/database');


class WriteThroughStrategy {
    constructor(options = {}) {
        this.useRedis = options.useRedis !== false;
        this.useMemory = options.useMemory !== false;
        this.ttl = options.ttl || 600; // 10 minutes default
        this.keyPrefix = options.keyPrefix || 'write-through:';
        
        this.stats = {
            reads: 0,
            writes: 0,
            cacheHits: 0,
            cacheMisses: 0,
            dbReads: 0,
            dbWrites: 0,
            errors: 0
        };
        
    }

    getCacheKey(key) {
        return `${this.keyPrefix}${key}`;
    }

    async read(key) {
        const cacheKey = this.getCacheKey(key);
        this.stats.reads++;
        
        try {
            if (this.useMemory) {
                const memoryResult = await memoryCache.get(cacheKey);
                if (memoryResult !== null) {
                    this.stats.cacheHits++;
                    console.log(`✅ Write-Through MEMORY HIT: ${key}`);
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
                        console.log(`✅ Write-Through REDIS HIT: ${key}`);
                        
                        if (this.useMemory) {
                            await memoryCache.set(cacheKey, redisResult, this.ttl);
                        }
                        
                        return {
                            data: redisResult,
                            source: 'redis-cache',
                            cached: true
                        };
                    }
                } catch (redisError) {
                    console.warn(`⚠️  Redis error in Write-Through read: ${redisError.message}`);
                }
            }

            console.log(`❌ Write-Through CACHE MISS: ${key}`);
            this.stats.cacheMisses++;
            this.stats.dbReads++;
            
            const startTime = Date.now();
            const dbResult = await database.findUserById(key);
            const dbDuration = Date.now() - startTime;
            
            if (dbResult) {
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
            this.stats.errors++;
            console.error(`❌ Write-Through read error for key ${key}:`, error.message);
            throw error;
        }
    }

    async write(key, data, updateData = null) {
        const cacheKey = this.getCacheKey(key);
        this.stats.writes++;
        
        const startTime = Date.now();
        let dbResult;
        let cacheResults = [];
        
        try {
            if (updateData) {
                dbResult = await database.updateUser(key, updateData);
                console.log(`📝 Write-Through DB UPDATE: ${key}`);
            } else {
                dbResult = await database.createUser(data);
                console.log(`📝 Write-Through DB CREATE: ${key}`);
            }
            
            this.stats.dbWrites++;
            const dbDuration = Date.now() - startTime;
            
            if (!dbResult) {
                throw new Error('Database write failed');
            }
            
            const actualKey = updateData ? key : dbResult.id;
            const actualCacheKey = this.getCacheKey(actualKey);
            
            await this.setCaches(actualCacheKey, dbResult);
            
            console.log(`✅ Write-Through completed: ${actualKey} (${dbDuration}ms)`);
            
            return {
                data: dbResult,
                success: true,
                dbDuration,
                cacheResults
            };
            
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Write-Through error for key ${key}:`, error.message);
            
            if (dbResult) {
                console.warn(`⚠️  Database write succeeded but cache update failed for ${key}`);
                return {
                    data: dbResult,
                    success: true,
                    warning: 'Cache update failed but database write succeeded',
                    error: error.message
                };
            }
            
            throw error;
        }
    }

    async delete(key) {
        const cacheKey = this.getCacheKey(key);
        
        try {
            const startTime = Date.now();
            
            const dbResult = await database.deleteUser(key);
            this.stats.dbWrites++;
            
            const dbDuration = Date.now() - startTime;
            
            if (dbResult) {
                await this.removeCaches(cacheKey);
                
                console.log(`🗑️  Write-Through DELETE completed: ${key} (${dbDuration}ms)`);
                return {
                    success: true,
                    dbDuration
                };
            } else {
                return {
                    success: false,
                    error: 'User not found'
                };
            }
            
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Write-Through delete error for key ${key}:`, error.message);
            throw error;
        }
    }

    async setCaches(cacheKey, data) {
        const promises = [];
        
        if (this.useMemory) {
            promises.push(
                memoryCache.set(cacheKey, data, this.ttl)
                    .then(result => ({ type: 'memory', success: result }))
                    .catch(error => ({ type: 'memory', success: false, error: error.message }))
            );
        }
        
        if (this.useRedis && redisCache.isAvailable()) {
            promises.push(
                redisCache.set(cacheKey, data, this.ttl)
                    .then(result => ({ type: 'redis', success: result }))
                    .catch(error => ({ type: 'redis', success: false, error: error.message }))
            );
        }
        
        const results = await Promise.allSettled(promises);
        return results.map(result => result.value || { success: false, error: result.reason });
    }

    async removeCaches(cacheKey) {
        const promises = [];
        
        if (this.useMemory) {
            promises.push(memoryCache.del(cacheKey));
        }
        
        if (this.useRedis && redisCache.isAvailable()) {
            promises.push(redisCache.del(cacheKey));
        }
        
        return await Promise.allSettled(promises);
    }

    async batchWrite(items) {
        const results = [];
        const errors = [];
        
        for (const item of items) {
            try {
                const result = await this.write(item.key, item.data, item.updateData);
                results.push({ key: item.key, ...result });
            } catch (error) {
                errors.push({ key: item.key, error: error.message });
            }
        }
        
        return {
            successful: results,
            failed: errors,
            totalProcessed: items.length
        };
    }

    getStats() {
        const hitRate = this.stats.reads > 0 
            ? (this.stats.cacheHits / this.stats.reads * 100).toFixed(2)
            : 0;
            
        return {
            strategy: 'Write-Through',
            ...this.stats,
            hitRate: `${hitRate}%`,
            configuration: {
                useRedis: this.useRedis,
                useMemory: this.useMemory,
                ttl: this.ttl,
                keyPrefix: this.keyPrefix
            }
        };
    }

    async clear() {
        try {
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
            console.log('🧹 Write-Through cleared all cache entries');
            return true;
        } catch (error) {
            this.stats.errors++;
            console.error('❌ Write-Through clear error:', error.message);
            return false;
        }
    }

    resetStats() {
        this.stats = {
            reads: 0,
            writes: 0,
            cacheHits: 0,
            cacheMisses: 0,
            dbReads: 0,
            dbWrites: 0,
            errors: 0
        };
    }
}

const writeThroughStrategy = new WriteThroughStrategy();

module.exports = {
    WriteThroughStrategy,
    default: writeThroughStrategy
};