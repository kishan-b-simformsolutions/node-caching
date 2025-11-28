require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const redisConfig = require('./config/redis');
const { default: startupManager } = require('./utils/startup');

const cacheMiddleware = require('./middleware/cache-middleware');
const { default: responseCache } = require('./middleware/response-cache');

const userController = require('./controllers/user-controller');
const apiController = require('./controllers/api-controller');
const { cacheManagement, demonstrations } = require('./controllers/demo-controller');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(helmet());
app.use(cors());
app.use(express.json());

app.use(responseCache);

app.get('/', (req, res) => {
    res.json({
        message: 'Node.js Caching POC - Comprehensive Caching Strategies Demo',
        version: '1.0.0',
        endpoints: {
            'Memory Caching': {
                'GET /api/memory/users': 'Get users with memory caching',
                'POST /api/memory/users': 'Create user with cache update',
                'DELETE /api/memory/cache/:key': 'Clear specific memory cache'
            },
            'Redis Caching': {
                'GET /api/redis/users': 'Get users with Redis caching',
                'POST /api/redis/users': 'Create user with Redis cache update',
                'DELETE /api/redis/cache/:key': 'Clear specific Redis cache'
            },
            'Caching Strategies': {
                'GET /api/strategy/cache-aside/:id': 'Demonstrate Cache-Aside pattern',
                'GET /api/strategy/write-through/:id': 'Demonstrate Write-Through pattern',
                'GET /api/strategy/write-behind/:id': 'Demonstrate Write-Behind pattern',
                'GET /api/strategy/refresh-ahead/:id': 'Demonstrate Refresh-Ahead pattern'
            },
            'External API Caching': {
                'GET /api/external/weather/:city': 'Weather API with caching',
                'GET /api/external/users/:id': 'JSONPlaceholder API with caching'
            },
            'Cache Management': {
                'GET /api/demo/cache/stats': 'Get comprehensive cache statistics',
                'DELETE /api/demo/cache/clear': 'Clear all caches',
                'POST /api/demo/cache/warm-up': 'Pre-populate caches with sample data'
            },
            'Demo & Testing': {
                'GET /api/demo/performance/performance': 'Performance comparison demo',
                'GET /api/demo/performance/strategies': 'All caching strategies demo'
            }
        },
        documentation: 'See README.md for detailed information'
    });
});

app.get('/health', async (req, res) => {
    try {
        const healthResults = await startupManager.runHealthChecks();
        const status = healthResults.overall === 'healthy' ? 200 : 503;
        
        res.status(status).json({
            status: healthResults.overall,
            timestamp: healthResults.timestamp,
            checks: healthResults.checks,
            application: startupManager.getStatus()
        });
    } catch (error) {
        res.status(503).json({
            status: 'error',
            message: error.message,
            timestamp: new Date().toISOString()
        });
    }
});

app.use('/api/users', userController);
app.use('/api/external', apiController);
app.use('/api/demo/cache', cacheManagement);
app.use('/api/demo/performance', demonstrations);

app.use((error, req, res, next) => {
    console.error('Error occurred:', error);
    res.status(500).json({
        error: 'Internal server error',
        message: process.env.NODE_ENV === 'development' ? error.message : 'Something went wrong'
    });
});

app.use('*', (req, res) => {
    res.status(404).json({
        error: 'Route not found',
        message: `The route ${req.originalUrl} does not exist`
    });
});

async function initializeApp() {
    try {
        await startupManager.initialize();
        
        startupManager.setupGracefulShutdown();

        app.listen(PORT, () => {
            console.log(`🌐 Server is running at http://localhost:${PORT}`);
            console.log(`📋 Health check: http://localhost:${PORT}/health`);
        });
    } catch (error) {
        console.error('💥 Failed to initialize application:', error.message);
        process.exit(1);
    }
}

initializeApp();