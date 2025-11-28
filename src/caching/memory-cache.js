const NodeCache = require('node-cache');


class MemoryCache {
    constructor(options = {}) {
        const defaultOptions = {
            stdTTL: parseInt(process.env.MEMORY_CACHE_TTL) || 300,
            checkperiod: 60,
            useClones: false,
            deleteOnExpire: true,
            enableLegacyCallbacks: false,
            maxKeys: 1000
        };

        this.cache = new NodeCache({ ...defaultOptions, ...options });
        this.stats = {
            hits: 0,
            misses: 0,
            sets: 0,
            deletes: 0,
            errors: 0
        };

        this.setupEventListeners();

    }

    setupEventListeners() {
        this.cache.on('set', (key, value) => {
            this.stats.sets++;
            console.log(`📝 Memory cache SET: ${key}`);
        });

        this.cache.on('del', (key, value) => {
            this.stats.deletes++;
            console.log(`🗑️  Memory cache DEL: ${key}`);
        });

        this.cache.on('expired', (key, value) => {
            console.log(`⏰ Memory cache EXPIRED: ${key}`);
        });
    }

    async get(key) {
        try {
            const value = this.cache.get(key);
            
            if (value !== undefined) {
                this.stats.hits++;
                console.log(`✅ Memory cache HIT: ${key}`);
                return value;
            } else {
                this.stats.misses++;
                console.log(`❌ Memory cache MISS: ${key}`);
                return null;
            }
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Memory cache GET error for key ${key}:`, error.message);
            return null;
        }
    }

    async set(key, value, ttl = null) {
        try {
            const success = this.cache.set(key, value, ttl);
            
            if (success) {
                console.log(`✅ Memory cache SET success: ${key}${ttl ? ` (TTL: ${ttl}s)` : ''}`);
                return true;
            } else {
                console.log(`❌ Memory cache SET failed: ${key}`);
                return false;
            }
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Memory cache SET error for key ${key}:`, error.message);
            return false;
        }
    }

    async del(key) {
        try {
            const deleteCount = this.cache.del(key);
            
            if (deleteCount > 0) {
                console.log(`✅ Memory cache DEL success: ${key}`);
                return true;
            } else {
                console.log(`❌ Memory cache DEL failed (key not found): ${key}`);
                return false;
            }
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Memory cache DEL error for key ${key}:`, error.message);
            return false;
        }
    }

    async has(key) {
        try {
            return this.cache.has(key);
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Memory cache HAS error for key ${key}:`, error.message);
            return false;
        }
    }

    async mget(keys) {
        try {
            const results = {};
            let hits = 0;
            let misses = 0;

            for (const key of keys) {
                const value = this.cache.get(key);
                if (value !== undefined) {
                    results[key] = value;
                    hits++;
                } else {
                    results[key] = null;
                    misses++;
                }
            }

            this.stats.hits += hits;
            this.stats.misses += misses;

            return results;
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Memory cache MGET error:`, error.message);
            return {};
        }
    }

    async mset(keyValuePairs, ttl = null) {
        try {
            const results = {};
            let successCount = 0;

            for (const [key, value] of Object.entries(keyValuePairs)) {
                const success = this.cache.set(key, value, ttl);
                results[key] = success;
                if (success) successCount++;
            }

            return results;
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Memory cache MSET error:`, error.message);
            return {};
        }
    }

    async ttl(key) {
        try {
            return this.cache.getTtl(key);
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Memory cache TTL error for key ${key}:`, error.message);
            return null;
        }
    }

    async expire(key, ttl) {
        try {
            return this.cache.ttl(key, ttl);
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Memory cache EXPIRE error for key ${key}:`, error.message);
            return false;
        }
    }

    async clear() {
        try {
            this.cache.flushAll();
            console.log('🧹 Memory cache cleared');
            return true;
        } catch (error) {
            this.stats.errors++;
            console.error('❌ Memory cache CLEAR error:', error.message);
            return false;
        }
    }

    getStats() {
        const cacheStats = this.cache.getStats();
        
        return {
            hits: this.stats.hits,
            misses: this.stats.misses,
            sets: this.stats.sets,
            deletes: this.stats.deletes,
            errors: this.stats.errors,
            
            hitRate: this.stats.hits + this.stats.misses > 0 
                ? (this.stats.hits / (this.stats.hits + this.stats.misses) * 100).toFixed(2) + '%'
                : '0%',
            
            keys: cacheStats.keys,
            ksize: cacheStats.ksize,
            vsize: cacheStats.vsize,
            
            memoryUsage: `${(cacheStats.vsize / 1024 / 1024).toFixed(2)} MB`,
            
            config: {
                stdTTL: this.cache.options.stdTTL,
                maxKeys: this.cache.options.maxKeys,
                checkperiod: this.cache.options.checkperiod
            }
        };
    }

    getKeys() {
        try {
            return this.cache.keys();
        } catch (error) {
            this.stats.errors++;
            console.error('❌ Memory cache KEYS error:', error.message);
            return [];
        }
    }

    getSize() {
        try {
            const stats = this.cache.getStats();
            return {
                keys: stats.keys,
                keySize: `${(stats.ksize / 1024).toFixed(2)} KB`,
                valueSize: `${(stats.vsize / 1024).toFixed(2)} KB`,
                totalSize: `${((stats.ksize + stats.vsize) / 1024).toFixed(2)} KB`
            };
        } catch (error) {
            this.stats.errors++;
            console.error('❌ Memory cache SIZE error:', error.message);
            return { keys: 0, keySize: '0 KB', valueSize: '0 KB', totalSize: '0 KB' };
        }
    }

    async warmUp(data, ttl = null) {
        try {
            let successCount = 0;
            
            for (const [key, value] of Object.entries(data)) {
                const success = await this.set(key, value, ttl);
                if (success) successCount++;
            }
            
            console.log(`🔥 Memory cache warmed up: ${successCount}/${Object.keys(data).length} items`);
            return successCount;
        } catch (error) {
            this.stats.errors++;
            console.error('❌ Memory cache WARM_UP error:', error.message);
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
}

const memoryCache = new MemoryCache();

module.exports = memoryCache;