FROM docker:28-cli AS docker-cli
FROM node:22-bookworm-slim AS application

WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev

WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev
COPY backend/executors ./executors
COPY backend/utils ./utils

WORKDIR /app/server
COPY server/server.js server/seed.js server/worker.js ./
COPY server/middleware ./middleware
COPY server/models ./models
COPY server/routes ./routes
COPY server/services ./services

FROM application AS worker
COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker
CMD ["node", "worker.js"]

FROM application AS api
USER node
EXPOSE 5000
CMD ["node", "server.js"]
