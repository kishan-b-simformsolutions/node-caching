const { User, UserUtils } = require('../models/user-model');
const database = require('../config/database');
const memoryCache = require('../caching/memory-cache');
const redisCache = require('../caching/redis-cache');


class UserService {
    constructor(options = {}) {
        this.useMemoryCache = options.useMemoryCache !== false;
        this.useRedisCache = options.useRedisCache !== false;
        this.defaultTTL = options.defaultTTL || 300; // 5 minutes
        this.keyPrefix = 'user-service:';
        
        console.log('👥 User service initialized with caching options:', options);
    }

    async getAllUsers(options = {}) {
        const { 
            role, 
            isActive, 
            sortBy = 'createdAt', 
            sortOrder = 'desc',
            useCache = true 
        } = options;
        
        const cacheKey = this.generateListCacheKey({ role, isActive, sortBy, sortOrder });
        
        try {
            if (useCache) {
                const cachedUsers = await this.getFromCache(cacheKey);
                if (cachedUsers) {
                    return {
                        users: cachedUsers.map(userData => User.fromJSON(userData)),
                        source: cachedUsers._cacheSource || 'cache',
                        cached: true,
                        total: cachedUsers.length
                    };
                }
            }
            
            const rawUsers = await database.findAllUsers();
            let users = rawUsers.map(userData => User.fromJSON(userData));
            
            if (role || isActive !== undefined) {
                users = UserUtils.searchUsers(users, { role, isActive });
            }
            
            if (sortBy) {
                users = UserUtils.sortUsers(users, sortBy, sortOrder);
            }
            
            if (useCache && users.length > 0) {
                const cacheData = users.map(user => user.toJSON());
                cacheData._cacheSource = 'database';
                await this.setToCache(cacheKey, cacheData, this.defaultTTL);
            }
            
            return {
                users,
                source: 'database',
                cached: false,
                total: users.length
            };
            
        } catch (error) {
            console.error('❌ User service getAllUsers error:', error.message);
            throw error;
        }
    }

    async getUserById(id, useCache = true) {
        const cacheKey = `${this.keyPrefix}user:${id}`;
        
        try {
            if (useCache) {
                const cachedUser = await this.getFromCache(cacheKey);
                if (cachedUser) {
                    return {
                        user: User.fromJSON(cachedUser),
                        source: cachedUser._cacheSource || 'cache',
                        cached: true
                    };
                }
            }
            
            const rawUser = await database.findUserById(id);
            
            if (!rawUser) {
                return {
                    user: null,
                    source: 'database',
                    cached: false
                };
            }
            
            const user = User.fromJSON(rawUser);
            
            if (useCache) {
                const cacheData = user.toJSON();
                cacheData._cacheSource = 'database';
                await this.setToCache(cacheKey, cacheData, this.defaultTTL);
            }
            
            return {
                user,
                source: 'database',
                cached: false
            };
            
        } catch (error) {
            console.error(`❌ User service getUserById(${id}) error:`, error.message);
            throw error;
        }
    }

    async createUser(userData, options = {}) {
        const { invalidateListCache = true } = options;
        
        try {
            const user = new User(userData);
            const validation = user.validate();
            
            if (!validation.isValid) {
                throw new Error(`Validation failed: ${validation.errors.join(', ')}`);
            }
            
            const rawUser = await database.createUser(user.toJSON());
            const createdUser = User.fromJSON(rawUser);
            
            const userCacheKey = `${this.keyPrefix}user:${createdUser.id}`;
            const cacheData = createdUser.toJSON();
            cacheData._cacheSource = 'database';
            await this.setToCache(userCacheKey, cacheData, this.defaultTTL);
            
            if (invalidateListCache) {
                await this.invalidateListCaches();
            }
            
            return {
                user: createdUser,
                created: true
            };
            
        } catch (error) {
            console.error('❌ User service createUser error:', error.message);
            throw error;
        }
    }

    async updateUser(id, updateData, options = {}) {
        const { invalidateListCache = true } = options;
        
        try {
            const currentResult = await this.getUserById(id, false); // Skip cache for update
            
            if (!currentResult.user) {
                throw new Error(`User with id ${id} not found`);
            }
            
            const updatedUser = currentResult.user.update(updateData);
            const validation = updatedUser.validate();
            
            if (!validation.isValid) {
                throw new Error(`Validation failed: ${validation.errors.join(', ')}`);
            }
            
            const rawUser = await database.updateUser(id, updatedUser.toJSON());
            const finalUser = User.fromJSON(rawUser);
            
            const userCacheKey = `${this.keyPrefix}user:${id}`;
            const cacheData = finalUser.toJSON();
            cacheData._cacheSource = 'database';
            await this.setToCache(userCacheKey, cacheData, this.defaultTTL);
            
            if (invalidateListCache || updateData.role) {
                await this.invalidateListCaches();
            }
            
            return {
                user: finalUser,
                updated: true,
                changes: Object.keys(updateData)
            };
            
        } catch (error) {
            console.error(`❌ User service updateUser(${id}) error:`, error.message);
            throw error;
        }
    }

    async deleteUser(id, options = {}) {
        const { invalidateListCache = true } = options;
        
        try {
            const userResult = await this.getUserById(id, false);
            
            if (!userResult.user) {
                return {
                    deleted: false,
                    error: 'User not found'
                };
            }
            
            const deleted = await database.deleteUser(id);
            
            if (deleted) {
                const userCacheKey = `${this.keyPrefix}user:${id}`;
                await this.removeFromCache(userCacheKey);
                
                if (invalidateListCache) {
                    await this.invalidateListCaches();
                }
                
                return {
                    deleted: true,
                    user: userResult.user
                };
            } else {
                return {
                    deleted: false,
                    error: 'Database deletion failed'
                };
            }
            
        } catch (error) {
            console.error(`❌ User service deleteUser(${id}) error:`, error.message);
            throw error;
        }
    }

