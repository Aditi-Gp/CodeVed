FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends g++ python3 openjdk-17-jdk-headless \
    && rm -rf /var/lib/apt/lists/*
USER 10001:10001
