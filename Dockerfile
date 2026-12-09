# Keep both profiles selectable through the existing build argument.
ARG INSTALL_CHROMIUM=true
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

# Retain the same user and volume ownership for upgrades of existing LAN stacks.
RUN install -d -o 1000 -g 1000 /runtime-directories/data/learning /runtime-directories/home/node

# Supplement the pinned distroless base with Node's libatomic dependency
# and the Debian glibc security update. Keep package inventory for scanners.
FROM node:26.14.0-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS runtime-packages
WORKDIR /runtime-packages
RUN apt-get update \
    && apt-get download libc6 libatomic1 \
    && dpkg --compare-versions "$(dpkg-deb -f libc6_*.deb Version)" ge '2.41-12+deb13u6' \
    && install -d /runtime-root/var/lib/dpkg/status.d \
    && for package in libc6 libatomic1; do \
         dpkg-deb -x "${package}"_*.deb /runtime-root; \
         dpkg-deb -e "${package}"_*.deb "$package"; \
         cp "$package/control" "/runtime-root/var/lib/dpkg/status.d/$package"; \
         cp "$package/md5sums" "/runtime-root/var/lib/dpkg/status.d/$package.md5sums"; \
       done

FROM gcr.io/distroless/cc-debian13:nonroot@sha256:46bae1955087b0be4992274c775bbc94896c664fad4a45c0ab0cbbb6d4cf47ea AS runtime-false
COPY --from=runtime-packages /runtime-root/ /
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=build /etc/passwd /etc/group /etc/
COPY --from=build --chown=1000:1000 /runtime-directories/ /
ENV HOME=/home/node
RUN ["/usr/local/bin/node", "--version"]

FROM node:26.14.0-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS runtime-true
ENV CHROME_PATH=/usr/bin/chromium
RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && apt-get install -y --no-install-recommends ca-certificates chromium fonts-dejavu-core fonts-liberation \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o 1000 -g 1000 /data /data/learning

FROM runtime-${INSTALL_CHROMIUM} AS runtime
ARG SOURCE_REVISION=unknown
LABEL org.opencontainers.image.title="RCS-Center" \
      org.opencontainers.image.source="https://github.com/MaelsPrower/learnharness-docker" \
      org.opencontainers.image.revision=$SOURCE_REVISION \
      org.opencontainers.image.version="0.8.0-rcs-dev" \
      org.opencontainers.image.licenses="AGPL-3.0-only" \
      org.learnharness.upstream.revision="0aecb368fd47d4ad679949664c581cff74f9cce2"
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 LH_DATA_DIR=/data/learning \
    LH_AUTH_FILE=/data/auth.json HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=1000:1000 /source/.next/standalone/ ./
COPY --from=build /source/LICENSE /usr/share/doc/learnharness/LICENSE
USER 1000:1000
VOLUME ["/data"]
EXPOSE 3000
# Liveness is independent of model/search availability. Deployment readiness is separate.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/settings',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT []
CMD ["node", "server.js"]
