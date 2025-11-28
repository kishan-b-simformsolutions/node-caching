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

# node-caching
