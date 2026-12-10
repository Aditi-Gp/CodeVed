FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends g++ python3 openjdk-17-jdk-headless \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev

WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev
COPY backend/executors ./executors
COPY backend/utils ./utils

WORKDIR /app/server
COPY server/server.js server/seed.js ./
COPY server/middleware ./middleware
COPY server/models ./models
COPY server/routes ./routes
COPY server/services ./services

USER node
EXPOSE 5000
CMD ["node", "server.js"]
