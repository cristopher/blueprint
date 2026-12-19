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
  * `GET /api/v1/whatsapp/status`, `POST /api/v1/whatsapp/send`, `GET /api/v1/whatsapp/send/:jobId`, `GET /api/v1/whatsapp/messages`, `GET /api/v1/whatsapp/messages/:eventId/media`.
* **Base de datos y semilla (`back/packages/database/`):**
  * PostgreSQL 16 + Prisma (`Tenant`, `User`, `RefreshToken`, `Project`, `ProjectBuilding`, `UserProjectRole`, `BudgetAccount`, `ResourceItem`, `InventoryStock`, `PurchaseOrder`, `SiteEvent`, `AuditLog`).
  * Semilla idempotente (`AUTO_SEED_DEMO=true`) con 2 constructoras aisladas para pruebas.
* **Planificación y costos (D02)** en [`@destraba/shared`](back/packages/shared/src/index.ts). La consola web usa el motor directamente en el navegador. La API aún no publica escenarios.

### Frontend (`front/`)
* **Login y creación de constructora:** acceso con correo/contraseña, registro de nueva constructora y accesos rápidos a cuentas de prueba.
* **Obras y Edificios:** visualización de obras del tenant, edificios compartidos, bodega, órdenes de compra, alta de obras/edificios y edición de horario laboral.
* **Equipo y permisos:** listado de usuarios de la constructora, alta de usuarios y cambio de roles según permisos.
* **WhatsApp de obra:** estado en vivo, render del código QR escaneable, envío de mensajes de prueba y bandeja de mensajes recibidos.
* **Consultas rápidas:** consulta a las obras del tenant y probador de clasificación de avisos de terreno conectados al backend IA.
* **Planificación (D04)** con portafolio, carta Gantt, consulta local con citas y simulador de flete.

---

## Recorrido de planificación

