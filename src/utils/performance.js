
class PerformanceTester {
    constructor() {
        this.results = [];
    }

    async measureAsync(name, asyncFn, iterations = 1) {
        const results = [];
        
        for (let i = 0; i < iterations; i++) {
            const start = process.hrtime.bigint();
            
            try {
                const result = await asyncFn();
                const end = process.hrtime.bigint();
                const duration = Number(end - start) / 1000000; // Convert to milliseconds
                
                results.push({
                    iteration: i + 1,
                    duration,
                    success: true,
                    result: typeof result === 'object' ? JSON.stringify(result).length : result
                });
            } catch (error) {
                const end = process.hrtime.bigint();
                const duration = Number(end - start) / 1000000;
                
                results.push({
                    iteration: i + 1,
                    duration,
                    success: false,
                    error: error.message
                });
            }
        }
        
        const performance = this.calculateStatistics(name, results);
        this.results.push(performance);
        
        return performance;
    }

    calculateStatistics(name, results) {
        const durations = results.filter(r => r.success).map(r => r.duration);
        const successCount = results.filter(r => r.success).length;
        
        if (durations.length === 0) {
            return {
                name,
                totalIterations: results.length,
                successRate: 0,
                averageDuration: 0,
                minDuration: 0,
                maxDuration: 0,
                medianDuration: 0,
                standardDeviation: 0,
                totalDuration: 0
            };
        }
        
        const sorted = durations.sort((a, b) => a - b);
        const sum = durations.reduce((a, b) => a + b, 0);
        const avg = sum / durations.length;
        
        const variance = durations.reduce((acc, val) => acc + Math.pow(val - avg, 2), 0) / durations.length;
        const stdDev = Math.sqrt(variance);
        
        return {
            name,
            totalIterations: results.length,
            successCount,
            successRate: (successCount / results.length) * 100,
            averageDuration: Number(avg.toFixed(3)),
            minDuration: Number(sorted[0].toFixed(3)),
            maxDuration: Number(sorted[sorted.length - 1].toFixed(3)),
            medianDuration: Number(sorted[Math.floor(sorted.length / 2)].toFixed(3)),
            standardDeviation: Number(stdDev.toFixed(3)),
            totalDuration: Number(sum.toFixed(3)),
            rawResults: results
        };
    }

    async compareCacheStrategies(strategies, testData, iterations = 10) {
        console.log(`\n🧪 Running cache strategy comparison (${iterations} iterations each)...`);
        
        const comparisonResults = {};
        
        for (const [strategyName, strategyFn] of Object.entries(strategies)) {
            console.log(`   Testing ${strategyName}...`);
            
            const performance = await this.measureAsync(
                strategyName,
                () => strategyFn(testData),
                iterations
            );
            
            comparisonResults[strategyName] = performance;
        }
        
        return {
            timestamp: new Date().toISOString(),
            testData,
            iterations,
            results: comparisonResults,
            winner: this.findBestPerformer(comparisonResults),
            summary: this.generateComparisonSummary(comparisonResults)
        };
    }

    findBestPerformer(results) {
        let best = null;
        let bestScore = Infinity;
        
        for (const [name, stats] of Object.entries(results)) {
            const score = stats.averageDuration * (1 - stats.successRate / 100);
            
            if (score < bestScore) {
                bestScore = score;
                best = { name, stats, score };
            }
        }
        
        return best;
    }

