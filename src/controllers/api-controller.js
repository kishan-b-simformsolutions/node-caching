const express = require('express');
const axios = require('axios');
const memoryCache = require('../caching/memory-cache');
const redisCache = require('../caching/redis-cache');


const router = express.Router();

router.get('/weather/:city', async (req, res) => {
    try {
        const { city } = req.params;
        const cacheKey = `weather:${city.toLowerCase()}`;
        const ttl = 900; // 15 minutes for weather data
        
        let weatherData = await memoryCache.get(cacheKey);
        if (weatherData) {
            return res.json({
                success: true,
                data: weatherData,
                source: 'memory-cache',
                cached: true,
                city
            });
        }
        
        if (redisCache.isAvailable()) {
            weatherData = await redisCache.get(cacheKey);
            if (weatherData) {
                await memoryCache.set(cacheKey, weatherData, ttl);
                
                return res.json({
                    success: true,
                    data: weatherData,
                    source: 'redis-cache',
                    cached: true,
                    city
                });
            }
        }
        
        console.log(`🌤️  Fetching weather data for ${city} from external API`);
        
        const weatherResponse = await simulateWeatherAPI(city);
        
        if (weatherResponse) {
            await Promise.allSettled([
                memoryCache.set(cacheKey, weatherResponse, ttl),
                redisCache.isAvailable() ? redisCache.set(cacheKey, weatherResponse, ttl) : Promise.resolve()
            ]);
            
            res.json({
                success: true,
                data: weatherResponse,
                source: 'external-api',
                cached: false,
                city
            });
        } else {
            res.status(503).json({
                success: false,
                error: 'Weather service unavailable',
                city
            });
        }
        
    } catch (error) {
        console.error(`❌ Weather API error for ${req.params.city}:`, error.message);
        
        res.status(500).json({
            success: false,
            error: error.message,
            city: req.params.city
        });
    }
});

router.get('/users/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const cacheKey = `jsonplaceholder:user:${id}`;
        const ttl = 600; // 10 minutes
        
        let userData = await memoryCache.get(cacheKey);
        if (userData) {
            return res.json({
                success: true,
                data: userData,
                source: 'memory-cache',
                cached: true,
                userId: id
            });
        }
        
        if (redisCache.isAvailable()) {
            userData = await redisCache.get(cacheKey);
            if (userData) {
                await memoryCache.set(cacheKey, userData, ttl);
                
                return res.json({
                    success: true,
                    data: userData,
                    source: 'redis-cache',
                    cached: true,
                    userId: id
                });
            }
        }
        
        console.log(`👤 Simulating user ${id} fetch from external API`);
        
        userData = await simulateUserAPI(id);
        
        if (userData) {
            await Promise.allSettled([
                memoryCache.set(cacheKey, userData, ttl),
                redisCache.isAvailable() ? redisCache.set(cacheKey, userData, ttl) : Promise.resolve()
            ]);
            
            res.json({
                success: true,
                data: userData,
                source: 'simulated-api',
                cached: false,
                userId: id
            });
        } else {
            res.status(404).json({
                success: false,
                error: 'User not found',
                userId: id
            });
        }
        
    } catch (error) {
        console.error(`❌ User API error for user ${req.params.id}:`, error.message);
        
        res.status(500).json({
            success: false,
            error: 'External API error',
            details: error.message,
            userId: req.params.id
        });
    }
});

router.post('/warm-cache', async (req, res) => {
    try {
        const { cities = ['London', 'Paris', 'Tokyo'], userIds = [1, 2, 3, 4, 5] } = req.body;
        
        const results = {
            weather: [],
            users: [],
            errors: []
        };
        
        for (const city of cities) {
            try {
                const weatherData = await simulateWeatherAPI(city);
                if (weatherData) {
                    const cacheKey = `weather:${city.toLowerCase()}`;
                    await Promise.allSettled([
                        memoryCache.set(cacheKey, weatherData, 900),
                        redisCache.isAvailable() ? redisCache.set(cacheKey, weatherData, 900) : Promise.resolve()
                    ]);
                    results.weather.push(city);
                }
            } catch (error) {
                results.errors.push({ type: 'weather', city, error: error.message });
            }
        }
        
        for (const userId of userIds) {
            try {
                const userData = await simulateUserAPI(userId);
                
                if (userData) {
                    const cacheKey = `jsonplaceholder:user:${userId}`;
                    await Promise.allSettled([
                        memoryCache.set(cacheKey, userData, 600),
                        redisCache.isAvailable() ? redisCache.set(cacheKey, userData, 600) : Promise.resolve()
                    ]);
                    results.users.push(userId);
                }
            } catch (error) {
                results.errors.push({ type: 'user', userId, error: error.message });
            }
        }
        
        res.json({
            success: true,
            message: 'Cache warming completed',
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

router.delete('/cache/clear', async (req, res) => {
    try {
        const patterns = ['weather:', 'jsonplaceholder:'];
        const results = {
            memory: 0,
            redis: 0
        };
        
        const memoryKeys = memoryCache.getKeys();
        for (const key of memoryKeys) {
            if (patterns.some(pattern => key.includes(pattern))) {
                await memoryCache.del(key);
                results.memory++;
            }
        }
        
        if (redisCache.isAvailable()) {
            for (const pattern of patterns) {
                const redisKeys = await redisCache.getKeys(`*${pattern}*`);
                for (const key of redisKeys) {
                    await redisCache.del(key);
                    results.redis++;
                }
            }
        }
        
        res.json({
            success: true,
            message: 'External API caches cleared',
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

async function simulateWeatherAPI(city) {
    await new Promise(resolve => setTimeout(resolve, Math.random() * 1000 + 500));
    
    if (Math.random() < 0.1) {
        throw new Error('Weather service temporarily unavailable');
    }
    
    const weatherConditions = ['sunny', 'cloudy', 'rainy', 'snowy', 'windy'];
    const temperatures = [-5, 0, 5, 10, 15, 20, 25, 30, 35];
    
    return {
        city: city,
        temperature: temperatures[Math.floor(Math.random() * temperatures.length)],
        condition: weatherConditions[Math.floor(Math.random() * weatherConditions.length)],
        humidity: Math.floor(Math.random() * 100),
        windSpeed: Math.floor(Math.random() * 30),
        timestamp: new Date().toISOString(),
        source: 'simulated-weather-api'
    };
}

async function simulateUserAPI(userId) {
    await new Promise(resolve => setTimeout(resolve, Math.random() * 800 + 200));
    
    const id = parseInt(userId);
    if (id < 1 || id > 10) {
        return null; // User not found
    }
    
    const names = ['John Doe', 'Jane Smith', 'Bob Johnson', 'Alice Brown', 'Charlie Wilson', 
                  'Emma Davis', 'Michael Miller', 'Sarah Wilson', 'David Jones', 'Lisa Garcia'];
    
    return {
        id: id,
        name: names[id - 1],
        email: `user${id}@example.com`,
        phone: `555-000${id.toString().padStart(4, '0')}`,
        website: `user${id}.example.com`,
        address: {
            street: `${id}00 Main St`,
            city: 'Sample City',
            zipcode: `1000${id}`
        },
        company: {
            name: `Company ${id}`,
            catchPhrase: 'Sample catchphrase',
            bs: 'sample business'
        }
    };
}

module.exports = router;