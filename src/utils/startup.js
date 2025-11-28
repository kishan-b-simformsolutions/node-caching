
const redisClient = require('../config/redis');
const database = require('../config/database');
const memoryCache = require('../caching/memory-cache');
const { UserUtils } = require('../models/user-model');

class StartupManager {
    constructor() {
        this.healthChecks = [];
        this.initializationSteps = [];
        this.isInitialized = false;
    }

    addHealthCheck(name, checkFunction) {
        this.healthChecks.push({ name, check: checkFunction });
    }

    addInitializationStep(name, stepFunction) {
        this.initializationSteps.push({ name, step: stepFunction });
    }

    async initialize() {
        console.log('\n🚀 Starting Node.js Caching POC Application...\n');

        try {
            this.registerDefaultSteps();

            for (const { name, step } of this.initializationSteps) {
                console.log(`📋 ${name}...`);
                try {
                    await step();
                    console.log(`✅ ${name} completed`);
                } catch (error) {
                    console.error(`❌ ${name} failed:`, error.message);
                    throw error;
                }
            }

            this.isInitialized = true;
            console.log('\n🎉 Application initialized successfully!\n');

            this.printApplicationInfo();

        } catch (error) {
            console.error('\n💥 Application initialization failed:', error.message);
            process.exit(1);
        }
    }

    registerDefaultSteps() {
        this.addInitializationStep('Testing Redis connection', async () => {
            try {
                const client = redisClient.getClient();
                await client.ping();
                console.log('   ✅ Redis connection established');
            } catch (error) {
                console.log('   ⚠️  Redis connection failed, continuing without Redis cache');
            }
        });

        this.addInitializationStep('Initializing memory cache', async () => {
            const stats = memoryCache.getStats();
            console.log(`   ✅ Memory cache ready (keys: ${stats.keys})`);
        });

        this.addInitializationStep('Setting up database with sample data', async () => {
            const existingUsers = await database.findAllUsers();
            
            if (existingUsers.length === 0) {
                const sampleUsers = UserUtils.generateSampleData(10);
                for (const user of sampleUsers) {
                    await database.createUser(user.toJSON());
                }
                console.log(`   ✅ Created ${sampleUsers.length} sample users`);
            } else {
                console.log(`   ✅ Database already has ${existingUsers.length} users`);
            }
        });

        this.addInitializationStep('Warming up caches', async () => {
            console.log('   ✅ Cache warming completed (placeholder)');
        });

        this.addInitializationStep('Registering health checks', async () => {
            this.registerDefaultHealthChecks();
            console.log(`   ✅ Registered ${this.healthChecks.length} health checks`);
        });
    }

    registerDefaultHealthChecks() {
        this.addHealthCheck('Redis', async () => {
            try {
                const client = redisClient.getClient();
                await client.ping();
                return { status: 'healthy', message: 'Redis connection OK' };
            } catch (error) {
                return { status: 'unhealthy', message: `Redis error: ${error.message}` };
            }
        });

        this.addHealthCheck('Memory Cache', async () => {
            try {
                const stats = memoryCache.getStats();
                return { 
                    status: 'healthy', 
                    message: `Memory cache OK (${stats.keys} keys, ${stats.hits} hits)` 
                };
            } catch (error) {
                return { status: 'unhealthy', message: `Memory cache error: ${error.message}` };
            }
        });

        this.addHealthCheck('Database', async () => {
            try {
                const users = await database.findAllUsers();
                return { 
                    status: 'healthy', 
                    message: `Database OK (${users.length} users)` 
                };
            } catch (error) {
                return { status: 'unhealthy', message: `Database error: ${error.message}` };
            }
        });
    }

    async runHealthChecks() {
        const results = {
            timestamp: new Date().toISOString(),
            overall: 'healthy',
            checks: {}
        };

        for (const { name, check } of this.healthChecks) {
            try {
                const result = await check();
                results.checks[name] = result;
                
                if (result.status !== 'healthy') {
                    results.overall = 'unhealthy';
                }
            } catch (error) {
                results.checks[name] = {
                    status: 'error',
                    message: error.message
                };
                results.overall = 'unhealthy';
            }
        }

        return results;
    }

