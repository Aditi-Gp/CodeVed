FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends g++ python3 openjdk-17-jdk-headless \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY index.js ./
COPY executors ./executors
COPY routes ./routes
COPY utils ./utils

USER node
EXPOSE 8000
CMD ["node", "index.js"]
