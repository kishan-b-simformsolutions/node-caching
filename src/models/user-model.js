
class User {
    constructor(data) {
        this.id = data.id || null;
        this.name = data.name || '';
        this.email = data.email || '';
        this.role = data.role || 'user';
        this.createdAt = data.createdAt || new Date();
        this.updatedAt = data.updatedAt || new Date();
        this.isActive = data.isActive !== undefined ? data.isActive : true;
        this.metadata = data.metadata || {};
    }

    validate() {
        const errors = [];
        
        if (!this.name || this.name.trim().length < 2) {
            errors.push('Name must be at least 2 characters long');
        }
        
        if (!this.email || !this.isValidEmail(this.email)) {
            errors.push('Valid email is required');
        }
        
        if (!['admin', 'moderator', 'user'].includes(this.role)) {
            errors.push('Role must be admin, moderator, or user');
        }
        
        return {
            isValid: errors.length === 0,
            errors
        };
    }

    isValidEmail(email) {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        return emailRegex.test(email);
    }

    toJSON() {
        return {
            id: this.id,
            name: this.name,
            email: this.email,
            role: this.role,
            createdAt: this.createdAt,
            updatedAt: this.updatedAt,
            isActive: this.isActive,
            metadata: this.metadata
        };
    }

    static fromJSON(data) {
        return new User({
            ...data,
            createdAt: data.createdAt ? new Date(data.createdAt) : new Date(),
            updatedAt: data.updatedAt ? new Date(data.updatedAt) : new Date()
        });
    }

    getCacheKey(prefix = 'user') {
        return `${prefix}:${this.id}`;
    }

    update(updateData) {
        const allowedFields = ['name', 'email', 'role', 'isActive', 'metadata'];
        
        allowedFields.forEach(field => {
            if (updateData.hasOwnProperty(field)) {
                this[field] = updateData[field];
            }
        });
        
        this.updatedAt = new Date();
        return this;
    }

    hasRole(role) {
        return this.role === role;
    }

    isAdmin() {
        return this.role === 'admin';
    }

    getDisplayName() {
        return this.name || this.email.split('@')[0];
    }

    getAccountAge() {
        const now = new Date();
        const diffTime = Math.abs(now - this.createdAt);
        return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    }
}

const UserUtils = {
    generateSampleData(count = 5) {
        const sampleUsers = [];
        const names = ['John Doe', 'Jane Smith', 'Bob Johnson', 'Alice Brown', 'Charlie Wilson', 
                      'Emma Davis', 'Michael Miller', 'Sarah Wilson', 'David Jones', 'Lisa Garcia'];
        const roles = ['admin', 'moderator', 'user', 'user', 'user']; // More users than admins
        
        for (let i = 0; i < Math.min(count, names.length); i++) {
            const name = names[i];
            const email = name.toLowerCase().replace(' ', '.') + '@example.com';
            const role = roles[i % roles.length];
            
            sampleUsers.push(new User({
                id: (i + 1).toString(),
                name,
                email,
                role,
                createdAt: new Date(Date.now() - Math.random() * 30 * 24 * 60 * 60 * 1000), // Random date in last 30 days
                metadata: {
                    source: 'sample-data',
                    loginCount: Math.floor(Math.random() * 100),
                    lastLogin: new Date(Date.now() - Math.random() * 7 * 24 * 60 * 60 * 1000)
                }
            }));
        }
        
        return sampleUsers;
    },

    validateBulk(users) {
        const results = {
            valid: [],
            invalid: []
        };
        
        users.forEach((userData, index) => {
            const user = new User(userData);
            const validation = user.validate();
            
            if (validation.isValid) {
                results.valid.push({ index, user });
            } else {
                results.invalid.push({ index, user, errors: validation.errors });
            }
        });
        
        return results;
    },

    searchUsers(users, criteria = {}) {
        return users.filter(user => {
            if (criteria.role && user.role !== criteria.role) return false;
            if (criteria.isActive !== undefined && user.isActive !== criteria.isActive) return false;
            if (criteria.name && !user.name.toLowerCase().includes(criteria.name.toLowerCase())) return false;
            if (criteria.email && !user.email.toLowerCase().includes(criteria.email.toLowerCase())) return false;
            return true;
        });
    },

    sortUsers(users, field = 'createdAt', direction = 'desc') {
        return [...users].sort((a, b) => {
            let aVal = a[field];
            let bVal = b[field];
            
            if (field.includes('At') || field.includes('Date')) {
                aVal = new Date(aVal).getTime();
                bVal = new Date(bVal).getTime();
            }
            
            if (typeof aVal === 'string') {
                aVal = aVal.toLowerCase();
                bVal = bVal.toLowerCase();
            }
            
            if (direction === 'desc') {
                return bVal > aVal ? 1 : bVal < aVal ? -1 : 0;
            } else {
                return aVal > bVal ? 1 : aVal < bVal ? -1 : 0;
            }
        });
    },

    getUserStatistics(users) {
        const stats = {
            total: users.length,
            byRole: {},
            active: 0,
            inactive: 0,
            averageAge: 0,
            newest: null,
            oldest: null
        };
        
        if (users.length === 0) return stats;
        
        let totalAge = 0;
        let newestDate = new Date(0);
        let oldestDate = new Date();
        
        users.forEach(user => {
            stats.byRole[user.role] = (stats.byRole[user.role] || 0) + 1;
            
            if (user.isActive) {
                stats.active++;
            } else {
                stats.inactive++;
            }
            
            const age = user.getAccountAge();
            totalAge += age;
            
            const createdDate = new Date(user.createdAt);
            if (createdDate > newestDate) {
                newestDate = createdDate;
                stats.newest = user;
            }
            if (createdDate < oldestDate) {
                oldestDate = createdDate;
                stats.oldest = user;
            }
        });
        
        stats.averageAge = Math.round(totalAge / users.length);
        
        return stats;
    }
};

module.exports = {
    User,
    UserUtils
};