    async searchUsers(criteria = {}, useCache = true) {
        const cacheKey = this.generateSearchCacheKey(criteria);
        
        try {
            if (useCache) {
                const cachedResults = await this.getFromCache(cacheKey);
                if (cachedResults) {
                    return {
                        users: cachedResults.map(userData => User.fromJSON(userData)),
                        source: 'cache',
                        cached: true,
                        total: cachedResults.length,
                        criteria
                    };
                }
            }
            
            const allUsersResult = await this.getAllUsers({ useCache });
            const filteredUsers = UserUtils.searchUsers(allUsersResult.users, criteria);
            
            if (useCache && filteredUsers.length > 0) {
                const cacheData = filteredUsers.map(user => user.toJSON());
                await this.setToCache(cacheKey, cacheData, this.defaultTTL / 2); // Shorter TTL for search results
            }
            
            return {
                users: filteredUsers,
                source: 'database-filtered',
                cached: false,
                total: filteredUsers.length,
                criteria
            };
            
        } catch (error) {
            console.error('❌ User service searchUsers error:', error.message);
            throw error;
        }
    }

    async getUserStatistics(useCache = true) {
        const cacheKey = `${this.keyPrefix}stats`;
        
        try {
            if (useCache) {
                const cachedStats = await this.getFromCache(cacheKey);
                if (cachedStats) {
                    return {
                        stats: cachedStats,
                        source: 'cache',
                        cached: true
                    };
                }
            }
            
            const allUsersResult = await this.getAllUsers({ useCache: false });
            const stats = UserUtils.getUserStatistics(allUsersResult.users);
            
            stats.generatedAt = new Date().toISOString();
            stats.databaseQueries = database.getQueryStats();
            
            if (useCache) {
                await this.setToCache(cacheKey, stats, 60); // 1 minute TTL for stats
            }
            
            return {
                stats,
                source: 'calculated',
                cached: false
            };
            
        } catch (error) {
            console.error('❌ User service getUserStatistics error:', error.message);
            throw error;
        }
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
                        await memoryCache.set(key, redisResult, this.defaultTTL);
                    }
                    return redisResult;
                }
            }
            
            return null;
        } catch (error) {
            console.warn(`⚠️ Cache get error for key ${key}:`, error.message);
            return null;
        }
    }

    async setToCache(key, value, ttl = null) {
        const actualTTL = ttl || this.defaultTTL;
        const promises = [];
        
        try {
            if (this.useMemoryCache) {
                promises.push(memoryCache.set(key, value, actualTTL));
            }
            
            if (this.useRedisCache && redisCache.isAvailable()) {
                promises.push(redisCache.set(key, value, actualTTL));
            }
            
            await Promise.allSettled(promises);
        } catch (error) {
            console.warn(`⚠️ Cache set error for key ${key}:`, error.message);
        }
    }

    async removeFromCache(key) {
        const promises = [];
        
        try {
            if (this.useMemoryCache) {
                promises.push(memoryCache.del(key));
            }
            
            if (this.useRedisCache && redisCache.isAvailable()) {
                promises.push(redisCache.del(key));
            }
            
            await Promise.allSettled(promises);
        } catch (error) {
            console.warn(`⚠️ Cache remove error for key ${key}:`, error.message);
        }
    }

    generateListCacheKey(options) {
        const keyParts = [this.keyPrefix, 'list'];
        
        if (options.role) keyParts.push(`role:${options.role}`);
        if (options.isActive !== undefined) keyParts.push(`active:${options.isActive}`);
        if (options.sortBy) keyParts.push(`sort:${options.sortBy}:${options.sortOrder}`);
        
        return keyParts.join(':');
    }

    generateSearchCacheKey(criteria) {
        const keyParts = [this.keyPrefix, 'search'];
        
        Object.keys(criteria).sort().forEach(key => {
            if (criteria[key] !== undefined && criteria[key] !== '') {
                keyParts.push(`${key}:${criteria[key]}`);
            }
        });
        
        return keyParts.join(':');
    }

    async invalidateListCaches() {
        try {
            const patterns = [`${this.keyPrefix}list:*`, `${this.keyPrefix}search:*`, `${this.keyPrefix}stats`];
            
            if (this.useMemoryCache) {
                const memoryKeys = memoryCache.getKeys();
                for (const key of memoryKeys) {
                    if (patterns.some(pattern => new RegExp(pattern.replace('*', '.*')).test(key))) {
                        await memoryCache.del(key);
                    }
                }
            }
            
            if (this.useRedisCache && redisCache.isAvailable()) {
                for (const pattern of patterns) {
                    const redisKeys = await redisCache.getKeys(pattern);
                    for (const key of redisKeys) {
                        await redisCache.del(key);
                    }
                }
            }
            
            console.log('🗑️ User service list caches invalidated');
        } catch (error) {
            console.warn('⚠️ Error invalidating list caches:', error.message);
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
            
            console.log('🧹 All user service caches cleared');
            return true;
        } catch (error) {
            console.error('❌ Error clearing user service caches:', error.message);
            return false;
        }
    }
}

const userService = new UserService();

module.exports = {
    UserService,
    default: userService
};