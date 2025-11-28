const axios = require('axios');
const memoryCache = require('../caching/memory-cache');
const redisCache = require('../caching/redis-cache');


class ExternalApiService {
    constructor(options = {}) {
        this.useMemoryCache = options.useMemoryCache !== false;
        this.useRedisCache = options.useRedisCache !== false;
        this.keyPrefix = 'external-api:';
        this.requestTimeout = options.requestTimeout || 5000;
        this.retryAttempts = options.retryAttempts || 3;
        this.retryDelay = options.retryDelay || 1000;
        
        this.ttlConfig = {
            weather: 900,        // 15 minutes
            users: 3600,         // 1 hour
            posts: 1800,         // 30 minutes
            comments: 600,       // 10 minutes
            static: 86400        // 24 hours for static data
        };
        
        console.log('🌐 External API service initialized');
    }

    async cachedRequest(url, options = {}) {
        const {
            cacheKey,
            ttl = 3600,
            useCache = true,
            timeout = this.requestTimeout,
            retries = this.retryAttempts,
            headers = {},
            fallbackData = null
        } = options;
        
        const fullCacheKey = cacheKey ? `${this.keyPrefix}${cacheKey}` : this.generateCacheKey(url);
        
        try {
            if (useCache) {
                const cachedResponse = await this.getFromCache(fullCacheKey);
                if (cachedResponse) {
                    return {
                        data: cachedResponse.data,
                        source: cachedResponse._cacheSource || 'cache',
                        cached: true,
                        url,
                        cacheKey: fullCacheKey
                    };
                }
            }
            
            const response = await this.makeRequestWithRetry(url, {
                timeout,
                headers,
                retries
            });
            
            if (response && response.data) {
                if (useCache) {
                    const cacheData = {
                        data: response.data,
                        _cacheSource: 'api',
                        _cachedAt: new Date().toISOString(),
                        _url: url
                    };
                    
                    await this.setToCache(fullCacheKey, cacheData, ttl);
                }
                
                return {
                    data: response.data,
                    source: 'api',
                    cached: false,
                    url,
                    cacheKey: fullCacheKey,
                    status: response.status
                };
            }
            
            throw new Error('Invalid response from API');
            
        } catch (error) {
            console.error(`❌ External API request failed for ${url}:`, error.message);
            
            if (useCache) {
                const staleData = await this.getStaleData(fullCacheKey);
                if (staleData) {
                    return {
                        data: staleData.data,
                        source: 'stale-cache',
                        cached: true,
                        url,
                        cacheKey: fullCacheKey,
                        warning: 'Using stale data due to API error'
                    };
                }
            }
            
            if (fallbackData) {
                return {
                    data: fallbackData,
                    source: 'fallback',
                    cached: false,
                    url,
                    warning: 'Using fallback data due to API error'
                };
            }
            
            throw error;
        }
    }

    async getJsonPlaceholderUser(userId, useCache = true) {
        const url = `https://jsonplaceholder.typicode.com/users/${userId}`;
        const cacheKey = `jsonplaceholder:user:${userId}`;
        
        return await this.cachedRequest(url, {
            cacheKey,
            ttl: this.ttlConfig.users,
            useCache,
            fallbackData: {
                id: parseInt(userId),
                name: `User ${userId}`,
                email: `user${userId}@example.com`,
                _fallback: true
            }
        });
    }

    async getJsonPlaceholderPosts(useCache = true) {
        const url = 'https://jsonplaceholder.typicode.com/posts';
        const cacheKey = 'jsonplaceholder:posts:all';
        
        return await this.cachedRequest(url, {
            cacheKey,
            ttl: this.ttlConfig.posts,
            useCache
        });
    }

    async getJsonPlaceholderPost(postId, useCache = true) {
        const url = `https://jsonplaceholder.typicode.com/posts/${postId}`;
        const cacheKey = `jsonplaceholder:post:${postId}`;
        
        return await this.cachedRequest(url, {
            cacheKey,
            ttl: this.ttlConfig.posts,
            useCache
        });
    }

