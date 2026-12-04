# syntax=docker/dockerfile:1
# One Dockerfile, three images: `web` (Next.js), `worker` (background jobs + migrations)
# and `agent` (the app store's installer).

FROM node:24-bookworm-slim AS base
LABEL org.opencontainers.image.source="https://github.com/LiavNegev/nexus" \
      org.opencontainers.image.description="Nexus: self-hosted, LAN/VPN-only home & life management panel" \
      org.opencontainers.image.licenses="MIT"
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN npm install -g pnpm@12.18.0
WORKDIR /repo

# Install dependencies first so this layer is reused when only source changes.
FROM base AS deps
# The scraper library would download its own browser; the worker image installs Chromium from the OS instead.
ENV PUPPETEER_SKIP_DOWNLOAD=true
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY apps/agent/package.json apps/agent/
COPY packages/db/package.json packages/db/
COPY packages/core/package.json packages/core/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

FROM deps AS source
COPY . .

# Runtime dependencies only, for the worker and agent images: the two apps and the workspace
# packages they use, without devDependencies (linters, test runners, drizzle-kit). Anything
# not here is not in those images, so it can't run there and scanners don't flag it.
# One stage per image, so the agent does not carry the worker's bank scraper.
FROM base AS prod-manifests
ENV PUPPETEER_SKIP_DOWNLOAD=true
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/worker/package.json apps/worker/
COPY apps/agent/package.json apps/agent/
COPY packages/db/package.json packages/db/
COPY packages/core/package.json packages/core/

FROM prod-manifests AS worker-deps
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter "worker..."

FROM prod-manifests AS agent-deps
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter "agent..."

FROM source AS web-build
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter web build

FROM node:24-bookworm-slim AS web
LABEL org.opencontainers.image.source="https://github.com/LiavNegev/nexus"
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
COPY --from=web-build /repo/apps/web/.next/standalone ./
COPY --from=web-build /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=web-build /repo/apps/web/public ./apps/web/public
# Records the real TCP peer on every request (ADR-023): the base of trustworthy client addresses.
COPY --from=web-build /repo/apps/web/peer-guard.cjs ./apps/web/peer-guard.cjs
ENV NODE_OPTIONS="--require /app/apps/web/peer-guard.cjs"
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

# Headless browser for the bank and card scrapers, plus Hebrew-capable fonts.
# Its own stage, before the source is copied, so it is not reinstalled on every deploy.
FROM base AS worker-base
RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium fonts-liberation fonts-noto-core ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV CHROMIUM_PATH=/usr/bin/chromium

FROM worker-base AS worker
ENV NODE_ENV=production
COPY --from=worker-deps /repo ./
COPY . .
WORKDIR /repo/apps/worker
USER node
CMD ["node_modules/.bin/tsx", "src/index.ts"]

# The app store agent: node, the docker CLI and its Compose plugin (static binaries
# from Docker's own image), and the source. No browser, no extra OS packages.
FROM base AS agent
COPY --from=agent-deps /repo ./
COPY . .
COPY --from=docker:26.1-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker:26.1-cli /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose
ENV NODE_ENV=production
WORKDIR /repo/apps/agent
CMD ["node_modules/.bin/tsx", "src/index.ts"]
