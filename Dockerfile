FROM node:26-bookworm-slim AS build

ENV NEXT_TELEMETRY_DISABLED=1
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1

RUN apt-get update && apt-get install -y --no-install-recommends \
    git python3 make g++ ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ARG LH_VERSION=v0.8.0

WORKDIR /app

RUN git clone \
    --depth 1 \
    --branch "${LH_VERSION}" \
    https://github.com/amosblomqvist/learnharness.git .

RUN npm ci
RUN npm run plugins:setup

RUN printf '\nDefault language for all learner-facing content is Russian. Teach, ask questions, explain and provide feedback in Russian unless the learner explicitly requests another language.\n' \
    >> src/agent/prompts/shared/10-voice.md

RUN npm run build

FROM node:26-bookworm-slim

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV LH_DATA_DIR=/data/learning
ENV LH_AUTH_FILE=/data/auth.json
ENV PORT=3000

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    chromium \
    fonts-dejavu-core \
    fonts-liberation \
    && rm -rf /var/lib/apt/lists/*

ENV CHROME_PATH=/usr/bin/chromium

COPY --from=build --chown=node:node /app /app

RUN mkdir -p /data/learning \
    && chown -R node:node /data

USER node

VOLUME ["/data"]

EXPOSE 3000

CMD ["npm", "start", "--", "-H", "0.0.0.0"]