    async getWeatherData(city, useCache = true) {
        const cacheKey = `weather:${city.toLowerCase()}`;
        const fullCacheKey = `${this.keyPrefix}${cacheKey}`;
        
        try {
            if (useCache) {
                const cachedWeather = await this.getFromCache(fullCacheKey);
                if (cachedWeather) {
                    return {
                        data: cachedWeather.data,
                        source: 'cache',
                        cached: true,
                        city,
                        cacheKey: fullCacheKey
                    };
                }
            }
            
            await new Promise(resolve => setTimeout(resolve, Math.random() * 1000 + 200));
            
            const weatherData = this.generateMockWeatherData(city);
            
            if (useCache) {
                const cacheData = {
                    data: weatherData,
                    _cacheSource: 'simulated-api',
                    _cachedAt: new Date().toISOString()
                };
                
                await this.setToCache(fullCacheKey, cacheData, this.ttlConfig.weather);
            }
            
            return {
                data: weatherData,
                source: 'simulated-api',
                cached: false,
                city,
                cacheKey: fullCacheKey
            };
            
        } catch (error) {
            console.error(`❌ Weather API error for ${city}:`, error.message);
            
            return {
                data: {
                    city,
                    temperature: 20,
                    condition: 'unknown',
                    humidity: 50,
                    _fallback: true
                },
                source: 'fallback',
                cached: false,
                city,
                warning: 'Using fallback weather data'
            };
        }
    }

    async batchFetchUsers(userIds, useCache = true) {
        const results = {};
        const uncachedIds = [];
        
        if (useCache) {
            for (const id of userIds) {
                const cacheKey = `${this.keyPrefix}jsonplaceholder:user:${id}`;
                const cachedUser = await this.getFromCache(cacheKey);
                
                if (cachedUser) {
                    results[id] = {
                        data: cachedUser.data,
                        source: 'cache',
                        cached: true
                    };
                } else {
                    uncachedIds.push(id);
                }
            }
        } else {
            uncachedIds.push(...userIds);
        }
        
        if (uncachedIds.length > 0) {
            const fetchPromises = uncachedIds.map(async (id) => {
                try {
                    const result = await this.getJsonPlaceholderUser(id, false);
                    return { id, ...result };
                } catch (error) {
                    return {
                        id,
                        error: error.message,
                        data: null,
                        source: 'error'
                    };
                }
            });
            
            const fetchResults = await Promise.allSettled(fetchPromises);
            
            fetchResults.forEach((result, index) => {
                const userId = uncachedIds[index];
                
                if (result.status === 'fulfilled') {
                    results[userId] = result.value;
                } else {
                    results[userId] = {
                        id: userId,
                        error: result.reason.message,
                        data: null,
                        source: 'error'
                    };
                }
            });
        }
        
        return {
            users: results,
            totalRequested: userIds.length,
            fromCache: userIds.length - uncachedIds.length,
            fromAPI: uncachedIds.length
        };
    }

    async makeRequestWithRetry(url, options = {}) {
        const { timeout = this.requestTimeout, headers = {}, retries = this.retryAttempts } = options;
        
        for (let attempt = 1; attempt <= retries; attempt++) {
            try {
                const response = await axios.get(url, {
                    timeout,
                    headers: {
                        'User-Agent': 'Node-Caching-POC/1.0',
                        ...headers
                    }
                });
                
                return response;
            } catch (error) {
                console.warn(`⚠️ API request attempt ${attempt}/${retries} failed for ${url}:`, error.message);
                
                if (attempt === retries) {
                    throw error;
                }
                
                await new Promise(resolve => setTimeout(resolve, this.retryDelay * attempt));
            }
        }
    }

    generateCacheKey(url) {
        return Buffer.from(url).toString('base64').slice(0, 32);
    }

