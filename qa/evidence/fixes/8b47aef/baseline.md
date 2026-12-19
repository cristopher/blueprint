# Destraba · Línea base de la revalidación

**19 de diciembre de 2026 · Santiago de Chile (UTC−3).** Esta corrida separa el servicio desplegado del código de la rama `codex/fix-plan-produccion`. La regresión usa bases nuevas y proveedores de prueba. El informe inicial y sus 40 capturas se conservan localmente en las rutas de [FIX_PLAN.md](../../../../FIX_PLAN.md).

## Versiones observadas

[Railway](https://railway.com/project/16163519-2ab2-4330-a5d6-9008428c476e) · entorno production `c17f01ec-94c2-4c94-9367-506339ca229c`.

| Servicio | ID | Despliegue observado | Evidencia |
|---|---|---|---|
| web | `5c4a99af-6ebc-4580-9b22-1af398801c2e` | `df8d7fc5-f0be-4fac-ac78-9aa7e117cfb0` en la inspección inicial | Los dos accesos sirvieron `index-hGyEtqBc.js` en la repetición. |
| api | `b9ecf723-eb20-448a-9058-ebe84c3b4f98` | `d64d9c4e-6175-4325-aa1f-dbfc99f2d145` activo tras la intervención | Railway muestra subida por CLI. Antes se observó `c9bcfc67-8c2f-44b5-85b4-22c56196b7d6`. |
| worker-wa | `33f07392-e146-4b18-a958-9200237c808c` | `2fd0c566-7774-4834-8b11-4303cb8bfed5` en la inspección inicial | En la repetición el canal está en modo real y espera vinculación. |

[Principal](https://dextraba.cl) y [respaldo](https://web-production-fa261c3e.up.railway.app) usan `/api/v1`, comparten el ID interno de CORD-01 y devuelven la misma configuración de voz. Railway muestra la API en `api-production-9d6ccfbf.up.railway.app`. No se inspeccionó la red interna del proxy.

La rama main de [blueprint](https://github.com/hack-cchc-2026/blueprint) apuntaba a `c8fa834`. No contiene el panel ni las rutas de Lookahead. La API activa se subió con `railway up` sin revisión Git visible. Un despliegue fallido anterior apunta a [otro repositorio](https://github.com/luisbarradev/destraba-hack-cchc/commit/232b0b25fa265507bb3fdcd01ca46cc631eb0ecd), inaccesible desde Git y el navegador autenticado. Ese commit no acredita el origen del despliegue activo. Se recuperó el código de Lookahead y ERP en la rama feat/agentic-contacts-and-automations, revisión 47c940d. Se integró en 86e567e. Las subidas anteriores por CLI no publicaban un SHA con el que comprobar identidad exacta.

## Cambio de versión durante la revisión

A las 18:23 UTC se publicaron versiones intermedias de web y API. La web pasó a `c98527a3-d501-45f1-8649-0c0d750573cf` y la API a `3a10f9ba-729d-4bff-8ce7-604d4d8277b7`. El worker mantuvo `2fd0c566-7774-4834-8b11-4303cb8bfed5` tras un intento fallido. El nuevo contenedor ya no tenía la bitácora temporal de la llamada de las 18:11. Sí tenía un plan de tres semanas cargado a las 18:25 con tres partidas, 13 restricciones aprobadas y 6 bloqueos.

La CLI se autenticó y se comprobó que las ocho migraciones de PostgreSQL, incluida 0008_weekly_erp_sku, tenían la misma suma SHA-256 que los archivos locales. En la consola de Railway no había respaldos. Se exportaron PostgreSQL y Lookahead por la conexión temporal autorizada. Se comprobaron las sumas del respaldo y la restauración en un contenedor PostgreSQL 18 sin acceso a la red. Se eliminó la copia de ensayo y se revocó la clave SSH. Los archivos privados quedaron fuera del repositorio.

**Resultado.** Se aplicaron 0009 a 0012. Se compararon el plan y las plantillas con sus originales antes de sustituir la API. Se registraron 12 migraciones, un plan, una biblioteca y una OC local. Los servicios activos y la prueba posterior figuran en [verificación](verificacion.md). El arranque de la candidata detiene la publicación si falla una migración. Se retiró la orden que reiniciaba la base ante un error.

## Datos y trazabilidad

- Los roles de terreno de Andes vieron únicamente CORD-01. Administración de Andes vio CORD-01 y PON-02. Administración de Litoral vio PTO-01.
- SEM-01 corresponde a 20 WC para el piso 4 según los archivos CSV y XLSX de `datasets/`. La consulta de producción encontró 5 disponibles y 15 faltantes. La OC-412 tiene 20 pedidos, 5 recibidos y saldo 15. No hay fecha prometida acreditada.
- B-S2 corresponde al piso 3, con demanda independiente de 6 y faltante de 1 si hay 5 disponibles. Es un caso de prueba de cálculo. En el primer control tras reponer el token la API respondió 200 con cero planes de tres semanas. No se cargó una demo que pudiera disparar gestiones. Las 14 restricciones iniciales pertenecen a la primera corrida. El ensayo local reproduce 14 con una restricción de seguridad manual adicional a las 13 de la plantilla.
- El ensayo anterior registró WC-419, plan semanal QA-1912 v2, dos simulaciones y una baranda liberada (1/15). En la repetición se observaron WC-401 y dos simulaciones. No se infiere eliminación ni persistencia de los demás registros. El contacto y la regla temporales se retiraron en la primera corrida. No se modificó el inventario de producción.
- La revisión automática rechazó en el primer ensayo las escrituras de recepción y despacho por el riesgo de cambiar existencias o contactar a un proveedor real. Se comprobaron en PostgreSQL y Docker desechables.

## Llamada única de producción

El usuario añadió `TWILIO_AUTH_TOKEN` y redesplegó la API. En ambos accesos, `GET /api/v1/voice/status` respondió 200, con Twilio y OpenAI configurados y transporte real.

| UTC | Registro |
|---|---|
| 18:11:10.467 | POST /api/v1/voice/call · HTTP 201 · destino ••••0816 |
| Durante la sesión | call.created, stream.start, ws.open, session.created, session.updated, response.done y confirmación de despedida |
| 18:11:34.628 | Cierre automático, stream.stop, call.hangup, ws.close · estado completed |

Duración entre creación y cierre de 24,161 segundos. Había identificadores de llamada y de transmisión. Solo quedó texto del asistente. No se comprobó audio en ambos sentidos ni una respuesta humana. No se repitió la llamada. Se excluyeron los identificadores del proveedor, el teléfono completo, los secretos y las transcripciones.
