# Plan de implementación del ERP simulado para construcción

> **Plan original archivado** · La gestión de escenarios y WC se trasladó a la [aplicación ERP independiente](../../../erp/README.md). Las rutas y comandos de este plan corresponden a la versión anterior. [Guía de uso](../../../README.md#probar-el-erp-de-construcción) · [Vista de Cordillera](../../../qa/evidence/erp-cordillera.png)

**Objetivo** · Probar la integración de Destraba con un ERP externo usando el abastecimiento de una obra. Consultar existencias y órdenes de compra (OC) y, opcionalmente, contrastarlas con un plan semanal.

**Arquitectura** · Un servicio HTTP independiente simula cuatro consultas de Defontana Chile. Un adaptador de NestJS convierte las respuestas a un contrato común. La consola de pruebas de Destraba consume ese contrato y reutiliza el cálculo semanal de faltantes.

**Tecnología** · Node.js 22, Docker Compose, NestJS, TypeScript, Zod, React, node:test y Playwright. Sin dependencias nuevas ni migraciones.

**Especificación** · El flujo de abastecimiento adopta la interfaz de proveedor propuesta en [P07](../../../PLAN.md#p07--uf-y-conciliación-erp-de-solo-lectura). Las rutas y los campos de referencia proceden de la [API REST de Defontana Chile](https://defontana.atlassian.net/wiki/spaces/CDAV2/pages/1168244737/API%2BREST%2BINTEGRACI%2BN%2B-%2BDOCUMENTACI%2BN%2BCHILE). La compatibilidad con un ERP real queda sin validar.

## Alcance y límites

- Activación explícita en demo o pruebas mediante `ERP_MOCK_URL`. Solo para la constructora de demo `andes`, obra activa `CORD-01`, una bodega y una OC de una línea. El servidor resuelve la asociación. Usar credenciales ficticias y omitir contraseñas y tokens de los registros.
- Cada consulta devuelve el estado completo. No sumar recepciones al stock informado. La cantidad recibida por el ERP es distinta de la solicitud de despacho gestionada en Destraba.
- Sin cambios en stock, reservas, pedidos, planes, restricciones, contactos ni presupuestos. Sin automatizaciones, mensajes, llamadas o conexiones externas. El flujo actual de carga semanal se mantiene intacto.
- Fuera de esta entrega quedan facturas, contabilidad, UF, sincronización programada, escrituras en un ERP real y administración de conexiones. La prueba no completa P07.

### Ampliación confirmada para el WC de un edificio

- [x] Crear el WC planificado `WC-401` (SKU `SAN-WC-01`) en Edificio Norte, piso 4. Validar el edificio y el piso con los datos vigentes de la obra.
- [x] Separar la creación del contrato de lectura. Solo el simulador mantiene los WC en memoria hasta reiniciarse. El registro no afecta el stock ni la cantidad del plan.
- [x] Comprobar el alta mediante `PUT /api/v1/projects/:id/erp/buildings/:buildingId/wcs/:code` y la consulta mediante `GET /api/v1/projects/:id/erp/wcs`. Repetir edificio, código y piso devuelve el mismo WC. Reutilizar el código para otro piso del mismo edificio responde 409.

## Caso de aceptación

Usar [el plan de Cordillera](../../../datasets/planificacion-semanal-cordillera.csv) o su equivalente XLSX. La partida SEM-01 requiere 20 WC. La OC-412 se emitió por 20. El taladro (1 unidad) y el acero (12.000 kg para una demanda de 12 t) cubren las otras dos partidas.

| Escenario del simulador | WC en bodega | Recibidos en OC | Saldo OC | Faltante semanal |
| --- | ---: | ---: | ---: | ---: |
| Recepción parcial | 5 | 5 | 15 | 15 |
| Recepción completa | 20 | 20 | 0 | 0 |
| ERP caído durante la consulta | Sin datos | Sin datos | Sin datos | No calculado |

La segunda consulta debe cambiar el resultado aunque la base local conserve 5 WC. Al volver al primer escenario se debe obtener el mismo resultado inicial.

## Puntos de revisión

1. Un token inválido o una caída durante el detalle de la OC deben invalidar toda la consulta.
2. Un SKU duplicado, una unidad incompatible o una cantidad recibida superior a la pedida deben producir un error visible.
3. Otra empresa, una obra ajena o una bodega distinta jamás aportan datos al cálculo.
4. Una OC pendiente no cubre stock físico. Un material desconocido se identifica como sin datos.
5. Repetir la prueba o cambiar de escenario durante una consulta no debe mostrar resultados obsoletos ni generar acciones.

## 1. Simulador HTTP independiente

**Archivos** · Crear `qa/erp-mock.cjs` y `back/test/erp-mock.test.cjs`. Modificar `qa/compose.yaml` y crear `docker-compose.erp-mock.yml` como complemento opcional de demo.

**Interfaz** · Exportar `createErpMock(): http.Server`. Usar el puerto interno 3910 en Compose y un puerto efímero en pruebas. Dejar el servicio sin puerto público y sin acceso a PostgreSQL. Elegir el escenario por petición con `X-Mock-Scenario: partial | complete | outage`, una extensión exclusiva del simulador.

| Consulta GET | Respuesta mínima |
| --- | --- |
| `/api/auth` | Validar Client, Company, User y Password ficticios. Entregar token Bearer de prueba. |
| `/api/sale/GetProducts` | Tres artículos con código, nombre, unidad y stock por bodega. |
| `/api/PurchaseOrder/List` | Resumen de la orden 412, proveedor, serie, estado y total de registros. |
| `/api/PurchaseOrder/Get?Number=412` | Centro de negocio, proveedor y línea con SKU, cantidad pedida y recibida. |

- [x] Escribir pruebas HTTP que exijan 401 sin token, 5 y 20 WC en escenarios alternados, 503 en el detalle durante la caída y rechazo de escrituras.
- [x] Ejecutar `cd back && node --test test/erp-mock.test.cjs` y comprobar que falla por falta del simulador.
- [x] Implementar las cuatro rutas y los datos fijos en memoria, sin estado global de escenario. Usar empresa `ANDES`, centro `CORD-01`, bodega `BOD-CORD` y los SKU `SAN-WC-01`, `HER-TAL-01` y `MAT-FIERRO-A630`. Declarar el servicio y `ERP_MOCK_URL=http://erp-mock:3910` solo en QA y en el complemento de demo.
- [x] Repetir la prueba y validar ambos archivos de Compose con `docker compose -f qa/compose.yaml config --quiet` y `docker compose -f docker-compose.yml -f docker-compose.erp-mock.yml config --quiet` desde la raíz.

## 2. Contrato general y adaptador de Defontana

**Archivos** · Crear `back/api/src/integrations/erp/provider.ts`, `back/api/src/integrations/erp/defontana-mock.ts` y `back/test/erp-provider.test.cjs`.

**Interfaz** · `ErpProvider.pull(projectRef: ErpProjectRef, cursor?: string): Promise<ErpBatch>`. La referencia contiene empresa, centro de negocio y bodega. El lote contiene `items` (SKU, nombre, unidad, disponible), `orders` (número, proveedor, SKU, pedido, recibido, saldo) y `nextCursor: null`. El adaptador se configura por petición con el escenario de prueba. Los demás consumidores desconocen las rutas y campos de Defontana.

- [x] Probar contra el servidor del paso 1 que `remainingQty` vale 15 y luego 0. Inyectar respuestas con SKU repetido, centro o bodega incorrectos, cantidad recibida 21 de 20, página incompleta y token rechazado. En cada error exigir rechazo del lote completo.
- [x] Ejecutar `cd back && npm run build && node --test test/erp-provider.test.cjs` y verificar que falla por falta del adaptador.
- [x] Implementar las consultas con `fetch`, tiempo de espera acotado y validación Zod. Usar el stock de la bodega seleccionada y calcular el saldo como pedido menos recibido. Rechazar respuestas incompletas y errores del proveedor incluso con HTTP 200. Para este conjunto basta una página completa.
- [x] Repetir la prueba hasta que todos los casos pasen. Comprobar que el error devuelto no contiene credenciales ni URLs de autenticación.

## 3. Vista previa de obra en la API

**Archivos** · Crear `back/api/src/integrations/erp/erp.module.ts`, `erp.controller.ts` y `erp.service.ts` en esa carpeta. Modificar `back/api/src/app.module.ts`, `back/api/src/projects/projects.service.ts` y `back/api/src/planning/weekly-import.ts`. Crear `qa/erp.mjs` y ampliar `back/test/weekly-import.test.cjs`.

**Interfaz** · `POST /api/v1/projects/:id/erp/preview` acepta `scenario` y `file` opcional (CSV o XLSX, máximo 5 MiB) como formulario. Devolver 200 con `{ simulated: true, projectId, items, orders, shortages, unmatched }`. Sin archivo, `shortages` y `unmatched` son nulos. Exponer `erpPreviewEnabled` en el listado de obras solo cuando corresponda.

- [x] Probar vía HTTP los tres escenarios, reintento, sesión ausente, rol sin permiso, otra constructora y otra obra. Comparar antes y después los registros de stock, órdenes, versiones, restricciones y envíos. Probar en el cálculo semanal los casos de unidad incompatible, material desconocido y conversión de toneladas a kilos.
- [x] Levantar la red de QA con `docker compose -f qa/compose.yaml up --build -d --wait web erp-mock model worker`. Ejecutar la nueva suite HTTP con el comando del final de esta tarea. Comprobar que la ruta aún no existe.
- [x] Registrar el módulo. Antes de consultar el ERP, verificar sesión, rol `TENANT_ADMIN` u `OPERATIONS_MANAGER`, modo demo/test, configuración y obra activa del tenant. Reutilizar la misma condición para habilitar la interfaz. Rechazar toda URL o credencial aportada por el navegador.
- [x] Consumir el contrato del paso 2. Reutilizar `parseWeeklyPlan` y `weeklyShortages` sin llamar a `uploadWeeklyPlan`. Tipar las órdenes del cálculo de forma genérica y distinguir recursos sin coincidencia sin modificar el comportamiento de la carga normal. Incluir solo órdenes con saldo pendiente en los faltantes.
- [x] Comprobar 400 ante archivo o escenario inválidos, 401/403 ante falta de autenticación o permisos, 404 para obra no habilitada, 502 ante lote inválido y 503 ante caída o espera agotada. Nunca recurrir al stock local al fallar.
- [x] Ejecutar `cd back && npm test && npm run typecheck`. Desde la raíz, repetir el arranque con reconstrucción y ejecutar `docker compose -f qa/compose.yaml exec -T api node --input-type=module < qa/erp.mjs`. Verificar la tabla de aceptación y detener el entorno desechable de regresión. La demo local queda disponible por separado.

## 4. Prueba manual y regresión

**Archivos** · Modificar `front/src/components/DevTestPage.tsx`, `front/src/lib/api.ts`, `qa/regression.sh`, `qa/regression-browser.mjs`, `qa/README.md` y `README.md`. Crear `front/src/components/ErpTestPanel.tsx` y `qa/erp-browser.mjs`.

- [x] Escribir una prueba de navegador que abra `/dev-test`, seleccione Cordillera, adjunte el plan, compruebe 15 faltantes, cambie a recepción completa, compruebe cero y recupere el estado inicial tras una caída. Asegurar que no se invoca la carga normal ni una ruta de envío.
- [x] Incorporar el servicio `erp-mock` y las pruebas a la regresión aislada. Simular una respuesta lenta al cambiar de escenario. Confirmar que la prueba de navegador falla al faltar la pestaña.
- [x] Añadir la pestaña **ERP simulado** para obras habilitadas. Permitir consultar sin archivo o comparar con el plan. Mostrar bodega, proveedor, OC, saldo y faltantes por partida. Limpiar los resultados al cambiar de escenario, archivo u obra y descartar respuestas tardías.
- [x] Documentar cómo levantar el entorno aislado, ejecutar los tres escenarios y desactivar el simulador. Aclarar qué partes del contrato son ficticias.
- [x] Ejecutar `cd front && npm test && npm run build` y, desde la raíz, `sh qa/regression.sh`. Verificar que los flujos existentes de planificación, inventario y despacho siguen pasando y que la prueba no genera comunicaciones.