    generateMockWeatherData(city) {
        const conditions = ['sunny', 'cloudy', 'rainy', 'snowy', 'windy', 'foggy'];
        const temperatures = [-5, 0, 5, 10, 15, 20, 25, 30, 35];
        
        return {
            city,
            temperature: temperatures[Math.floor(Math.random() * temperatures.length)],
            condition: conditions[Math.floor(Math.random() * conditions.length)],
            humidity: Math.floor(Math.random() * 100),
            windSpeed: Math.floor(Math.random() * 30),
            pressure: Math.floor(Math.random() * 100) + 950,
            visibility: Math.floor(Math.random() * 20) + 1,
            timestamp: new Date().toISOString(),
            provider: 'simulated-weather-service'
        };
    }

    async getFromCache(key) {
        try {
            if (this.useMemoryCache) {
                const memoryResult = await memoryCache.get(key);
                if (memoryResult) {
                    return memoryResult;
                }
            }
            
            if (this.useRedisCache && redisCache.isAvailable()) {
                const redisResult = await redisCache.get(key);
                if (redisResult) {
                    if (this.useMemoryCache) {
                        await memoryCache.set(key, redisResult, 300);
                    }
                    return redisResult;
                }
            }
            
            return null;
        } catch (error) {
            console.warn(`⚠️ External API cache get error for key ${key}:`, error.message);
            return null;
        }
    }

    async setToCache(key, value, ttl) {
        const promises = [];
        
        try {
            if (this.useMemoryCache) {
                promises.push(memoryCache.set(key, value, ttl));
            }
            
            if (this.useRedisCache && redisCache.isAvailable()) {
                promises.push(redisCache.set(key, value, ttl));
            }
            
            await Promise.allSettled(promises);
        } catch (error) {
            console.warn(`⚠️ External API cache set error for key ${key}:`, error.message);
        }
    }

    async getStaleData(key) {
        try {
            return await this.getFromCache(key);
        } catch (error) {
            return null;
        }
    }

    async clearAllCaches() {
        try {
            const prefix = this.keyPrefix;
            
            if (this.useMemoryCache) {
                const memoryKeys = memoryCache.getKeys().filter(key => key.startsWith(prefix));
                for (const key of memoryKeys) {
                    await memoryCache.del(key);
                }
            }
            
            if (this.useRedisCache && redisCache.isAvailable()) {
                const redisKeys = await redisCache.getKeys(`${prefix}*`);
                for (const key of redisKeys) {
                    await redisCache.del(key);
                }
            }
            
            console.log('🧹 All external API caches cleared');
            return true;
        } catch (error) {
            console.error('❌ Error clearing external API caches:', error.message);
            return false;
        }
    }

    async getCacheStatistics() {
        try {
            const prefix = this.keyPrefix;
            const stats = {
                totalCachedItems: 0,
                cacheTypes: {},
                memoryCache: 0,
                redisCache: 0
            };
            
            if (this.useMemoryCache) {
                const memoryKeys = memoryCache.getKeys().filter(key => key.startsWith(prefix));
                stats.memoryCache = memoryKeys.length;
                stats.totalCachedItems += memoryKeys.length;
                
                memoryKeys.forEach(key => {
                    const parts = key.split(':');
                    if (parts.length >= 3) {
                        const apiType = parts[2];
                        stats.cacheTypes[apiType] = (stats.cacheTypes[apiType] || 0) + 1;
                    }
                });
            }
            
            if (this.useRedisCache && redisCache.isAvailable()) {
                const redisKeys = await redisCache.getKeys(`${prefix}*`);
                stats.redisCache = redisKeys.length;
            }
            
            return stats;
        } catch (error) {
            console.error('❌ Error getting cache statistics:', error.message);
            return {
                totalCachedItems: 0,
                cacheTypes: {},
                memoryCache: 0,
                redisCache: 0,
                error: error.message
            };
        }
    }
}

const externalApiService = new ExternalApiService();

module.exports = {
    ExternalApiService,
    default: externalApiService
};