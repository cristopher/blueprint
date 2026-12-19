#!/bin/sh
set -e

echo "[api] Sincronizando esquema Prisma en PostgreSQL..."
npx prisma db push --schema=packages/database/prisma/schema.prisma --skip-generate

if [ "$AUTO_SEED_DEMO" = "true" ]; then
  echo "[api] Ejecutando semilla inicial idempotente..."
  npm run seed --workspace=@destraba/database
fi

echo "[api] Iniciando Destraba API..."
exec node api/dist/main.js
