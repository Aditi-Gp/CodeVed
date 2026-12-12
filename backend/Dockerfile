FROM node:22-bookworm-slim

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
