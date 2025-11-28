const memoryCache = require('./memory-cache');
const redisCache = require('./redis-cache');
const database = require('../config/database');


class WriteBehindStrategy {
    constructor(options = {}) {
        this.useRedis = options.useRedis !== false;
        this.useMemory = options.useMemory !== false;
        this.ttl = options.ttl || 900; // 15 minutes default
        this.keyPrefix = options.keyPrefix || 'write-behind:';
        this.flushInterval = options.flushInterval || 30000; // 30 seconds
        this.batchSize = options.batchSize || 10;
        
        this.pendingWrites = new Map();
        this.flushTimer = null;
        this.isProcessing = false;
        
        this.stats = {
            reads: 0,
            writes: 0,
            cacheHits: 0,
            cacheMisses: 0,
            dbWrites: 0,
            flushes: 0,
            pendingCount: 0,
            errors: 0
        };
        
        this.startFlushProcess();
        
    }

    getCacheKey(key) {
        return `${this.keyPrefix}${key}`;
    }

    startFlushProcess() {
        if (this.flushTimer) {
            clearInterval(this.flushTimer);
        }
        
        this.flushTimer = setInterval(async () => {
            await this.flushPendingWrites();
        }, this.flushInterval);
        
    }

    stopFlushProcess() {
        if (this.flushTimer) {
            clearInterval(this.flushTimer);
            this.flushTimer = null;
            console.log('⏹️  Write-Behind flush process stopped');
        }
    }

    async read(key) {
        const cacheKey = this.getCacheKey(key);
        this.stats.reads++;
        
        try {
            if (this.useMemory) {
                const memoryResult = await memoryCache.get(cacheKey);
                if (memoryResult !== null) {
                    this.stats.cacheHits++;
                    console.log(`✅ Write-Behind MEMORY HIT: ${key}`);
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
                        console.log(`✅ Write-Behind REDIS HIT: ${key}`);
                        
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
                    console.warn(`⚠️  Redis error in Write-Behind read: ${redisError.message}`);
                }
            }

            console.log(`❌ Write-Behind CACHE MISS: ${key}`);
            this.stats.cacheMisses++;
            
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
            console.error(`❌ Write-Behind read error for key ${key}:`, error.message);
            throw error;
        }
    }

