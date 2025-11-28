const { createClient } = require('redis');


class RedisConfig {
    constructor() {
        this.client = null;
        this.isConnected = false;
        this.retryAttempts = 0;
        this.maxRetries = 3;
        this.retryDelay = 2000; // 2 seconds
    }

    createClient() {
        const redisOptions = {
            socket: {
                host: process.env.REDIS_HOST || 'localhost',
                port: process.env.REDIS_PORT || 6379,
                reconnectStrategy: (retries) => {
                    if (retries < this.maxRetries) {
                        return this.retryDelay;
                    }
                    console.error('❌ Redis max reconnection attempts reached');
                    return false;
                }
            }
        };

        if (process.env.REDIS_PASSWORD) {
            redisOptions.password = process.env.REDIS_PASSWORD;
        }

        this.client = createClient(redisOptions);

        this.client.on('connect', () => {
            console.log('🔗 Redis client connecting...');
        });

        this.client.on('ready', () => {
            console.log('✅ Redis client ready');
            this.isConnected = true;
            this.retryAttempts = 0;
        });

        this.client.on('error', (error) => {
            console.error('❌ Redis client error:', error.message);
            this.isConnected = false;
        });

        this.client.on('end', () => {
            console.log('🔌 Redis client disconnected');
            this.isConnected = false;
        });

        return this.client;
    }

    getClient() {
        if (!this.client) {
            this.client = this.createClient();
        }
        return this.client;
    }

    async connect() {
        try {
            if (!this.client) {
                this.createClient();
            }
            
            if (!this.isConnected) {
                await this.client.connect();
            }
            
            return this.client;
        } catch (error) {
            console.error('❌ Failed to connect to Redis:', error.message);
            throw error;
        }
    }

    async testConnection() {
        try {
            await this.connect();
            const pong = await this.client.ping();
            if (pong === 'PONG') {
                console.log('🏓 Redis connection test successful');
                return true;
            }
            throw new Error('Invalid ping response');
        } catch (error) {
            console.error('❌ Redis connection test failed:', error.message);
            throw error;
        }
    }

    async disconnect() {
        try {
            if (this.client && this.isConnected) {
                await this.client.disconnect();
                console.log('👋 Redis client disconnected gracefully');
            }
        } catch (error) {
            console.error('❌ Error disconnecting Redis:', error.message);
        }
    }

    isAvailable() {
        return this.client && this.isConnected;
    }

    getConnectionInfo() {
        return {
            host: process.env.REDIS_HOST || 'localhost',
            port: process.env.REDIS_PORT || 6379,
            isConnected: this.isConnected,
            hasPassword: !!process.env.REDIS_PASSWORD
        };
    }
}

const redisConfig = new RedisConfig();

module.exports = redisConfig;