1. Entra con `admin@andes.cl` y abre [Planificación](http://localhost:5173/portafolio). En esta demo, los permisos de Conjunto Cordillera (`CORD-01`) habilitan Torre Norte y los de Obra Poniente (`PON-02`) habilitan Torre Sur. Las obras sin plan muestran «Sin datos».
2. Abre [Torre Norte](http://localhost:5173/obras/norte). Selecciona una fila de la carta Gantt para comparar fechas y ver holguras. Cambia la partida afectada entre **B · Losa** y **C · Pintura**. La losa mueve el último día del 20 al 23 de diciembre. La pintura consume dos días de holgura y mantiene la fecha.
3. Abre [Simular flete](http://localhost:5173/obras/norte/decisiones/flete) con la losa seleccionada. Ajusta el flete y los días por recuperar. El ejemplo inicial cuesta $400.000, recupera dos días y reduce el sobrecosto proyectado de $3.600.000 a $1.600.000. «Ver reporte» abre la fuente y Esc vuelve al cálculo.
4. El administrador de obra puede aprobar o rechazar. Aprobar actualiza el vigente simulado y deja una tarea pendiente para Adquisiciones. Con `jefe@andes.cl` puedes confirmar una partida sin aprobar costos.

Los datos, las consultas y las decisiones de este recorrido son locales y simulados. Recargar, salir de la sesión o actualizar los datos de las obras reinicia la demo. No se envían mensajes ni se producen órdenes de compra. Las tareas compartidas y la persistencia se integrarán en D09–D11.

La compilación de `front/` necesita la carpeta `back/packages/shared/src` del mismo repositorio. Docker Compose la incluye mediante `additional_contexts`. Para una compilación web independiente usa `docker buildx build --build-context shared=./back/packages/shared/src ./front` desde la raíz.

## Probar el motor de planificación y costos

Con las dependencias de `back/` instaladas, ejecuta este ejemplo desde la raíz. Usa los [datos ficticios de Norte](back/packages/shared/src/fixtures/norte.ts) sin conectarse a PostgreSQL, Redis, WhatsApp ni IA.

```sh
cd back
npm run build --workspace=@destraba/shared
node --test test/d02-*.test.cjs
node <<'JS'
const { schedule, simulate } = require('@destraba/shared');
const { norteFixture } = require('@destraba/shared/dist/fixtures/norte');
const { input, steel, express } = norteFixture();
console.log(schedule(input.baseline).criticalWbs); // A, B, D
const result = simulate({ ...input, constraints: [steel], intervention: express });
if (result.status === 'FORECAST') {
  console.log(result.withoutAction.totalClp, result.totalClp, result.projectedBenefitClp);
  // 3600000 1600000 2000000
}
JS
```

- [`schedule(plan)`](back/packages/shared/src/planning/contracts.ts) usa días corridos, fechas locales `AAAA-MM-DD`, intervalos `[inicio, fin)` y relaciones fin a inicio sin desfase. La duración cero representa un hito. Para una tarea comenzada, los días restantes se cuentan desde el inicio de `statusDate`. Para una terminada se conserva su fin real exclusivo. Las fechas tardías y holguras son analíticas y no modifican los hechos.
- [`simulate(input)`](back/packages/shared/src/finance/contracts.ts) compara una línea base y un plan vigente de la misma obra. El llamador debe autorizar y seleccionar los datos de esa obra. Cada restricción confirmada aporta una fecha mínima absoluta. Para simular una recuperación se necesita la versión citada en la base o el vigente. Las restricciones verificadas dejan de afectar el cálculo. Una compuerta sin fecha o partida devuelve `BLOCKED` y montos nulos. Las demás restricciones incompletas aparecen en `unmodeledConstraintIds`.
- Los costos son cadenas de pesos enteros. `approvedCosts` incluye una entrada por decisión y `actualCostClp` sustituye el costo estimado cuando se conoce el total real. La intervención propuesta debe ser nueva. El beneficio es proyectado y puede ser negativo. `budgetBalanceClp` exige el compromiso abierto y devuelve `null` si falta un monto.
- El llamador entrega la tasa en pesos por UF con fecha y fuente. Si falta o corresponde a otra fecha, `ufStatus` devuelve `PENDING` y se conserva el cálculo en CLP. `clpToUf` redondea a dos decimales y `ufToClp` al peso, con mitades alejadas de cero.
- Las entradas mal formadas producen `ZodError`. Un ciclo, una referencia inexistente, versiones contradictorias o una recuperación imposible producen `RangeError`.

---

## Cómo levantar el proyecto con Docker

1. Crea tu archivo `.env` a partir de la plantilla. Solo las consultas de IA requieren `OPENAI_API_KEY`.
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
   * **PostgreSQL:** `localhost:5432` (ajustable con `POSTGRES_PORT`) · **Redis:** `localhost:6379`

---

## Vincular WhatsApp

Cada despliegue vincula **una cuenta de WhatsApp de trabajo a una constructora**. El worker recibe mensajes directos y de grupo con texto, imágenes, audios/notas de voz y documentos PDF (hasta 10 MB) de esa cuenta. Cuando `OPENAI_API_KEY` está configurada, la API guarda el archivo en el volumen `wa_media` y genera automáticamente una descripción de imagen, transcripción de audio o resumen de PDF, dejándolo visible en la bandeja y disponible para el asistente IA. Usa un teléfono dedicado. Evita vincular una cuenta personal o una cuenta real con los accesos de demostración habilitados.

1. Configura `WA_DEFAULT_TENANT_SLUG` con el identificador de una constructora activa. La semilla usa `andes`. El identificador configurado queda reservado y no puede solicitarse desde el registro público. El teléfono del remitente solo identifica a una persona dentro de esa constructora.
2. Si el teléfono corresponde a una obra, configura `WA_PROJECT_CODE` con su código exacto, por ejemplo `CORD-01`. Los integrantes ven solo los mensajes de sus obras asignadas. Si el código queda vacío, los mensajes nuevos quedan en la bandeja de administración y operaciones. Si el código es incorrecto, el trabajo falla y se reintenta sin reasignarlo a otra obra.
3. Inicia sesión como administrador de la constructora, abre **WhatsApp de obra** y escanea el QR desde **Dispositivos vinculados** en el teléfono. Solo administración puede ver el QR. La sesión se conserva en el volumen `wwebjs_auth`.
4. Con la cuenta conectada, administración y operaciones pueden enviar texto a números con código de país. La interfaz consulta el resultado de la cola. `SENT` indica que WhatsApp aceptó el envío. La entrega y la lectura del destinatario quedan fuera de este estado.

El estado de conexión vence a los 30 segundos si el worker deja de actualizarlo. Ante una desconexión, el worker intenta iniciar de nuevo el cliente. Para diagnosticar problemas usa `docker compose logs -f worker-wa api`.

**Al actualizar desde la versión inicial**, deja terminar los envíos antes de reconstruir la API y el worker juntos. Los perfiles, las colas y el estado de Redis ahora se separan por constructora y cliente. Hay que volver a vincular el teléfono una vez. Los trabajos de las colas antiguas no se reproducen automáticamente. Los mensajes ya guardados en PostgreSQL conservan su asignación original.

## Pruebas locales

Para las pruebas de integración con WhatsApp e IA simulados, consulta [la guía de QA](qa/README.md).

Con Node.js 22 actualizado y npm, ejecuta desde la raíz del repositorio

```bash
(cd back && PUPPETEER_SKIP_DOWNLOAD=true npm ci && npm test)
(cd front && npm ci && npm test && npm run build)
```

Estas pruebas usan un cliente simulado y se ejecutan sin teléfono, Redis ni PostgreSQL. Para iniciar el worker fuera de Docker con el navegador del sistema, define `PUPPETEER_EXECUTABLE_PATH` y exporta la misma configuración de Redis y WhatsApp en ambos procesos. `REDIS_URL` tiene prioridad sobre `REDIS_HOST` y `REDIS_PORT`.

---

## Cuentas de prueba (semilla automática)

Si aparece «Credenciales inválidas» en una instalación nueva, verifica que el archivo `.env` de la raíz incluya `AUTO_SEED_DEMO=true`. La pantalla muestra las cuentas de ejemplo incluso cuando se omite la semilla. Para cargar los datos de demostración en una base local vacía con el API en marcha, ejecuta `docker compose exec api npm run seed --workspace=@destraba/database`. No hace falta borrar los volúmenes.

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
| `JWT_ACCESS_SECRET` | Firma de tokens de acceso. Si falta, se genera una clave aleatoria al iniciar la API. |
| `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_BASE_URL` | Configuración de Vercel AI SDK + OpenAI |
| `WA_DEFAULT_TENANT_SLUG`, `WA_CLIENT_ID` | Constructora propietaria e identificador de la cuenta de WhatsApp |
| `WA_PROJECT_CODE` | Obra opcional para los mensajes entrantes de la cuenta |
| `AUTO_SEED_DEMO` | Ejecuta la semilla inicial idempotente al arrancar el API (`true`/`false`) |
