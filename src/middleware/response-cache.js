
class ResponseCacheMiddleware {
    constructor(options = {}) {
        this.defaultMaxAge = options.maxAge || 300; // 5 minutes
        this.enableETag = options.enableETag !== false;
        this.enableLastModified = options.enableLastModified !== false;
        
    }

    cache(options = {}) {
        const maxAge = options.maxAge || this.defaultMaxAge;
        const cacheControl = options.cacheControl || `public, max-age=${maxAge}`;
        const setETag = options.enableETag !== false && this.enableETag;
        const setLastModified = options.enableLastModified !== false && this.enableLastModified;
        
        return (req, res, next) => {
            if (req.method !== 'GET') {
                return next();
            }
            
            res.set('Cache-Control', cacheControl);
            
            const expiresDate = new Date(Date.now() + (maxAge * 1000));
            res.set('Expires', expiresDate.toUTCString());
            
            const originalJson = res.json;
            res.json = function(data) {
                if (setETag) {
                    const etag = generateETag(JSON.stringify(data));
                    res.set('ETag', etag);
                    
                    const clientETag = req.get('If-None-Match');
                    if (clientETag === etag) {
                        return res.status(304).end();
                    }
                }
                
                if (setLastModified) {
                    const lastModified = new Date().toUTCString();
                    res.set('Last-Modified', lastModified);
                    
                    const ifModifiedSince = req.get('If-Modified-Since');
                    if (ifModifiedSince) {
                        const clientDate = new Date(ifModifiedSince);
                        const resourceDate = new Date(lastModified);
                        
                        if (clientDate >= resourceDate) {
                            return res.status(304).end();
                        }
                    }
                }
                
                return originalJson.call(this, data);
            };
            
            next();
        };
    }

    noCache() {
        return (req, res, next) => {
            res.set({
                'Cache-Control': 'no-store, no-cache, must-revalidate, private',
                'Pragma': 'no-cache',
                'Expires': '0'
            });
            next();
        };
    }

    privateCache(maxAge = 300) {
        return (req, res, next) => {
            res.set({
                'Cache-Control': `private, max-age=${maxAge}`,
                'Vary': 'Authorization'
            });
            next();
        };
    }

    conditional(condition, cacheOptions = {}) {
        return (req, res, next) => {
            if (condition(req, res)) {
                return this.cache(cacheOptions)(req, res, next);
            } else {
                return this.noCache()(req, res, next);
            }
        };
    }
}

function generateETag(content) {
    let hash = 0;
    for (let i = 0; i < content.length; i++) {
        const char = content.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash; // Convert to 32-bit integer
    }
    return `"${Math.abs(hash).toString(36)}"`;
}

const responseCacheMiddleware = new ResponseCacheMiddleware();

const defaultResponseCache = (req, res, next) => {
    const path = req.path;
    
    if (path.startsWith('/api/cache') || path.startsWith('/api/demo')) {
        return responseCacheMiddleware.noCache()(req, res, next);
    }
    
    if (path.includes('/users') && req.method === 'GET') {
        return responseCacheMiddleware.cache({ maxAge: 300 })(req, res, next);
    }
    
    if (path.includes('/external')) {
        return responseCacheMiddleware.cache({ maxAge: 900 })(req, res, next);
    }
    
    if (req.method === 'GET') {
        return responseCacheMiddleware.cache({ maxAge: 60 })(req, res, next);
    }
    
    return responseCacheMiddleware.noCache()(req, res, next);
};

module.exports = {
    ResponseCacheMiddleware,
    responseCacheMiddleware,
    default: defaultResponseCache
};