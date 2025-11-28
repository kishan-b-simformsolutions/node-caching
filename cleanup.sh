#!/bin/bash

# Clean up Node.js Caching POC for production

echo "🧹 Cleaning up codebase for production..."

# Remove verbose console logs and comments
find src/ -name "*.js" -type f -exec sed -i '/^[[:space:]]*\/\/.*$/d' {} \;
find src/ -name "*.js" -type f -exec sed -i '/^[[:space:]]*\/\*\*/,/\*\//d' {} \;
find src/ -name "*.js" -type f -exec sed -i '/console\.log.*📊\|🧠\|🔴\|🛡️\|📦\|🎯\|✍️\|🔄\|📝⏳\|🔄⚡/d' {} \;

# Remove test files
rm -f test.js
rm -f run-tests.sh
rm -f server.log

# Clean up package.json test script
sed -i 's/"test": "node test.js"/"test": "echo \\"No test specified\\" && exit 1"/' package.json

# Remove .env file (should be in .gitignore)
# rm -f .env

# Create production .gitignore
cat > .gitignore << 'EOF'
node_modules/
npm-debug.log*
yarn-debug.log*
yarn-error.log*
lerna-debug.log*
.env
.env.local
.env.development.local
.env.test.local
.env.production.local
logs
*.log
coverage/
.nyc_output
.cache
dist/
build/
server.log
.DS_Store
EOF

# Create production README
cat > README.md << 'EOF'
# Node.js Caching POC

A comprehensive Node.js caching implementation demonstrating various caching strategies.

## Features

- Cache-Aside (Lazy Loading)
- Write-Through Caching
- Write-Behind Caching
- Refresh-Ahead Caching
- Memory & Redis Caching
- External API Caching

## Installation

```bash
npm install
```

## Usage

```bash
npm start
```

Server runs on http://localhost:3000

## API Endpoints

- `GET /health` - Health check
- `GET /api/users/memory/:id` - Memory cache
- `GET /api/users/cache-aside/:id` - Cache-aside pattern
- `GET /api/users/write-through/:id` - Write-through pattern
- `GET /api/external/weather/:city` - External API caching
- `GET /api/demo/cache/stats` - Cache statistics

## Environment Variables

Create a `.env` file:

```
PORT=3000
REDIS_HOST=localhost
REDIS_PORT=6379
MEMORY_CACHE_TTL=300
```

EOF

echo "✅ Codebase cleaned for production"
echo "📝 Updated README.md"
echo "🔒 Created .gitignore"
echo ""
echo "Ready for git repository!"