#!/bin/bash

# Node.js Caching POC - Setup Script
# This script helps set up the complete development environment

echo "🚀 Node.js Caching POC - Automated Setup"
echo "========================================"
echo ""

# Color codes for better output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Function to print colored output
print_status() {
    echo -e "${GREEN}✓${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}⚠${NC} $1"
}

print_error() {
    echo -e "${RED}✗${NC} $1"
}

print_info() {
    echo -e "${BLUE}ℹ${NC} $1"
}

# Check if Node.js is installed
check_node() {
    if command -v node &> /dev/null; then
        NODE_VERSION=$(node --version)
        print_status "Node.js is installed: $NODE_VERSION"
        
        # Check if version is 14 or higher
        if [[ ${NODE_VERSION:1:2} -ge 14 ]]; then
            print_status "Node.js version is compatible"
        else
            print_warning "Node.js version might be too old. Recommended: v14+"
        fi
    else
        print_error "Node.js is not installed"
        echo "Please install Node.js from https://nodejs.org/"
        exit 1
    fi
}

# Check if npm is installed
check_npm() {
    if command -v npm &> /dev/null; then
        NPM_VERSION=$(npm --version)
        print_status "npm is installed: $NPM_VERSION"
    else
        print_error "npm is not installed"
        echo "Please install npm (usually comes with Node.js)"
        exit 1
    fi
}

# Check if Redis is installed and running
check_redis() {
    print_info "Checking Redis installation and status..."
    
    if command -v redis-server &> /dev/null; then
        print_status "Redis server is installed"
        
        # Try to connect to Redis
        if redis-cli ping &> /dev/null; then
            print_status "Redis server is running and accessible"
        else
            print_warning "Redis server is installed but not running"
            echo ""
            echo "To start Redis server:"
            echo "  • On Ubuntu/Debian: sudo systemctl start redis-server"
            echo "  • On macOS (Homebrew): brew services start redis"
            echo "  • Manual start: redis-server"
            echo ""
            
            read -p "Would you like to try starting Redis now? (y/n): " -n 1 -r
            echo
            if [[ $REPLY =~ ^[Yy]$ ]]; then
                if command -v systemctl &> /dev/null; then
                    sudo systemctl start redis-server
                elif command -v brew &> /dev/null; then
                    brew services start redis
                else
                    redis-server --daemonize yes
                fi
                
                sleep 2
                if redis-cli ping &> /dev/null; then
                    print_status "Redis server started successfully"
                else
                    print_warning "Could not start Redis server automatically"
                fi
            fi
        fi
    else
        print_warning "Redis server is not installed"
        echo ""
        echo "Redis installation instructions:"
        echo "  • Ubuntu/Debian: sudo apt-get install redis-server"
        echo "  • CentOS/RHEL: sudo yum install redis"
        echo "  • macOS (Homebrew): brew install redis"
        echo "  • Docker: docker run -d -p 6379:6379 redis:alpine"
        echo ""
        echo "The application will work without Redis (memory cache only)"
    fi
}

# Install dependencies
install_dependencies() {
    print_info "Installing Node.js dependencies..."
    
    if npm install; then
        print_status "Dependencies installed successfully"
    else
        print_error "Failed to install dependencies"
        exit 1
    fi
}

# Create .env file if it doesn't exist
create_env_file() {
    if [ ! -f .env ]; then
        print_info "Creating .env configuration file..."
        
        cat > .env << EOL
# Node.js Caching POC Configuration
NODE_ENV=development
PORT=3000

# Redis Configuration
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=
REDIS_DB=0

# Cache Configuration
MEMORY_CACHE_TTL=300
REDIS_CACHE_TTL=600
MEMORY_CACHE_MAX_KEYS=1000

# Application Settings
LOG_LEVEL=info
EOL
        print_status ".env file created with default configuration"
    else
        print_status ".env file already exists"
    fi
}

# Test the application
test_application() {
    print_info "Testing application components..."
    
    # Start the server in background for testing
    echo ""
    print_info "Starting server for testing..."
    npm start &
    SERVER_PID=$!
    
    # Wait for server to start
    sleep 5
    
    # Run tests
    if npm test; then
        print_status "All tests passed!"
    else
        print_warning "Some tests failed - check the output above"
    fi
    
    # Stop the server
    kill $SERVER_PID 2>/dev/null
    wait $SERVER_PID 2>/dev/null
    print_info "Test server stopped"
}

# Display final instructions
show_final_instructions() {
    echo ""
    echo "=========================================="
    echo "🎉 Setup Complete!"
    echo "=========================================="
    echo ""
    echo "Next steps:"
    echo ""
    echo "1. Start the development server:"
    echo "   npm start"
    echo ""
    echo "2. Or start with auto-reload:"
    echo "   npm run dev"
    echo ""
    echo "3. Open your browser and visit:"
    echo "   http://localhost:3000"
    echo ""
    echo "4. Check health status:"
    echo "   http://localhost:3000/health"
    echo ""
    echo "5. Try the demo endpoints:"
    echo "   http://localhost:3000/api/demo/stats"
    echo "   http://localhost:3000/api/demo/performance"
    echo ""
    echo "📚 For detailed documentation, see README.md"
    echo ""
    print_info "Enjoy exploring caching strategies! 🚀"
}

# Main setup flow
main() {
    echo "Starting automated setup process..."
    echo ""
    
    # System checks
    print_info "Performing system checks..."
    check_node
    check_npm
    check_redis
    
    echo ""
    
    # Project setup
    print_info "Setting up project..."
    create_env_file
    install_dependencies
    
    echo ""
    
    # Optional testing
    read -p "Would you like to run tests now? (y/n): " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        test_application
    else
        print_info "Skipping tests. You can run them later with: npm test"
    fi
    
    # Final instructions
    show_final_instructions
}

# Run main function
main "$@"