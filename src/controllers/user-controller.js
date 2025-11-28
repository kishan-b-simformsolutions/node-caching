const express = require('express');
const memoryCache = require('../caching/memory-cache');
const redisCache = require('../caching/redis-cache');
const database = require('../config/database');
const { default: cacheAside } = require('../caching/cache-aside');
const { default: writeThrough } = require('../caching/write-through');
const { default: writeBehind } = require('../caching/write-behind');
const { default: refreshAhead } = require('../caching/refresh-ahead');


const router = express.Router();

router.get('/', async (req, res) => {
    try {
        const cacheKey = 'all-users';
        
        let users = await memoryCache.get(cacheKey);
        
        if (users) {
            return res.json({
                success: true,
                data: users,
                source: 'memory-cache',
                cached: true,
                stats: memoryCache.getStats()
            });
        }
        
        users = await database.findAllUsers();
        
        await memoryCache.set(cacheKey, users, 300);
        
        res.json({
            success: true,
            data: users,
            source: 'database',
            cached: false,
            stats: memoryCache.getStats()
        });
        
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

router.get('/memory/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const cacheKey = `user:${id}`;
        
        let user = await memoryCache.get(cacheKey);
        
        if (user) {
            return res.json({
                success: true,
                data: user,
                source: 'memory-cache',
                cached: true
            });
        }
        
        user = await database.findUserById(id);
        
        if (user) {
            await memoryCache.set(cacheKey, user, 300);
            
            res.json({
                success: true,
                data: user,
                source: 'database',
                cached: false
            });
        } else {
            res.status(404).json({
                success: false,
                error: 'User not found'
            });
        }
        
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

router.get('/redis/:id', async (req, res) => {
    try {
        if (!redisCache.isAvailable()) {
            return res.status(503).json({
                success: false,
                error: 'Redis cache not available'
            });
        }
        
        const { id } = req.params;
        const cacheKey = `user:${id}`;
        
        let user = await redisCache.get(cacheKey);
        
        if (user) {
            return res.json({
                success: true,
                data: user,
                source: 'redis-cache',
                cached: true
            });
        }
        
        user = await database.findUserById(id);
        
        if (user) {
            await redisCache.set(cacheKey, user, 300);
            
            res.json({
                success: true,
                data: user,
                source: 'database',
                cached: false
            });
        } else {
            res.status(404).json({
                success: false,
                error: 'User not found'
            });
        }
        
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

router.get('/cache-aside/:id', async (req, res) => {
    try {
        const { id } = req.params;
        
        const result = await cacheAside.get(id, async (userId) => {
            return await database.findUserById(userId);
        });
        
        res.json({
            success: true,
            strategy: 'Cache-Aside',
            ...result,
            stats: cacheAside.getStats()
        });
        
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

router.get('/write-through/:id', async (req, res) => {
    try {
        const { id } = req.params;
        
        const result = await writeThrough.read(id);
        
        res.json({
            success: true,
            strategy: 'Write-Through',
            ...result,
            stats: writeThrough.getStats()
        });
        
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

router.get('/write-behind/:id', async (req, res) => {
    try {
        const { id } = req.params;
        
        const result = await writeBehind.read(id);
        
        res.json({
            success: true,
            strategy: 'Write-Behind',
            ...result,
            stats: writeBehind.getStats()
        });
        
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

router.get('/refresh-ahead/:id', async (req, res) => {
    try {
        const { id } = req.params;
        
        const result = await refreshAhead.read(id, async (userId) => {
            return await database.findUserById(userId);
        });
        
        res.json({
            success: true,
            strategy: 'Refresh-Ahead',
            ...result,
            stats: refreshAhead.getStats(),
            accessTracking: refreshAhead.getAccessTracking()
        });
        
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

router.post('/', async (req, res) => {
    try {
        const userData = req.body;
        
        const newUser = await database.createUser(userData);
        
        await memoryCache.del('all-users');
        await memoryCache.set(`user:${newUser.id}`, newUser, 300);
        
        if (redisCache.isAvailable()) {
            await redisCache.del('all-users');
            await redisCache.set(`user:${newUser.id}`, newUser, 300);
        }
        
        res.status(201).json({
            success: true,
            data: newUser,
            message: 'User created and caches updated'
        });
        
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

router.get('/compare/:id', async (req, res) => {
    try {
        const { id } = req.params;
        
        const strategies = [
            {
                name: 'Cache-Aside',
                execute: () => cacheAside.get(id, async (userId) => await database.findUserById(userId))
            },
            {
                name: 'Write-Through',
                execute: () => writeThrough.read(id)
            },
            {
                name: 'Write-Behind',
                execute: () => writeBehind.read(id)
            },
            {
                name: 'Refresh-Ahead',
                execute: () => refreshAhead.read(id, async (userId) => await database.findUserById(userId))
            }
        ];
        
        const results = {};
        
        for (const strategy of strategies) {
            const startTime = Date.now();
            try {
                const result = await strategy.execute();
                results[strategy.name] = {
                    ...result,
                    responseTime: Date.now() - startTime
                };
            } catch (error) {
                results[strategy.name] = {
                    error: error.message,
                    responseTime: Date.now() - startTime
                };
            }
        }
        
        res.json({
            success: true,
            userId: id,
            comparison: results,
            stats: {
                cacheAside: cacheAside.getStats(),
                writeThrough: writeThrough.getStats(),
                writeBehind: writeBehind.getStats(),
                refreshAhead: refreshAhead.getStats()
            }
        });
        
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

module.exports = router;