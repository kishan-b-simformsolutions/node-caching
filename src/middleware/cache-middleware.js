const memoryCache = require('../caching/memory-cache');
const redisCache = require('../caching/redis-cache');


class CacheMiddleware {
    constructor(options = {}) {
        this.defaultTTL = options.ttl || 300; // 5 minutes
        this.useRedis = options.useRedis !== false;
        this.useMemory = options.useMemory !== false;
        this.keyPrefix = options.keyPrefix || 'middleware:';
        this.skipCacheHeader = options.skipCacheHeader || 'x-skip-cache';
        this.cacheStatusHeader = options.cacheStatusHeader || 'x-cache-status';
        
    }

    generateKey(req, customKey = null) {
        if (customKey) {
            return `${this.keyPrefix}${customKey}`;
        }
        
        const method = req.method;
        const path = req.path;
        const query = JSON.stringify(req.query);
        const userAgent = req.get('User-Agent') || '';
        
        const keyComponents = [method, path, query, userAgent].join('|');
        const key = Buffer.from(keyComponents).toString('base64').slice(0, 32);
        
        return `${this.keyPrefix}${key}`;
    }

    cache(options = {}) {
        const ttl = options.ttl || this.defaultTTL;
        const keyGenerator = options.keyGenerator;
        const condition = options.condition || (() => true);
        const onHit = options.onHit;
        const onMiss = options.onMiss;
        
        return async (req, res, next) => {
            try {
                if (req.headers[this.skipCacheHeader] || !condition(req)) {
                    res.set(this.cacheStatusHeader, 'SKIP');
                    return next();
                }
                
                if (req.method !== 'GET' && !options.cacheAllMethods) {
                    res.set(this.cacheStatusHeader, 'SKIP-METHOD');
                    return next();
                }
                
                const cacheKey = keyGenerator ? keyGenerator(req) : this.generateKey(req);
                
                const cachedResponse = await this.getFromCache(cacheKey);
                
                if (cachedResponse) {
                    res.set(this.cacheStatusHeader, `HIT-${cachedResponse.source}`);
                    res.set('Content-Type', cachedResponse.contentType || 'application/json');
                    
                    if (cachedResponse.headers) {
                        Object.keys(cachedResponse.headers).forEach(header => {
                            res.set(header, cachedResponse.headers[header]);
                        });
                    }
                    
                    if (onHit) onHit(req, res, cachedResponse);
                    
                    console.log(`✅ Cache middleware HIT: ${req.method} ${req.path}`);
                    return res.status(cachedResponse.statusCode || 200).json(cachedResponse.data);
                }
                
                res.set(this.cacheStatusHeader, 'MISS');
                if (onMiss) onMiss(req, res);
                
                console.log(`❌ Cache middleware MISS: ${req.method} ${req.path}`);
                next();
                
            } catch (error) {
                console.error('❌ Cache middleware error:', error.message);
                res.set(this.cacheStatusHeader, 'ERROR');
                next();
            }
        };
    }

    async getFromCache(key) {
        try {
            if (this.useMemory) {
                const memoryResult = await memoryCache.get(key);
                if (memoryResult) {
                    return { ...memoryResult, source: 'memory' };
                }
            }
            
            if (this.useRedis && redisCache.isAvailable()) {
                const redisResult = await redisCache.get(key);
                if (redisResult) {
                    if (this.useMemory) {
                        await memoryCache.set(key, redisResult, this.defaultTTL);
                    }
                    return { ...redisResult, source: 'redis' };
                }
            }
            
            return null;
        } catch (error) {
            console.error(`❌ Cache middleware get error for key ${key}:`, error.message);
            return null;
        }
    }

    async cacheResponse(key, responseData, ttl) {
        try {
            const promises = [];
            
            if (this.useMemory) {
                promises.push(memoryCache.set(key, responseData, ttl));
            }
            
            if (this.useRedis && redisCache.isAvailable()) {
                promises.push(redisCache.set(key, responseData, ttl));
            }
            
            await Promise.allSettled(promises);
            console.log(`📝 Cache middleware stored: ${key}`);
        } catch (error) {
            console.error(`❌ Cache middleware store error for key ${key}:`, error.message);
        }
    }

    async clearAll() {
        try {
            const promises = [];
            
            if (this.useMemory) {
                const memoryKeys = memoryCache.getKeys().filter(key => 
                    key.startsWith(this.keyPrefix)
                );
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
            console.log('🧹 Cache middleware cleared all entries');
            return true;
        } catch (error) {
            console.error('❌ Cache middleware clear error:', error.message);
            return false;
        }
    }
}

const cacheMiddleware = new CacheMiddleware();

module.exports = {
    CacheMiddleware,
    default: cacheMiddleware
};