# syntax=docker/dockerfile:1

# ---- Abhängigkeiten für den Betrieb (ohne Dev-Pakete) ----
FROM node:26-alpine AS deps
WORKDIR /src
COPY package.json package-lock.json* ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN if [ -f package-lock.json ]; then npm ci --omit=dev -w @managarr/server; else npm install --omit=dev --no-audit --no-fund -w @managarr/server; fi

# ---- Bauen (Server und Oberfläche) ----
FROM node:26-alpine AS build
WORKDIR /src
COPY package.json package-lock.json* ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN if [ -f package-lock.json ]; then npm ci; else npm install --no-audit --no-fund; fi
COPY tsconfig.base.json ./
COPY apps ./apps
RUN npm run build

# ---- Laufzeit ----
FROM node:26-alpine
ARG VERSION=dev
LABEL org.opencontainers.image.title="Managarr" \
      org.opencontainers.image.description="Zentrale Verwaltung für Radarr, Sonarr, Seerr und Jellyfin" \
      org.opencontainers.image.source="https://github.com/dominikramachers/enhanced-managarr" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="${VERSION}"
ENV NODE_ENV=production \
    APP_VERSION=${VERSION} \
    DATA_DIR=/data \
    MEDIA_DIR=/media \
    HOST=127.0.0.1 \
    PORT=8420
WORKDIR /app
COPY --from=deps /src/node_modules ./node_modules
COPY --from=build /src/apps/server/dist ./apps/server/dist
COPY --from=build /src/apps/web/dist ./apps/web/dist
COPY package.json ./
COPY apps/server/package.json ./apps/server/
RUN mkdir -p /data && chown 1000:1000 /data
USER 1000:1000
EXPOSE 8420
CMD ["node", "--disable-warning=ExperimentalWarning", "apps/server/dist/index.js"]