    generateComparisonSummary(results) {
        const strategies = Object.entries(results);
        const summary = {
            fastest: null,
            mostReliable: null,
            slowest: null,
            recommendations: []
        };
        
        let fastestDuration = Infinity;
        let fastestName = null;
        
        let highestSuccessRate = -1;
        let mostReliableName = null;
        
        let slowestDuration = -1;
        let slowestName = null;
        
        strategies.forEach(([name, stats]) => {
            if (stats.averageDuration < fastestDuration) {
                fastestDuration = stats.averageDuration;
                fastestName = name;
            }
            
            if (stats.successRate > highestSuccessRate) {
                highestSuccessRate = stats.successRate;
                mostReliableName = name;
            }
            
            if (stats.averageDuration > slowestDuration) {
                slowestDuration = stats.averageDuration;
                slowestName = name;
            }
        });
        
        summary.fastest = { name: fastestName, duration: fastestDuration };
        summary.mostReliable = { name: mostReliableName, successRate: highestSuccessRate };
        summary.slowest = { name: slowestName, duration: slowestDuration };
        
        if (fastestName === mostReliableName) {
            summary.recommendations.push(`${fastestName} is both fastest and most reliable - excellent choice!`);
        } else {
            summary.recommendations.push(`${fastestName} is fastest for performance-critical operations`);
            summary.recommendations.push(`${mostReliableName} is most reliable for mission-critical data`);
        }
        
        const performanceDiff = ((slowestDuration - fastestDuration) / fastestDuration * 100).toFixed(1);
        summary.recommendations.push(`Performance difference: ${performanceDiff}% between fastest and slowest`);
        
        return summary;
    }

    generateLoadTestData(count = 100) {
        const testData = [];
        
        for (let i = 0; i < count; i++) {
            testData.push({
                id: i + 1,
                operation: Math.random() > 0.7 ? 'write' : 'read', // 30% writes, 70% reads
                userId: Math.floor(Math.random() * 10) + 1,
                data: {
                    timestamp: Date.now(),
                    payload: `test-data-${i}`,
                    size: Math.floor(Math.random() * 1000) + 100
                }
            });
        }
        
        return testData;
    }

    async simulateConcurrentLoad(asyncFn, concurrentRequests = 10, requestsPerConcurrent = 5) {
        console.log(`\n🚦 Simulating concurrent load: ${concurrentRequests} concurrent users, ${requestsPerConcurrent} requests each`);
        
        const startTime = process.hrtime.bigint();
        
        const concurrentPromises = Array.from({ length: concurrentRequests }, async (_, userIndex) => {
            const userResults = [];
            
            for (let requestIndex = 0; requestIndex < requestsPerConcurrent; requestIndex++) {
                const requestStart = process.hrtime.bigint();
                
                try {
                    const result = await asyncFn(userIndex, requestIndex);
                    const requestEnd = process.hrtime.bigint();
                    const duration = Number(requestEnd - requestStart) / 1000000;
                    
                    userResults.push({
                        userIndex,
                        requestIndex,
                        duration,
                        success: true,
                        result: result ? result.source || 'success' : 'success'
                    });
                } catch (error) {
                    const requestEnd = process.hrtime.bigint();
                    const duration = Number(requestEnd - requestStart) / 1000000;
                    
                    userResults.push({
                        userIndex,
                        requestIndex,
                        duration,
                        success: false,
                        error: error.message
                    });
                }
            }
            
            return userResults;
        });
        
        const allResults = await Promise.all(concurrentPromises);
        const endTime = process.hrtime.bigint();
        const totalDuration = Number(endTime - startTime) / 1000000;
        
        const flatResults = allResults.flat();
        const successfulResults = flatResults.filter(r => r.success);
        const failedResults = flatResults.filter(r => !r.success);
        
        const durations = successfulResults.map(r => r.duration);
        const avgDuration = durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length : 0;
        const maxDuration = durations.length > 0 ? Math.max(...durations) : 0;
        const minDuration = durations.length > 0 ? Math.min(...durations) : 0;
        
        const totalRequests = flatResults.length;
        const requestsPerSecond = (totalRequests / totalDuration) * 1000;
        
        return {
            concurrentUsers: concurrentRequests,
            requestsPerUser: requestsPerConcurrent,
            totalRequests,
            totalDuration: Number(totalDuration.toFixed(3)),
            successfulRequests: successfulResults.length,
            failedRequests: failedResults.length,
            successRate: (successfulResults.length / totalRequests) * 100,
            averageResponseTime: Number(avgDuration.toFixed(3)),
            minResponseTime: Number(minDuration.toFixed(3)),
            maxResponseTime: Number(maxDuration.toFixed(3)),
            requestsPerSecond: Number(requestsPerSecond.toFixed(2)),
            cacheHitAnalysis: this.analyzeCacheHits(successfulResults),
            errors: failedResults.map(r => ({ user: r.userIndex, request: r.requestIndex, error: r.error }))
        };
    }

