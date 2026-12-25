# 🐳 Docker Deployment

worldkit can be run using Docker. Make sure you have Docker installed on your system.

1. Build the image and run the container:

```bash
docker build -t worldkit . && docker run -d -p 3000:3000 \
  -v "$(pwd)/src:/app/src" \
  -v "$(pwd)/world:/app/world" \
  -v "$(pwd)/.env:/app/.env" \
  -e DOMAIN=world.example.com \
  -e PORT=3000 \
  -e ASSETS_DIR=/world/assets \
  -e PUBLIC_WS_URL=https://world.example.com/ws \
  -e PUBLIC_API_URL=https://world.example.com/api \
  -e ASSETS_BASE_URL=https://world.example.com/assets \
  worldkit
```

This command:
- Builds the Docker image tagged as 'worldkit'
- Mounts local src/, world/ directories and .env file into the container
- Exposes port 3000
- Sets up required environment variables
- Runs the container in detached mode (-d)

Note: Adjust the URLs and domain according to your specific setup.