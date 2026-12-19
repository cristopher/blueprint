FROM node:22-bookworm-slim AS builder

WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY packages/database/package.json packages/database/tsconfig.json ./packages/database/
COPY api/package.json api/tsconfig.json ./api/

RUN npm ci --workspace=@destraba/shared --workspace=@destraba/database --workspace=@destraba/api --include-workspace-root

COPY packages/shared/src ./packages/shared/src
COPY packages/database/prisma ./packages/database/prisma
COPY packages/database/src ./packages/database/src
COPY api/src ./api/src
COPY api/docker-entrypoint.sh ./api/docker-entrypoint.sh

RUN npm run build --workspace=@destraba/shared \
 && npm run build --workspace=@destraba/database \
 && npm run build --workspace=@destraba/api

FROM node:22-bookworm-slim AS runner

WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates curl && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/tsconfig.base.json ./tsconfig.base.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared ./packages/shared
COPY --from=builder /app/packages/database ./packages/database
COPY --from=builder /app/api/package.json ./api/package.json
COPY --from=builder /app/api/dist ./api/dist
COPY --from=builder /app/api/docker-entrypoint.sh ./api/docker-entrypoint.sh

RUN chmod +x ./api/docker-entrypoint.sh

EXPOSE 3000
ENTRYPOINT ["./api/docker-entrypoint.sh"]
