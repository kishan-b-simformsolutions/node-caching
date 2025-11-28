const redisConfig = require('../config/redis');


class RedisCache {
    constructor() {
        this.client = null;
        this.stats = {
            hits: 0,
            misses: 0,
            sets: 0,
            deletes: 0,
            errors: 0
        };
        this.defaultTTL = parseInt(process.env.REDIS_CACHE_TTL) || 600; // 10 minutes default

    }

    async getClient() {
        if (!this.client || !redisConfig.isAvailable()) {
            try {
                this.client = await redisConfig.connect();
            } catch (error) {
                console.error('❌ Failed to get Redis client:', error.message);
                throw new Error('Redis connection unavailable');
            }
        }
        return this.client;
    }

    isAvailable() {
        return redisConfig.isAvailable();
    }

    async get(key) {
        try {
            const client = await this.getClient();
            const value = await client.get(key);
            
            if (value !== null) {
                this.stats.hits++;
                console.log(`✅ Redis cache HIT: ${key}`);
                
                try {
                    return JSON.parse(value);
                } catch {
                    return value;
                }
            } else {
                this.stats.misses++;
                console.log(`❌ Redis cache MISS: ${key}`);
                return null;
            }
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Redis cache GET error for key ${key}:`, error.message);
            throw error;
        }
    }

    async set(key, value, ttl = null) {
        try {
            const client = await this.getClient();
            
            const serializedValue = typeof value === 'object' ? JSON.stringify(value) : value;
            
            let result;
            if (ttl !== null) {
                result = await client.setEx(key, ttl, serializedValue);
            } else {
                result = await client.setEx(key, this.defaultTTL, serializedValue);
            }
            
            if (result === 'OK') {
                this.stats.sets++;
                console.log(`✅ Redis cache SET success: ${key}${ttl ? ` (TTL: ${ttl}s)` : ` (TTL: ${this.defaultTTL}s)`}`);
                return true;
            }
            return false;
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Redis cache SET error for key ${key}:`, error.message);
            throw error;
        }
    }

    async del(key) {
        try {
            const client = await this.getClient();
            const deleteCount = await client.del(key);
            
            if (deleteCount > 0) {
                this.stats.deletes++;
                console.log(`✅ Redis cache DEL success: ${key}`);
                return true;
            } else {
                console.log(`❌ Redis cache DEL failed (key not found): ${key}`);
                return false;
            }
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Redis cache DEL error for key ${key}:`, error.message);
            throw error;
        }
    }

    async has(key) {
        try {
            const client = await this.getClient();
            const exists = await client.exists(key);
            return exists === 1;
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Redis cache HAS error for key ${key}:`, error.message);
            throw error;
        }
    }

    async mget(keys) {
        try {
            const client = await this.getClient();
            const values = await client.mGet(keys);
            
            const results = {};
            let hits = 0;
            let misses = 0;

            keys.forEach((key, index) => {
                if (values[index] !== null) {
                    try {
                        results[key] = JSON.parse(values[index]);
                    } catch {
                        results[key] = values[index];
                    }
                    hits++;
                } else {
                    results[key] = null;
                    misses++;
                }
            });

            this.stats.hits += hits;
            this.stats.misses += misses;

            return results;
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Redis cache MGET error:`, error.message);
            throw error;
        }
    }

    async mset(keyValuePairs, ttl = null) {
        try {
            const client = await this.getClient();
            
            const pipeline = client.multi();
            const keys = Object.keys(keyValuePairs);
            
            for (const [key, value] of Object.entries(keyValuePairs)) {
                const serializedValue = typeof value === 'object' ? JSON.stringify(value) : value;
                
                if (ttl !== null) {
                    pipeline.setEx(key, ttl, serializedValue);
                } else {
                    pipeline.setEx(key, this.defaultTTL, serializedValue);
                }
            }
            
            const results = await pipeline.exec();
            const successCount = results.filter(result => result === 'OK').length;
            
            this.stats.sets += successCount;
            
            return results;
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Redis cache MSET error:`, error.message);
            throw error;
        }
    }

    async ttl(key) {
        try {
            const client = await this.getClient();
            return await client.ttl(key);
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Redis cache TTL error for key ${key}:`, error.message);
            throw error;
        }
    }

    async expire(key, ttl) {
        try {
            const client = await this.getClient();
            const result = await client.expire(key, ttl);
            return result === 1;
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Redis cache EXPIRE error for key ${key}:`, error.message);
            throw error;
        }
    }

    async clear() {
        try {
            const client = await this.getClient();
            await client.flushDb();
            console.log('🧹 Redis cache cleared');
            return true;
        } catch (error) {
            this.stats.errors++;
            console.error('❌ Redis cache CLEAR error:', error.message);
            throw error;
        }
    }

    async getKeys(pattern = '*') {
        try {
            const client = await this.getClient();
            return await client.keys(pattern);
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Redis cache KEYS error for pattern ${pattern}:`, error.message);
            throw error;
        }
    }

    async hset(key, field, value, ttl = null) {
        try {
            const client = await this.getClient();
            const serializedValue = typeof value === 'object' ? JSON.stringify(value) : value;
            
            const result = await client.hSet(key, field, serializedValue);
            
            if (ttl !== null) {
                await client.expire(key, ttl);
            } else {
                await client.expire(key, this.defaultTTL);
            }
            
            console.log(`✅ Redis cache HSET: ${key}.${field}`);
            return result;
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Redis cache HSET error for key ${key}.${field}:`, error.message);
            throw error;
        }
    }

    async hget(key, field) {
        try {
            const client = await this.getClient();
            const value = await client.hGet(key, field);
            
            if (value !== null) {
                console.log(`✅ Redis cache HGET HIT: ${key}.${field}`);
                try {
                    return JSON.parse(value);
                } catch {
                    return value;
                }
            } else {
                console.log(`❌ Redis cache HGET MISS: ${key}.${field}`);
                return null;
            }
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Redis cache HGET error for key ${key}.${field}:`, error.message);
            throw error;
        }
    }

    async hgetall(key) {
        try {
            const client = await this.getClient();
            const hash = await client.hGetAll(key);
            
            const result = {};
            for (const [field, value] of Object.entries(hash)) {
                try {
                    result[field] = JSON.parse(value);
                } catch {
                    result[field] = value;
                }
            }
            
            return result;
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Redis cache HGETALL error for key ${key}:`, error.message);
            throw error;
        }
    }

    async incr(key, increment = 1) {
        try {
            const client = await this.getClient();
            const result = await client.incrBy(key, increment);
            
            const ttl = await client.ttl(key);
            if (ttl === -1) {
                await client.expire(key, this.defaultTTL);
            }
            
            console.log(`📈 Redis cache INCR: ${key} = ${result}`);
            return result;
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Redis cache INCR error for key ${key}:`, error.message);
            throw error;
        }
    }

    async getStats() {
        try {
            const baseStats = {
                hits: this.stats.hits,
                misses: this.stats.misses,
                sets: this.stats.sets,
                deletes: this.stats.deletes,
                errors: this.stats.errors,
                hitRate: this.stats.hits + this.stats.misses > 0 
                    ? (this.stats.hits / (this.stats.hits + this.stats.misses) * 100).toFixed(2) + '%'
                    : '0%'
            };

            if (!this.isAvailable()) {
                return {
                    ...baseStats,
                    connected: false,
                    error: 'Redis not available'
                };
            }

            const client = await this.getClient();
            const info = await client.info('memory');
            const keyspace = await client.info('keyspace');
            const dbSize = await client.dbSize();

            return {
                ...baseStats,
                connected: true,
                keys: dbSize,
                memoryUsage: this.parseRedisMemoryInfo(info),
                keyspaceInfo: this.parseKeyspaceInfo(keyspace),
                connectionInfo: redisConfig.getConnectionInfo()
            };
        } catch (error) {
            this.stats.errors++;
            console.error('❌ Redis cache STATS error:', error.message);
            return {
                ...this.stats,
                connected: false,
                error: error.message
            };
        }
    }

    parseRedisMemoryInfo(info) {
        const lines = info.split('\r\n');
        const memoryInfo = {};
        
        lines.forEach(line => {
            if (line.includes('used_memory_human')) {
                memoryInfo.usedMemory = line.split(':')[1];
            }
            if (line.includes('used_memory_peak_human')) {
                memoryInfo.peakMemory = line.split(':')[1];
            }
        });
        
        return memoryInfo;
    }

    parseKeyspaceInfo(keyspace) {
        const lines = keyspace.split('\r\n');
        const keyspaceInfo = {};
        
        lines.forEach(line => {
            if (line.startsWith('db')) {
                const [db, info] = line.split(':');
                keyspaceInfo[db] = info;
            }
        });
        
        return keyspaceInfo;
    }

    async warmUp(data, ttl = null) {
        try {
            const results = await this.mset(data, ttl);
            const successCount = results.filter(result => result === 'OK').length;
            
            console.log(`🔥 Redis cache warmed up: ${successCount}/${Object.keys(data).length} items`);
            return successCount;
        } catch (error) {
            this.stats.errors++;
            console.error('❌ Redis cache WARM_UP error:', error.message);
            return 0;
        }
    }

    resetStats() {
        this.stats = {
            hits: 0,
            misses: 0,
            sets: 0,
            deletes: 0,
            errors: 0
        };
    }

    async ping() {
        try {
            const client = await this.getClient();
            const result = await client.ping();
            console.log('🏓 Redis ping successful:', result);
            return result;
        } catch (error) {
            console.error('❌ Redis ping failed:', error.message);
            throw error;
        }
    }
}

const redisCache = new RedisCache();

module.exports = redisCache;