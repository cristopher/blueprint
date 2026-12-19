# Destraba — Equipo Blueprint (Hack 2026 CChC)

Implementación inicial separada en **`back/`** y **`front/`**, levantable con Docker Compose (PostgreSQL 16, Redis 7, API NestJS, Worker de WhatsApp aislado y Frontend React).

---

## Estructura del repositorio

```text
.
├── docker-compose.yml          # Orquesta postgres, redis, api, worker-wa y web
├── .env.example                # Plantilla de variables de entorno
├── back/                       # Backend (NestJS + Prisma + Worker WhatsApp + Shared)
│   ├── package.json            # Workspaces del backend
│   ├── tsconfig.base.json
│   ├── api/                    # API REST NestJS + Auth JWT + Multi-Tenant + RBAC + Vercel AI SDK
│   │   ├── Dockerfile
│   │   └── docker-entrypoint.sh
│   ├── worker-wa/              # Proceso aislado whatsapp-web.js + BullMQ + QR en Redis
│   │   └── Dockerfile
│   └── packages/
│       ├── database/           # Schema Prisma, cliente y semilla idempotente (seed.ts)
│       └── shared/             # Tipos compartidos, roles, esquemas Zod y constantes de colas
└── front/                      # Frontend independiente (Vite + React + TypeScript + Tailwind)
    ├── Dockerfile
    ├── nginx.conf              # Proxy /api -> api:3000
    └── src/
```

---

## Qué está implementado hoy en código

### Backend (`back/`)
* **Multi-Tenant y aislamiento por empresa:** todas las tablas de negocio llevan `tenantId` y las consultas filtran estrictamente por el `tenantId` del JWT autenticado.
* **Autenticación y sesiones (`back/api/src/auth/`):**
  * `POST /api/v1/auth/login` — inicio de sesión con `bcryptjs` + JWT Access Token + Refresh Token rotado en PostgreSQL.
  * `POST /api/v1/auth/register-tenant` — registro de nueva constructora con usuario administrador y obra inicial.
  * `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`.
* **Usuarios y Roles (`back/api/src/users/`):**
  * Roles de constructora (`TENANT_ADMIN`, `OPERATIONS_MANAGER`, `MEMBER`) y roles por obra (`SITE_ADMIN`, `SITE_CHIEF`, `FIELD_CHIEF`, `MACHINERY_CHIEF`, `BIM_COORDINATOR`, `HSE_OFFICER`, `WAREHOUSE_KEEPER`, `PROCUREMENT`, `OPERATOR`, `AUDITOR_ITO`).
  * `GET /api/v1/users`, `POST /api/v1/users`, `PATCH /api/v1/users/:id/roles` protegidos por `JwtAuthGuard` y `RolesGuard`.
* **Obras, Edificios y Horario Laboral (`back/api/src/projects/`):**
  * `GET /api/v1/projects`, `POST /api/v1/projects` (con 7 cuentas presupuestarias y horario laboral por defecto `Lun–Vie 08:00–18:00`, `America/Santiago`).
  * `POST /api/v1/projects/:id/buildings` (`1 Obra → N Edificios` compartiendo presupuesto, bodega y órdenes de compra).
  * `PATCH /api/v1/projects/:id/working-hours`.
* **Conexión IA con Vercel AI SDK + OpenAI (`back/api/src/ai/`):**
  * Usa `ai` + `@ai-sdk/openai` (`OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_BASE_URL` opcional).
  * `GET /api/v1/ai/status` — estado de configuración de OpenAI.
  * `POST /api/v1/ai/ask` — consulta en lenguaje natural sobre obras, edificios, bodega, órdenes de compra y mensajes recientes del tenant autenticado (`generateText`).
  * `POST /api/v1/ai/classify` — clasificación estructurada de avisos de obra en 4M + detección de riesgo crítico HSE (`generateObject` + Zod).
