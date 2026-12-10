FROM node:22-bookworm-slim AS build

WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY index.html compiler.html dashboard.html editor.html login&register.html problemdetails.html problemlist.html ./
COPY vite.config.js tailwind.config.js postcss.config.js ./
COPY src ./src
ARG VITE_API_SERVER_URL
ARG VITE_EXECUTION_BACKEND_URL
RUN npm run build

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
