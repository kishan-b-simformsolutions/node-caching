
class MockDatabase {
    constructor() {
        this.users = new Map();
        this.queryLog = [];
        this.simulateLatency = true;
        this.baseLatency = 100; // Base latency in ms
        this.errorRate = 0.05; // 5% error rate for testing
        
        this.initializeSampleData();
    }

    initializeSampleData() {
        const sampleUsers = [
            { id: '1', name: 'John Doe', email: 'john@example.com', role: 'admin', createdAt: new Date('2023-01-15') },
            { id: '2', name: 'Jane Smith', email: 'jane@example.com', role: 'user', createdAt: new Date('2023-02-20') },
            { id: '3', name: 'Bob Johnson', email: 'bob@example.com', role: 'moderator', createdAt: new Date('2023-03-10') },
            { id: '4', name: 'Alice Brown', email: 'alice@example.com', role: 'user', createdAt: new Date('2023-04-05') },
            { id: '5', name: 'Charlie Wilson', email: 'charlie@example.com', role: 'user', createdAt: new Date('2023-05-12') }
        ];

        sampleUsers.forEach(user => {
            this.users.set(user.id, user);
        });

    }

    async simulateDelay(operation = 'query') {
        if (!this.simulateLatency) return;
        
        let delay = this.baseLatency;
        
        switch (operation) {
            case 'select':
                delay = Math.random() * 50 + 25; // 25-75ms
                break;
            case 'insert':
                delay = Math.random() * 100 + 50; // 50-150ms
                break;
            case 'update':
                delay = Math.random() * 80 + 40; // 40-120ms
                break;
            case 'delete':
                delay = Math.random() * 60 + 30; // 30-90ms
                break;
            default:
                delay = Math.random() * 100 + 50; // 50-150ms
        }
        
        await new Promise(resolve => setTimeout(resolve, delay));
        return delay;
    }

    logQuery(operation, params, duration) {
        const logEntry = {
            timestamp: new Date(),
            operation,
            params,
            duration,
            id: Math.random().toString(36).substr(2, 9)
        };
        
        this.queryLog.push(logEntry);
        
        if (this.queryLog.length > 100) {
            this.queryLog.shift();
        }
        
        console.log(`📈 DB Query: ${operation} - ${duration.toFixed(2)}ms`);
    }

    simulateError() {
        if (Math.random() < this.errorRate) {
            throw new Error('Simulated database connection error');
        }
    }

    async findAllUsers() {
        const startTime = Date.now();
        
        try {
            this.simulateError();
            const delay = await this.simulateDelay('select');
            
            const users = Array.from(this.users.values());
            const duration = Date.now() - startTime;
            
            this.logQuery('SELECT_ALL_USERS', {}, duration);
            
            return users;
        } catch (error) {
            console.error('❌ Database error in findAllUsers:', error.message);
            throw error;
        }
    }

    async findUserById(id) {
        const startTime = Date.now();
        
        try {
            this.simulateError();
            const delay = await this.simulateDelay('select');
            
            const user = this.users.get(id);
            const duration = Date.now() - startTime;
            
            this.logQuery('SELECT_USER_BY_ID', { id }, duration);
            
            return user || null;
        } catch (error) {
            console.error(`❌ Database error in findUserById(${id}):`, error.message);
            throw error;
        }
    }

    async createUser(userData) {
        const startTime = Date.now();
        
        try {
            this.simulateError();
            const delay = await this.simulateDelay('insert');
            
            const user = {
                id: Date.now().toString(),
                ...userData,
                createdAt: new Date(),
                updatedAt: new Date()
            };
            
            this.users.set(user.id, user);
            const duration = Date.now() - startTime;
            
            this.logQuery('INSERT_USER', { userData }, duration);
            
            return user;
        } catch (error) {
            console.error('❌ Database error in createUser:', error.message);
            throw error;
        }
    }

    async updateUser(id, updateData) {
        const startTime = Date.now();
        
        try {
            this.simulateError();
            const delay = await this.simulateDelay('update');
            
            const existingUser = this.users.get(id);
            if (!existingUser) {
                throw new Error(`User with id ${id} not found`);
            }
            
            const updatedUser = {
                ...existingUser,
                ...updateData,
                updatedAt: new Date()
            };
            
            this.users.set(id, updatedUser);
            const duration = Date.now() - startTime;
            
            this.logQuery('UPDATE_USER', { id, updateData }, duration);
            
            return updatedUser;
        } catch (error) {
            console.error(`❌ Database error in updateUser(${id}):`, error.message);
            throw error;
        }
    }

    async deleteUser(id) {
        const startTime = Date.now();
        
        try {
            this.simulateError();
            const delay = await this.simulateDelay('delete');
            
            const deleted = this.users.delete(id);
            const duration = Date.now() - startTime;
            
            this.logQuery('DELETE_USER', { id }, duration);
            
            return deleted;
        } catch (error) {
            console.error(`❌ Database error in deleteUser(${id}):`, error.message);
            throw error;
        }
    }

    getQueryStats() {
        const stats = {
            totalQueries: this.queryLog.length,
            averageQueryTime: 0,
            queryTypes: {},
            recentQueries: this.queryLog.slice(-10)
        };
        
        if (this.queryLog.length > 0) {
            const totalDuration = this.queryLog.reduce((sum, query) => sum + query.duration, 0);
            stats.averageQueryTime = totalDuration / this.queryLog.length;
            
            this.queryLog.forEach(query => {
                stats.queryTypes[query.operation] = (stats.queryTypes[query.operation] || 0) + 1;
            });
        }
        
        return stats;
    }

    reset() {
        this.users.clear();
        this.queryLog = [];
        this.initializeSampleData();
    }

    configure(options = {}) {
        if (options.hasOwnProperty('simulateLatency')) {
            this.simulateLatency = options.simulateLatency;
        }
        if (options.hasOwnProperty('baseLatency')) {
            this.baseLatency = options.baseLatency;
        }
        if (options.hasOwnProperty('errorRate')) {
            this.errorRate = options.errorRate;
        }
        
        console.log('⚙️  Database configuration updated:', {
            simulateLatency: this.simulateLatency,
            baseLatency: this.baseLatency,
            errorRate: this.errorRate
        });
    }
}

const database = new MockDatabase();

module.exports = database;