* **Conexión con WhatsApp (`back/worker-wa/` + `back/api/src/whatsapp/`):**
  * `worker-wa` corre `whatsapp-web.js` en proceso separado (sin acceso a Prisma) con sesión persistida en volumen Docker, publica estado y código QR en Redis, procesa envíos de la cola BullMQ `wa-out` y reenvía mensajes entrantes a `wa-in`.
  * `GET /api/v1/whatsapp/status`, `POST /api/v1/whatsapp/send`, `GET /api/v1/whatsapp/messages`.
* **Base de datos y semilla (`back/packages/database/`):**
  * PostgreSQL 16 + Prisma (`Tenant`, `User`, `RefreshToken`, `Project`, `ProjectBuilding`, `UserProjectRole`, `BudgetAccount`, `ResourceItem`, `InventoryStock`, `PurchaseOrder`, `SiteEvent`, `AuditLog`).
  * Semilla idempotente (`AUTO_SEED_DEMO=true`) con 2 constructoras aisladas para pruebas.

### Frontend (`front/`)
* **Login y creación de constructora:** acceso con correo/contraseña, registro de nueva constructora y accesos rápidos a cuentas de prueba.
* **Obras y Edificios:** visualización de obras del tenant, edificios compartidos, bodega, órdenes de compra, alta de obras/edificios y edición de horario laboral.
* **Equipo y permisos:** listado de usuarios de la constructora, alta de usuarios y cambio de roles según permisos.
* **WhatsApp de obra:** estado en vivo, render del código QR escaneable, envío de mensajes de prueba y bandeja de mensajes recibidos.
* **Consultas rápidas:** consulta a las obras del tenant y probador de clasificación de avisos de terreno conectados al backend IA.

---

## Cómo levantar el proyecto con Docker

1. Crea tu archivo `.env` a partir de la plantilla y pega tu clave de OpenAI (`OPENAI_API_KEY`):
   ```bash
   cp .env.example .env
   ```
2. Levanta todos los servicios (PostgreSQL, Redis, API, Worker WhatsApp y Web):
   ```bash
   docker compose up --build
   ```
3. Accesos locales:
   * **Frontend:** http://localhost:5173
   * **API Healthcheck:** http://localhost:4000/api/v1/health
   * **PostgreSQL:** `localhost:5432` · **Redis:** `localhost:6379`

---

## Cuentas de prueba (semilla automática)

Contraseña para todas: `Destraba2026!`

| Correo | Constructora | Rol |
| --- | --- | --- |
| `admin@andes.cl` | Constructora Andes SpA | Administrador de Constructora |
| `jefe@andes.cl` | Constructora Andes SpA | Jefe de Obra (`Conjunto Cordillera`) |
| `bodega@andes.cl` | Constructora Andes SpA | Bodeguero (`Conjunto Cordillera`) |
| `prevencion@andes.cl` | Constructora Andes SpA | Prevencionista de Riesgos (`Conjunto Cordillera`) |
| `admin@litoral.cl` | Constructora Litoral Ltda. | Administrador de Constructora (`Obra Puerto`) |

---

## Variables de entorno principales (`.env.example`)

| Variable | Uso |
| --- | --- |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `DATABASE_URL` | Conexión a PostgreSQL 16 |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_URL` | Conexión a Redis 7 (BullMQ + estado/QR WhatsApp) |
| `API_PORT`, `WEB_PORT`, `CORS_ORIGIN` | Puertos expuestos (`4000` API, `5173` Web) |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Firma de tokens JWT y renovación |
| `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_BASE_URL` | Configuración de Vercel AI SDK + OpenAI |
| `WA_DEFAULT_TENANT_SLUG`, `WA_CLIENT_ID` | Vinculación de sesión y tenant por defecto para WhatsApp |
| `AUTO_SEED_DEMO` | Ejecuta la semilla inicial idempotente al arrancar el API (`true`/`false`) |