    printApplicationInfo() {
        const info = `
╔══════════════════════════════════════════════════════════════╗
║                   NODE.JS CACHING POC                       ║
╠══════════════════════════════════════════════════════════════╣
║                                                              ║
║ 🛠️  Technologies: Node.js, Express, Redis, Memory Cache     ║
║ 📊 Strategies: Cache-Aside, Write-Through, Write-Behind     ║
║              Refresh-Ahead, Multi-level Caching            ║
║                                                              ║
╠══════════════════════════════════════════════════════════════╣
║                      API ENDPOINTS                           ║
╠══════════════════════════════════════════════════════════════╣
║                                                              ║
║ 🔍 Health Check: GET /health                                ║
║                                                              ║
║ 👥 User Management (Memory Cache):                          ║
║    • GET /api/users/memory                                   ║
║    • GET /api/users/memory/:id                              ║
║    • POST /api/users/memory                                 ║
║                                                              ║
║ 👥 User Management (Redis Cache):                           ║
║    • GET /api/users/redis                                   ║
║    • GET /api/users/redis/:id                               ║
║    • POST /api/users/redis                                  ║
║                                                              ║
║ 📝 Caching Strategies:                                      ║
║    • GET /api/users/cache-aside/:id                         ║
║    • GET /api/users/write-through/:id                       ║
║    • GET /api/users/write-behind/:id                        ║
║    • GET /api/users/refresh-ahead/:id                       ║
║                                                              ║
║ 🌐 External API Caching:                                    ║
║    • GET /api/external/weather/:city                        ║
║    • GET /api/external/users/:id                            ║
║    • GET /api/external/posts                                ║
║                                                              ║
║ 📊 Demo & Performance:                                      ║
║    • GET /api/demo/stats                                    ║
║    • GET /api/demo/performance                              ║
║    • GET /api/demo/strategies                               ║
║    • POST /api/demo/clear-cache                             ║
║                                                              ║
╠══════════════════════════════════════════════════════════════╣
║                     GETTING STARTED                         ║
╠══════════════════════════════════════════════════════════════╣
║                                                              ║
║ 1. Visit http://localhost:3000/health to check status      ║
║ 2. Try http://localhost:3000/api/demo/stats for overview   ║
║ 3. Test performance at /api/demo/performance               ║
║ 4. Compare strategies at /api/demo/strategies              ║
║                                                              ║
║ 📚 Check the README.md for detailed documentation          ║
║                                                              ║
╚══════════════════════════════════════════════════════════════╝
        `.trim();

        console.log(info);
        
        console.log('\n💡 Quick Tips:');
        console.log('   • Use /api/demo/performance to compare caching performance');
        console.log('   • Try /api/demo/clear-cache to reset all caches');
        console.log('   • Monitor /health endpoint for application status');
        console.log('   • Check browser network tab to see cache headers\n');
    }

    async shutdown(signal) {
        console.log(`\n📡 Received ${signal}. Starting graceful shutdown...`);

        try {
            if (redisClient.isConnected()) {
                await redisClient.disconnect();
                console.log('✅ Redis connection closed');
            }

            
            console.log('👋 Graceful shutdown completed');
            process.exit(0);
        } catch (error) {
            console.error('❌ Error during shutdown:', error.message);
            process.exit(1);
        }
    }

    setupGracefulShutdown() {
        const signals = ['SIGINT', 'SIGTERM', 'SIGUSR2'];
        
        signals.forEach(signal => {
            process.on(signal, () => this.shutdown(signal));
        });

        process.on('uncaughtException', (error) => {
            console.error('💥 Uncaught Exception:', error);
            this.shutdown('uncaughtException');
        });

        process.on('unhandledRejection', (reason, promise) => {
            console.error('💥 Unhandled Rejection at:', promise, 'reason:', reason);
            this.shutdown('unhandledRejection');
        });
    }

    getStatus() {
        return {
            initialized: this.isInitialized,
            timestamp: new Date().toISOString(),
            uptime: process.uptime(),
            memory: process.memoryUsage(),
            version: process.version,
            platform: process.platform
        };
    }
}

const startupManager = new StartupManager();

module.exports = {
    StartupManager,
    default: startupManager
};