    analyzeCacheHits(results) {
        const sources = {};
        
        results.forEach(result => {
            const source = result.result || 'unknown';
            sources[source] = (sources[source] || 0) + 1;
        });
        
        const total = results.length;
        const analysis = {};
        
        Object.entries(sources).forEach(([source, count]) => {
            analysis[source] = {
                count,
                percentage: Number(((count / total) * 100).toFixed(1))
            };
        });
        
        return analysis;
    }

    clearResults() {
        this.results = [];
    }

    getResults() {
        return this.results;
    }

    exportResults() {
        return {
            exportedAt: new Date().toISOString(),
            totalTests: this.results.length,
            results: this.results
        };
    }
}

class MemoryTracker {
    constructor() {
        this.snapshots = [];
    }

    snapshot(label = '') {
        const usage = process.memoryUsage();
        const snapshot = {
            timestamp: new Date().toISOString(),
            label,
            rss: usage.rss,
            heapTotal: usage.heapTotal,
            heapUsed: usage.heapUsed,
            external: usage.external,
            arrayBuffers: usage.arrayBuffers
        };
        
        this.snapshots.push(snapshot);
        return snapshot;
    }

    getDifference(startSnapshot, endSnapshot) {
        return {
            rss: endSnapshot.rss - startSnapshot.rss,
            heapTotal: endSnapshot.heapTotal - startSnapshot.heapTotal,
            heapUsed: endSnapshot.heapUsed - startSnapshot.heapUsed,
            external: endSnapshot.external - startSnapshot.external,
            arrayBuffers: endSnapshot.arrayBuffers - startSnapshot.arrayBuffers,
            duration: new Date(endSnapshot.timestamp) - new Date(startSnapshot.timestamp)
        };
    }

    formatBytes(bytes) {
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        if (bytes === 0) return '0 Bytes';
        
        const i = Math.floor(Math.log(Math.abs(bytes)) / Math.log(1024));
        const formatted = (bytes / Math.pow(1024, i)).toFixed(2);
        const sign = bytes < 0 ? '-' : '';
        
        return `${sign}${formatted} ${sizes[i]}`;
    }

    getMemoryReport() {
        if (this.snapshots.length === 0) {
            return { message: 'No memory snapshots available' };
        }
        
        const latest = this.snapshots[this.snapshots.length - 1];
        const report = {
            currentUsage: {
                rss: this.formatBytes(latest.rss),
                heapTotal: this.formatBytes(latest.heapTotal),
                heapUsed: this.formatBytes(latest.heapUsed),
                external: this.formatBytes(latest.external),
                arrayBuffers: this.formatBytes(latest.arrayBuffers)
            },
            timestamp: latest.timestamp,
            totalSnapshots: this.snapshots.length
        };
        
        if (this.snapshots.length > 1) {
            const first = this.snapshots[0];
            const diff = this.getDifference(first, latest);
            
            report.changeFromStart = {
                rss: this.formatBytes(diff.rss),
                heapTotal: this.formatBytes(diff.heapTotal),
                heapUsed: this.formatBytes(diff.heapUsed),
                external: this.formatBytes(diff.external),
                arrayBuffers: this.formatBytes(diff.arrayBuffers),
                duration: `${diff.duration}ms`
            };
        }
        
        return report;
    }

    clear() {
        this.snapshots = [];
    }
}

module.exports = {
    PerformanceTester,
    MemoryTracker
};