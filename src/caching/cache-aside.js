const memoryCache = require('./memory-cache');
const redisCache = require('./redis-cache');
const database = require('../config/database');


class CacheAsideStrategy {
    constructor(options = {}) {
        this.useRedis = options.useRedis !== false;
        this.useMemory = options.useMemory !== false;
        this.ttl = options.ttl || 300; // 5 minutes default
        this.keyPrefix = options.keyPrefix || 'cache-aside:';
        this.stats = {
            requests: 0,
            cacheHits: 0,
            cacheMisses: 0,
            dbQueries: 0,
            errors: 0
        };
        
    }

    getCacheKey(key) {
        return `${this.keyPrefix}${key}`;
    }

    async get(key, fetchFunction) {
        const cacheKey = this.getCacheKey(key);
        this.stats.requests++;
        
        try {
            if (this.useMemory) {
                const memoryResult = await memoryCache.get(cacheKey);
                if (memoryResult !== null) {
                    this.stats.cacheHits++;
                    console.log(`✅ Cache-Aside MEMORY HIT: ${key}`);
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
                        console.log(`✅ Cache-Aside REDIS HIT: ${key}`);
                        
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
                    console.warn(`⚠️  Redis error in Cache-Aside, falling back: ${redisError.message}`);
                }
            }

            console.log(`❌ Cache-Aside MISS: ${key} - fetching from database`);
            this.stats.cacheMisses++;
            this.stats.dbQueries++;
            
            const startTime = Date.now();
            const dbResult = await fetchFunction(key);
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
            this.stats.errors++;
            console.error(`❌ Cache-Aside error for key ${key}:`, error.message);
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
        
        await Promise.allSettled(promises);
    }

    async invalidate(key) {
        const cacheKey = this.getCacheKey(key);
        const promises = [];
        
        try {
            if (this.useMemory) {
                promises.push(memoryCache.del(cacheKey));
            }
            
            if (this.useRedis && redisCache.isAvailable()) {
                promises.push(redisCache.del(cacheKey));
            }
            
            const results = await Promise.allSettled(promises);
            console.log(`🗑️  Cache-Aside invalidated: ${key}`);
            
            return results;
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Cache-Aside invalidation error for key ${key}:`, error.message);
            throw error;
        }
    }

    async mget(keys, fetchFunction) {
        const results = {};
        const uncachedKeys = [];
        
        for (const key of keys) {
            try {
                const result = await this.get(key, () => null); // Don't fetch yet
                if (result.data !== null) {
                    results[key] = result;
                } else {
                    uncachedKeys.push(key);
                }
            } catch (error) {
                uncachedKeys.push(key);
            }
        }
        
        if (uncachedKeys.length > 0 && fetchFunction) {
            try {
                const dbResults = await fetchFunction(uncachedKeys);
                
                for (const [key, data] of Object.entries(dbResults)) {
                    if (data !== null && data !== undefined) {
                        const cacheKey = this.getCacheKey(key);
                        await this.setCaches(cacheKey, data);
                        
                        results[key] = {
                            data,
                            source: 'database',
                            cached: false
                        };
                    }
                }
                
                this.stats.dbQueries++;
            } catch (error) {
                console.error('❌ Cache-Aside MGET database error:', error.message);
            }
        }
        
        return results;
    }

    async warmUp(data, ttl = null) {
        const actualTtl = ttl || this.ttl;
        const promises = [];
        
        for (const [key, value] of Object.entries(data)) {
            const cacheKey = this.getCacheKey(key);
            promises.push(this.setCaches(cacheKey, value));
        }
        
        try {
            await Promise.allSettled(promises);
            console.log(`🔥 Cache-Aside warmed up: ${Object.keys(data).length} items`);
            return true;
        } catch (error) {
            console.error('❌ Cache-Aside warm up error:', error.message);
            return false;
        }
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
            console.log('🧹 Cache-Aside cleared all entries');
            return true;
        } catch (error) {
            this.stats.errors++;
            console.error('❌ Cache-Aside clear error:', error.message);
            return false;
        }
    }

    getStats() {
        const hitRate = this.stats.requests > 0 
            ? (this.stats.cacheHits / this.stats.requests * 100).toFixed(2)
            : 0;
            
        return {
            strategy: 'Cache-Aside (Lazy Loading)',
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

    resetStats() {
        this.stats = {
            requests: 0,
            cacheHits: 0,
            cacheMisses: 0,
            dbQueries: 0,
            errors: 0
        };
    }
}

const cacheAsideStrategy = new CacheAsideStrategy();

module.exports = {
    CacheAsideStrategy,
    default: cacheAsideStrategy
};