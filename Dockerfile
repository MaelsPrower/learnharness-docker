# The manifest pins the multi-platform index; release builds select linux/amd64.
FROM node:26.14.0-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS build
ENV NEXT_TELEMETRY_DISABLED=1 ELECTRON_SKIP_BINARY_DOWNLOAD=1
RUN apt-get update && apt-get install -y --no-install-recommends git python3 make g++ ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /distribution
COPY UPSTREAM_VERSION ./
COPY config/upstream.json config/upstream.json
COPY patches/ patches/
COPY scripts/prepare-source.mjs scripts/prepare-source.mjs
RUN node scripts/prepare-source.mjs /source
WORKDIR /source
RUN npm ci && npm run plugins:setup
RUN npm run build \
    && node scripts/smoke-provider-runtime.mjs \
    && node scripts/build-server.mjs

FROM node:26.14.0-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS runtime
ARG SOURCE_REVISION=unknown
ARG INSTALL_CHROMIUM=true
LABEL org.opencontainers.image.title="LearnHarness Server Edition" \
      org.opencontainers.image.source="https://github.com/MaelsPrower/learnharness-docker" \
      org.opencontainers.image.revision=$SOURCE_REVISION \
      org.opencontainers.image.version="0.8.0-rcs-dev" \
      org.opencontainers.image.licenses="AGPL-3.0-only" \
      org.learnharness.upstream.revision="0aecb368fd47d4ad679949664c581cff74f9cce2"
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 LH_DATA_DIR=/data/learning \
    LH_AUTH_FILE=/data/auth.json HOSTNAME=0.0.0.0 PORT=3000 CHROME_PATH=/usr/bin/chromium
# The standalone server uses node directly. Keep npm and its bundled tar out
# of the runtime filesystem, and pick up available Debian security updates.
RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && case "$INSTALL_CHROMIUM" in \
         true) browser_packages="chromium fonts-dejavu-core fonts-liberation" ;; \
         false) browser_packages="" ;; \
         *) echo "INSTALL_CHROMIUM must be true or false" >&2; exit 1 ;; \
       esac \
    && apt-get install -y --no-install-recommends ca-certificates $browser_packages \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /data/learning && chown -R node:node /data
WORKDIR /app
COPY --from=build --chown=node:node /source/.next/standalone/ ./
COPY --from=build /source/LICENSE /usr/share/doc/learnharness/LICENSE
USER node
VOLUME ["/data"]
EXPOSE 3000
# Liveness is independent of model/search availability. Deployment readiness is separate.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/settings',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
