const express = require('express');
const memoryCache = require('../caching/memory-cache');
const redisCache = require('../caching/redis-cache');
const { default: cacheAside } = require('../caching/cache-aside');
const { default: writeThrough } = require('../caching/write-through');
const { default: writeBehind } = require('../caching/write-behind');
const { default: refreshAhead } = require('../caching/refresh-ahead');
const database = require('../config/database');


const cacheManagement = express.Router();

cacheManagement.get('/stats', async (req, res) => {
    try {
        const stats = {
            memory: memoryCache.getStats(),
            redis: redisCache.isAvailable() ? await redisCache.getStats() : null,
            strategies: {
                cacheAside: cacheAside.getStats(),
                writeThrough: writeThrough.getStats(),
                writeBehind: writeBehind.getStats(),
                refreshAhead: refreshAhead.getStats()
            },
            system: {
                uptime: process.uptime(),
                memory: process.memoryUsage(),
                version: process.version,
                platform: process.platform
            }
        };

        res.json({
            success: true,
            timestamp: new Date().toISOString(),
            stats
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

cacheManagement.delete('/clear', async (req, res) => {
    try {
        const results = {
            memory: 0,
            redis: 0,
            strategies: {}
        };

        const memoryKeys = memoryCache.getKeys();
        results.memory = memoryKeys.length;
        memoryCache.flushAll();

        if (redisCache.isAvailable()) {
            results.redis = await redisCache.clear();
        }

        results.strategies.cacheAside = cacheAside.clear();
        results.strategies.writeThrough = writeThrough.clear();
        results.strategies.writeBehind = writeBehind.clear();
        results.strategies.refreshAhead = refreshAhead.clear();

        res.json({
            success: true,
            message: 'All caches cleared',
            cleared: results,
            stats: {
                memory: memoryCache.getStats(),
                redis: redisCache.isAvailable() ? await redisCache.getStats() : null
            }
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

cacheManagement.post('/warm-up', async (req, res) => {
    try {
        const { userCount = 5, includeStrategies = true } = req.body;
        
        const users = await database.findAllUsers();
        const sampleUsers = users.slice(0, userCount);
        
        const warmupData = {};
        sampleUsers.forEach(user => {
            warmupData[`user:${user.id}`] = user;
        });
        warmupData['all-users'] = sampleUsers;
        
        const results = {
            memory: 0,
            redis: 0,
            strategies: {}
        };
        
        try {
            results.memory = await memoryCache.warmUp(warmupData, 300);
        } catch (error) {
            console.error('Memory cache warm up error:', error.message);
        }
        
        if (redisCache.isAvailable()) {
            try {
                results.redis = await redisCache.warmUp(warmupData, 300);
            } catch (error) {
                console.error('Redis cache warm up error:', error.message);
            }
        }
        
        if (includeStrategies) {
            try {
                const strategyData = {};
                sampleUsers.forEach(user => {
                    strategyData[user.id] = user;
                });
                
                results.strategies.cacheAside = await cacheAside.warmUp(strategyData, 300);
                results.strategies.writeThrough = true; // Write-through doesn't need warming
                results.strategies.writeBehind = true; // Write-behind doesn't need warming
                results.strategies.refreshAhead = await refreshAhead.warmUp(strategyData, 300);
            } catch (error) {
                console.error('Strategy warm up error:', error.message);
            }
        }
        
        res.json({
            success: true,
            message: 'Cache warm up completed',
            warmedItems: Object.keys(warmupData).length,
            results,
            stats: {
                memory: memoryCache.getStats(),
                redis: redisCache.isAvailable() ? await redisCache.getStats() : null
            }
        });
        
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

cacheManagement.post('/reset-stats', async (req, res) => {
    try {
        memoryCache.resetStats();
        redisCache.resetStats();
        
        cacheAside.resetStats();
        writeThrough.resetStats();
        writeBehind.resetStats();
        refreshAhead.resetStats();
        
        if (req.body.resetDatabase) {
            database.reset();
        }
        
        res.json({
            success: true,
            message: 'All statistics reset',
            stats: {
                memory: memoryCache.getStats(),
                redis: redisCache.isAvailable() ? await redisCache.getStats() : null,
                strategies: {
                    cacheAside: cacheAside.getStats(),
                    writeThrough: writeThrough.getStats(),
                    writeBehind: writeBehind.getStats(),
                    refreshAhead: refreshAhead.getStats()
                }
            }
        });
        
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

const demonstrations = express.Router();

demonstrations.get('/performance', async (req, res) => {
    try {
        const { iterations = 10, userId = '1' } = req.query;
        const results = {
            directDatabase: [],
            memoryCache: [],
            redisCache: [],
            strategies: {
                cacheAside: [],
                writeThrough: [],
                writeBehind: [],
                refreshAhead: []
            }
        };
        
        for (let i = 0; i < iterations; i++) {
            const startTime = Date.now();
            await database.findUserById(userId);
            results.directDatabase.push(Date.now() - startTime);
        }
        
        const user = await database.findUserById(userId);
        if (user) {
            await memoryCache.set(`perf-test:${userId}`, user, 300);
            if (redisCache.isAvailable()) {
                await redisCache.set(`perf-test:${userId}`, user, 300);
            }
        }
        
        for (let i = 0; i < iterations; i++) {
            const startTime = Date.now();
            await memoryCache.get(`perf-test:${userId}`);
            results.memoryCache.push(Date.now() - startTime);
        }
        
        if (redisCache.isAvailable()) {
            for (let i = 0; i < iterations; i++) {
                const startTime = Date.now();
                await redisCache.get(`perf-test:${userId}`);
                results.redisCache.push(Date.now() - startTime);
            }
        }
        
        const strategies = [
            { name: 'cacheAside', strategy: cacheAside },
            { name: 'writeThrough', strategy: writeThrough },
            { name: 'writeBehind', strategy: writeBehind },
            { name: 'refreshAhead', strategy: refreshAhead }
        ];
        
        for (const { name, strategy } of strategies) {
            for (let i = 0; i < Math.min(iterations, 5); i++) { // Fewer iterations for strategies
                const startTime = Date.now();
                
                if (name === 'cacheAside') {
                    await strategy.get(userId, async (id) => await database.findUserById(id));
                } else if (name === 'refreshAhead') {
                    await strategy.read(userId, async (id) => await database.findUserById(id));
                } else {
                    await strategy.read(userId);
                }
                
                results.strategies[name].push(Date.now() - startTime);
            }
        }
        
        const calculateStats = (times) => {
            if (times.length === 0) return { avg: 0, min: 0, max: 0, total: 0 };
            return {
                avg: (times.reduce((a, b) => a + b, 0) / times.length).toFixed(2),
                min: Math.min(...times),
                max: Math.max(...times),
                total: times.reduce((a, b) => a + b, 0)
            };
        };
        
        const performanceAnalysis = {
            directDatabase: calculateStats(results.directDatabase),
            memoryCache: calculateStats(results.memoryCache),
            redisCache: redisCache.isAvailable() ? calculateStats(results.redisCache) : null,
            strategies: {
                cacheAside: calculateStats(results.strategies.cacheAside),
                writeThrough: calculateStats(results.strategies.writeThrough),
                writeBehind: calculateStats(results.strategies.writeBehind),
                refreshAhead: calculateStats(results.strategies.refreshAhead)
            }
        };
        
        res.json({
            success: true,
            testConfiguration: {
                iterations: parseInt(iterations),
                userId,
                redisAvailable: redisCache.isAvailable()
            },
            rawResults: results,
            analysis: performanceAnalysis,
            insights: generatePerformanceInsights(performanceAnalysis)
        });
        
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

demonstrations.get('/strategies', async (req, res) => {
    try {
        const { userId = '1' } = req.query;
        
        const strategyDemonstrations = [];
        
        const cacheAsideStart = Date.now();
        const cacheAsideResult = await cacheAside.get(userId, async (id) => {
            return await database.findUserById(id);
        });
        strategyDemonstrations.push({
            strategy: 'Cache-Aside (Lazy Loading)',
            description: 'Check cache first, fetch from database on miss, then cache the result',
            result: cacheAsideResult,
            responseTime: Date.now() - cacheAsideStart,
            stats: cacheAside.getStats(),
            advantages: [
                'Only requested data is cached (memory efficient)',
                'Cache failures don\'t affect application (resilient)',
                'Simple to implement and understand'
            ],
            disadvantages: [
                'Cache miss penalty (extra database query)',
                'Potential cache stampede on popular items',
                'Data might be stale if not properly invalidated'
            ]
        });
        
        const writeThroughStart = Date.now();
        const writeThroughResult = await writeThrough.read(userId);
        strategyDemonstrations.push({
            strategy: 'Write-Through',
            description: 'Write to cache and database simultaneously, ensuring consistency',
            result: writeThroughResult,
            responseTime: Date.now() - writeThroughStart,
            stats: writeThrough.getStats(),
            advantages: [
                'Data consistency between cache and database',
                'No cache miss penalty for reads',
                'Simple consistency model'
            ],
            disadvantages: [
                'Higher write latency (writes to both cache and DB)',
                'Cache might contain data that\'s never read',
                'More complex error handling for partial failures'
            ]
        });
        
        const writeBehindStart = Date.now();
        const writeBehindResult = await writeBehind.read(userId);
        strategyDemonstrations.push({
            strategy: 'Write-Behind (Write-Back)',
            description: 'Write to cache immediately, database write is deferred and batched',
            result: writeBehindResult,
            responseTime: Date.now() - writeBehindStart,
            stats: writeBehind.getStats(),
            pendingWrites: writeBehind.getPendingWrites(),
            advantages: [
                'Fastest write performance (cache-speed writes)',
                'Natural write batching reduces database load',
                'Can handle write spikes better'
            ],
            disadvantages: [
                'Data loss risk if cache fails before flush',
                'Eventual consistency (cache and DB may be out of sync)',
                'More complex implementation with background processing'
            ]
        });
        
        const refreshAheadStart = Date.now();
        const refreshAheadResult = await refreshAhead.read(userId, async (id) => {
            return await database.findUserById(id);
        });
        strategyDemonstrations.push({
            strategy: 'Refresh-Ahead',
            description: 'Proactively refresh cache entries before they expire',
            result: refreshAheadResult,
            responseTime: Date.now() - refreshAheadStart,
            stats: refreshAhead.getStats(),
            accessTracking: refreshAhead.getAccessTracking(),
            advantages: [
                'No cache miss penalty for frequently accessed data',
                'Prevents cache stampedes on popular items',
                'Consistent low latency for hot data'
            ],
            disadvantages: [
                'More complex implementation with background processing',
                'May refresh data that\'s no longer needed',
                'Requires monitoring and heuristics for refresh decisions'
            ]
        });
        
        res.json({
            success: true,
            userId,
            strategyDemonstrations,
            summary: {
                totalStrategies: strategyDemonstrations.length,
                fastestStrategy: strategyDemonstrations.reduce((fastest, current) => 
                    current.responseTime < fastest.responseTime ? current : fastest
                ).strategy,
                recommendations: generateStrategyRecommendations()
            }
        });
        
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

function generatePerformanceInsights(analysis) {
    const insights = [];
    
    const dbAvg = parseFloat(analysis.directDatabase.avg);
    const memoryAvg = parseFloat(analysis.memoryCache.avg);
    const redisAvg = analysis.redisCache ? parseFloat(analysis.redisCache.avg) : null;
    
    if (memoryAvg > 0) {
        const memoryImprovement = ((dbAvg - memoryAvg) / dbAvg * 100).toFixed(1);
        insights.push(`Memory cache is ${memoryImprovement}% faster than direct database access`);
    }
    
    if (redisAvg && redisAvg > 0) {
        const redisImprovement = ((dbAvg - redisAvg) / dbAvg * 100).toFixed(1);
        insights.push(`Redis cache is ${redisImprovement}% faster than direct database access`);
        
        if (memoryAvg > 0) {
            const memoryVsRedis = memoryAvg < redisAvg ? 
                `Memory cache is ${((redisAvg - memoryAvg) / redisAvg * 100).toFixed(1)}% faster than Redis` :
                `Redis cache is ${((memoryAvg - redisAvg) / memoryAvg * 100).toFixed(1)}% faster than Memory`;
            insights.push(memoryVsRedis);
        }
    }
    
    insights.push('Use multi-level caching (Memory + Redis) for optimal performance');
    insights.push('Cache frequently accessed data with appropriate TTL values');
    
    return insights;
}

function generateStrategyRecommendations() {
    return {
        'Cache-Aside': 'Best for: Read-heavy workloads, fault tolerance required',
        'Write-Through': 'Best for: Strong consistency requirements, balanced read/write workloads',
        'Write-Behind': 'Best for: Write-heavy workloads, can tolerate eventual consistency',
        'Refresh-Ahead': 'Best for: Predictable access patterns, zero cache miss tolerance'
    };
}

module.exports = {
    cacheManagement,
    demonstrations
};