    async write(key, data, updateData = null) {
        const cacheKey = this.getCacheKey(key);
        this.stats.writes++;
        
        try {
            const writeData = {
                key,
                data: updateData ? { ...data, ...updateData } : data,
                operation: updateData ? 'update' : 'create',
                timestamp: Date.now(),
                originalData: data,
                updateData
            };
            
            const cacheSuccess = await this.setCaches(cacheKey, writeData.data);
            
            this.pendingWrites.set(key, writeData);
            this.stats.pendingCount = this.pendingWrites.size;
            
            console.log(`⚡ Write-Behind CACHED: ${key} (pending DB write)`);
            
            return {
                data: writeData.data,
                success: true,
                cached: true,
                pending: true,
                cacheSuccess
            };
            
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Write-Behind error for key ${key}:`, error.message);
            throw error;
        }
    }

    async delete(key) {
        const cacheKey = this.getCacheKey(key);
        
        try {
            await this.removeCaches(cacheKey);
            
            this.pendingWrites.set(key, {
                key,
                operation: 'delete',
                timestamp: Date.now()
            });
            
            this.stats.pendingCount = this.pendingWrites.size;
            
            console.log(`🗑️  Write-Behind DELETE CACHED: ${key} (pending DB deletion)`);
            
            return {
                success: true,
                cached: true,
                pending: true
            };
            
        } catch (error) {
            this.stats.errors++;
            console.error(`❌ Write-Behind delete error for key ${key}:`, error.message);
            throw error;
        }
    }

    async flushPendingWrites() {
        if (this.isProcessing || this.pendingWrites.size === 0) {
            return;
        }
        
        this.isProcessing = true;
        
        try {
            const writesToProcess = Array.from(this.pendingWrites.entries())
                .slice(0, this.batchSize);
            
            console.log(`🚀 Write-Behind flushing ${writesToProcess.length} pending writes...`);
            
            const results = {
                successful: [],
                failed: []
            };
            
            for (const [key, writeData] of writesToProcess) {
                try {
                    let dbResult;
                    
                    switch (writeData.operation) {
                        case 'create':
                            dbResult = await database.createUser(writeData.data);
                            break;
                        case 'update':
                            dbResult = await database.updateUser(key, writeData.updateData);
                            break;
                        case 'delete':
                            dbResult = await database.deleteUser(key);
                            break;
                        default:
                            throw new Error(`Unknown operation: ${writeData.operation}`);
                    }
                    
                    results.successful.push({ key, operation: writeData.operation, result: dbResult });
                    this.pendingWrites.delete(key);
                    this.stats.dbWrites++;
                    
                } catch (error) {
                    console.error(`❌ Write-Behind flush error for ${key}:`, error.message);
                    results.failed.push({ key, operation: writeData.operation, error: error.message });
                    
                    const writeAge = Date.now() - writeData.timestamp;
                    if (writeAge > 300000) { // 5 minutes old
                        console.warn(`⚠️  Removing old failed write for ${key}`);
                        this.pendingWrites.delete(key);
                    }
                }
            }
            
            this.stats.flushes++;
            this.stats.pendingCount = this.pendingWrites.size;
            
            if (results.successful.length > 0) {
                console.log(`✅ Write-Behind flush completed: ${results.successful.length} successful, ${results.failed.length} failed`);
            }
            
            return results;
            
        } catch (error) {
            this.stats.errors++;
            console.error('❌ Write-Behind flush process error:', error.message);
        } finally {
            this.isProcessing = false;
        }
    }

    async forceFlush() {
        const originalBatchSize = this.batchSize;
        this.batchSize = this.pendingWrites.size; // Process all pending writes
        
        try {
            const result = await this.flushPendingWrites();
            console.log('🔥 Write-Behind force flush completed');
            return result;
        } finally {
            this.batchSize = originalBatchSize;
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

    getPendingWrites() {
        return {
            count: this.pendingWrites.size,
            writes: Array.from(this.pendingWrites.entries()).map(([key, data]) => ({
                key,
                operation: data.operation,
                age: Date.now() - data.timestamp,
                timestamp: new Date(data.timestamp).toISOString()
            }))
        };
    }

    getStats() {
        const hitRate = this.stats.reads > 0 
            ? (this.stats.cacheHits / this.stats.reads * 100).toFixed(2)
            : 0;
            
        return {
            strategy: 'Write-Behind (Write-Back)',
            ...this.stats,
            hitRate: `${hitRate}%`,
            pendingWrites: this.getPendingWrites(),
            configuration: {
                useRedis: this.useRedis,
                useMemory: this.useMemory,
                ttl: this.ttl,
                keyPrefix: this.keyPrefix,
                flushInterval: this.flushInterval,
                batchSize: this.batchSize
            }
        };
    }

    async clear() {
        try {
            this.pendingWrites.clear();
            this.stats.pendingCount = 0;
            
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
            console.log('🧹 Write-Behind cleared all cache entries and pending writes');
            return true;
        } catch (error) {
            this.stats.errors++;
            console.error('❌ Write-Behind clear error:', error.message);
            return false;
        }
    }

    resetStats() {
        this.stats = {
            reads: 0,
            writes: 0,
            cacheHits: 0,
            cacheMisses: 0,
            dbWrites: 0,
            flushes: 0,
            pendingCount: this.pendingWrites.size,
            errors: 0
        };
    }

    destroy() {
        this.stopFlushProcess();
        this.pendingWrites.clear();
        console.log('💀 Write-Behind strategy destroyed');
    }
}

const writeBehindStrategy = new WriteBehindStrategy();

process.on('SIGTERM', () => writeBehindStrategy.destroy());
process.on('SIGINT', () => writeBehindStrategy.destroy());

module.exports = {
    WriteBehindStrategy,
    default: writeBehindStrategy
};