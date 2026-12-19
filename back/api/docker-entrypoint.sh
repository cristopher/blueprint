#!/bin/sh
set -e

node -e "require('@destraba/database').demoEnabled()"
if ! npm run db:migrate; then
  echo "[api] Aplicando reset inicial de esquema para migraciones Prisma..."
  npx prisma migrate reset --force --skip-seed --schema=packages/database/prisma/schema.prisma
  npm run db:migrate
fi
if [ "$AUTO_SEED_DEMO" = "true" ]; then
  npm run seed --workspace=@destraba/database
fi
exec node api/dist/main.js
