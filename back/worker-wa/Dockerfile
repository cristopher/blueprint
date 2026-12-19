FROM node:22-bookworm-slim

WORKDIR /app

# Chromium del sistema (compatible con AMD64 y ARM64 / Apple Silicon) para whatsapp-web.js
ENV PUPPETEER_SKIP_DOWNLOAD=true
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    ca-certificates \
    fonts-liberation \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libcups2 \
    libdbus-1-3 \
    libdrm2 \
    libgbm1 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libxcomposite1 \
    libxdamage1 \
    libxfixes3 \
    libxkbcommon0 \
    libxrandr2 \
    xdg-utils \
 && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY worker-wa/package.json worker-wa/tsconfig.json ./worker-wa/

RUN npm ci --workspace=@destraba/shared --workspace=@destraba/worker-wa --include-workspace-root

COPY packages/shared/src ./packages/shared/src
COPY worker-wa/src ./worker-wa/src

RUN npm run build --workspace=@destraba/shared \
 && npm run build --workspace=@destraba/worker-wa

RUN mkdir -p /app/.wwebjs_auth

CMD ["node", "worker-wa/dist/main.js"]
