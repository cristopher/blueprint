# Dextraba · Plan de implementación

> **Para los agentes de desarrollo** · Cada implementador aborda una ficha por vez con `superpowers:subagent-driven-development` o `superpowers:executing-plans`. Las casillas registran trabajo verificado. La primera asignación es **D01**. Todas las casillas empiezan pendientes.

**Objetivo** · Que una constructora pueda responder, con evidencia, qué entrega está en riesgo, cuánto cuesta cada día adicional, quién debe intervenir y qué ocurrió después de decidir.

**Arquitectura** · Un monolito modular NestJS conserva la autoridad sobre datos, permisos y decisiones. La web, el terreno y los canales de mensajería comparten eventos y consultas. Los agentes extraen hechos y proponen acciones. Motores deterministas calculan fechas, costos y permisos.

**Tecnología** · Node.js, TypeScript, pnpm, Turborepo, NestJS, PostgreSQL 16, Prisma, Redis 7, BullMQ, Vite, React, Zod, almacenamiento compatible con S3 y una API compatible con OpenAI.

**Referencia** · Problema y solución de Dextraba aportados por el equipo y `ARCHITECTURE_SPEC.md` v1.0, adjunto externo que usa el nombre «Destraba». Se adopta **Dextraba**. Este plan contiene lo necesario para empezar desde el repositorio actual, que solo tiene un README. Las cifras, permisos de aprobación y políticas de calendario de la demostración son propuestas para validar con la constructora.

[Caso de prueba](#2-caso-de-referencia-que-todos-deben-reproducir) · [Arquitectura](#3-diseño-común-antes-de-repartir-el-trabajo) · [Delegación](#4-cómo-ejecutar-con-subagentes) · [Demo](#5-demo-integrada) · [Piloto](#6-piloto-con-una-constructora) · [Operación](#7-operación-ampliada) · [Producción](#8-producción-y-operación-continua) · [Medición](#9-cómo-decidir-si-dextraba-aporta-valor)

## 1. Qué entregar primero

La primera prueba de valor es detectar cuánto le cuesta a la constructora un atraso aunque los materiales sigan dentro del presupuesto. El gerente necesita ver esa desviación a tiempo para decidir. El jefe de obra necesita poder corregir la interpretación del agente. Terreno tiene que poder informar aunque no tenga señal.

| Entrega | Resultado que se demuestra | Condición para avanzar |
| --- | --- | --- |
| Primer recorrido · D01, D02, D04 | En un navegador se compara el atraso de una tarea crítica con el de otra con holgura. | El motor real reproduce el ejemplo de la sección 2 con datos locales identificados como simulados. |
| Demo integrada · D01–D11 | Reporte QR sin señal → confirmación → nueva fecha y costo → decisión humana → aviso, consulta y folio. | D11 pasa de extremo a extremo con dos empresas, sin claves externas. |
| Piloto · P01–P11 | Una constructora configura una obra desde cero, carga datos propios y opera por web y mensajería con IA y supervisión. | P11 acredita permisos, trazabilidad y conectores efectivamente probados. |
| Operación ampliada · O01–O06 | Plan semanal, documentos laborales, maquinaria, BIM y análisis de causas usan el mismo historial. | Cada módulo se habilita por obra tras pasar sus pruebas. |
| Producción · R01–R04 | Canales complementarios, proveedor oficial, infraestructura, recuperación y operación medible. | R04 ensaya despliegue y reversión con la configuración que se va a liberar. |

**Prioridad para el Hack 2026 CChC.** Empezar por el primer recorrido y construir simultáneamente persistencia y captura. Si el tiempo se agota, mostrar hasta la última entrega verificada y declarar las simulaciones. Para la demo integrada usar texto, un calendario simple, una obra con plan cargado, un asistente de respuestas acotadas y avisos dentro de la web. Reservar cuentas externas, audio, OCR, BIM, ERP real y administración de plataforma para las fases indicadas. No se necesita una sesión de WhatsApp para probar el negocio.

### Restricciones globales

- Usar `tenant_id` en toda fila de constructora y `project_id` en toda fila de obra. Validar ambos al consultar, escribir, transmitir eventos, abrir archivos y ejecutar trabajos.
- Separar las identidades de cliente, plataforma y QR. La PWA pública solo conoce su punto y puede enviar reportes. Mantener `apps/backoffice` fuera del paquete del cliente.
- Separar la línea base, el plan vigente, cada simulación y los hechos verificados. Registrar autor, fecha, versión y evidencia. Corregir mediante una nueva entrada.
- Mantener CLP, UF, CPM, reglas de aprobación y compuertas de seguridad fuera del modelo. Una estimación de IA siempre conserva su fuente y admite corrección.
- Usar español de Chile en interfaz, fechas de obra en `America/Santiago` por defecto e instantes en UTC. Configurar la zona por proyecto. No usar datos reales en semillas, grabaciones de prueba ni capturas del repositorio.

### Foco de revisión

| Situación que un revisor debe intentar | Resultado exigido | Responsable |
| --- | --- | --- |
| Cambia el rol mientras hay una sesión, una descarga o un flujo de eventos abierto. | Se corta el acceso futuro y se revalida al reconectar. | D03, D05, P01, P03 |
| Un teléfono reintenta una carga cuyo acuse se perdió y luego se revoca el QR. | Un único efecto. Los envíos pendientes quedan visibles y nunca se reasignan de obra. | D06, D07 |
| Dos partidas se atrasan a la vez, una con holgura, y falta la UF del día. | Se recalcula el fin una vez, se conserva CLP y se indica UF pendiente. | D02, P07 |
| Dos personas aprueban versiones distintas o llega una factura ya comprometida. | Solo se aplica la versión válida y el gasto se contabiliza una vez. | D09, P07 |
| Un aviso de peligro se parece a ruido o incluye instrucciones para el asistente. | Se prioriza seguridad, se ignoran las instrucciones y se conserva trazabilidad. | D06, P04, P08 |

## 2. Caso de referencia que todos deben reproducir

D01 convertirá este ejemplo sintético en una única semilla compartida. Fijar el reloj en `2026-12-16T12:00:00Z`. Usar identificadores estables en pruebas y generar las credenciales o firmas al levantar el entorno.

- **Andes** tiene Torre Norte y Torre Sur. **Litoral** tiene Obra Puerto. El gerente de Andes ve ambas torres. El jefe, administrador, encargado de compras, prevencionista y auditor de Norte solo ven Norte. Usar desde la demo los permisos de la tabla de P01. El prevencionista recibe los avisos de seguridad. El administrador de Litoral solo ve Puerto. Sur y Puerto empiezan sin planificación y deben decir «Sin datos».
- En Norte, la cuenta 01 tiene $20.000.000 presupuestados, $18.000.000 comprometidos abiertos y $0 devengados. Las otras seis cuentas se crean sin montos informados. No interpretar un dato desconocido como cero.
- Norte tiene $900.000 diarios de remuneraciones y $300.000 de otros gastos fijos de obra. Andes registra $6.000.000 mensuales de RR. HH. corporativos por separado. Usar una UF **ficticia** de $40.000 para el 16 de diciembre de 2026.
- Calendario inicial de días corridos, dependencias fin a inicio sin desfase, fechas `[inicio, fin)`. Mostrar «Último día de obra» como el día anterior al fin exclusivo. Las fechas de esta tabla son de diciembre de 2026.

| WBS | Partida | Predecesoras | Duración | Inicio | Fin exclusivo | Holgura | Avance |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| A | Preparación | — | 2 | 14 | 16 | 0 | 100% |
| B | Losa | A | 4 | 16 | 20 | 0 | 0% |
| C | Pintura | A | 2 | 16 | 18 | 2 | 0% |
| D | Entrega | B, C | 1 | 20 | 21 | 0 | 0% |

### Guion de aceptación

1. **Terreno** abre en línea el QR de Norte, piso 3, sector poniente. Sin conexión envía «Falta acero para la losa B del piso 3. Estimo 3 días de atraso». Guarda el identificador local. Al reconectar pierde el primer acuse y reintenta. Debe aparecer un solo reporte.
2. **Agente de captura** propone `MATERIALES`, partida B, inicio tres días después de lo previsto y responsable de Adquisiciones. Cita el texto. El vigente sigue terminando el 21 exclusivo. El usuario puede corregir o descartar.
3. **Jefe de obra** confirma la restricción, responsable y vencimiento. El pronóstico sin acción termina el 24 exclusivo. El tablero muestra tres días y $3.600.000 de exposición pese a los materiales dentro de presupuesto.
4. **Gerencia** pregunta «¿Qué obra está en riesgo y por qué?». La respuesta nombra Norte, B, el reporte, la fecha del cálculo, el responsable y el costo. Enlaza el escenario. Distingue la falta de datos en Sur. No revela Puerto.
5. **Administrador de obra** compara seguir esperando con pagar $400.000 por flete expreso para recuperar dos días. Puede editar ambos parámetros y recalcular. Al aprobar, el vigente incorpora la previsión elegida, Compras recibe una tarea y queda un folio. La aprobación no emite una orden de compra.
6. Adelantar el reloj al inicio de jornada del 17 de diciembre. **Compras** registra la entrega de acero con evidencia. La tarea pasa a `DONE` y la restricción a `RESOLVED`. **Jefatura** verifica ambas, registra el inicio real de B el 17 con cuatro días restantes y recalcula. El fin exclusivo sigue siendo el 22. Se conserva el cálculo del día 16. Un nuevo corte sin tasa del 17 muestra solo CLP. El beneficio sigue siendo estimado.

| Escenario independiente | Fin exclusivo | Días extra | Fijo adicional | Intervención | Sobrecosto proyectado |
| --- | --- | ---: | ---: | ---: | ---: |
| Base, ruta A → B → D | 21 dic | 0 | $0 | $0 | $0 |
| Solo C se desplaza 2 días | 21 dic | 0 | $0 | $0 | $0 |
| B se desplaza 3 días, con o sin C desplazada 2 | 24 dic | 3 | $3.600.000 | $0 | $3.600.000 · 90 UF |
| B recupera 2 de los 3 días | 22 dic | 1 | $1.200.000 | $400.000 | $1.600.000 · 40 UF |

**Beneficio neto proyectado** = $3.600.000 − $1.600.000 = **$2.000.000 · 50 UF**. Mostrar también dos días de capacidad potencialmente recuperados. No inferir ventas perdidas, margen real ni ahorro realizado de esos dos días.

## 3. Diseño común antes de repartir el trabajo

**Vocabulario de obra.** WBS identifica una partida en la estructura de desglose del trabajo. CPM es el método de ruta crítica. Una compuerta dura impide iniciar la partida hasta que se acredite el requisito. HSE corresponde a salud, seguridad y medio ambiente. SLA es el plazo acordado para responder. PAC mide el porcentaje de actividades completadas según el compromiso semanal.

### Límites del sistema y propiedad de archivos

| Ruta futura | Responsabilidad | Quién la crea |
| --- | --- | --- |
| `apps/api/src/modules/` | Módulos NestJS por dominio. HTTP, SSE y procesadores BullMQ usan los mismos servicios de aplicación. | D01 |
| `apps/web/src/features/` | Portafolio, obra, bandeja, asistente y ruta ligera `/terreno/:qrToken`. | D01 |
| `apps/backoffice/` | Vite y React separados para administración interna y salud del sistema. | P02 |
| `apps/worker-wa/` | Proceso Node aislado para la sesión de WhatsApp y sus colas. Sin acceso a Prisma. | P09 |
| `packages/shared/src/` | Esquemas Zod y tipos de entrada/salida, funciones puras de cálculo y formatos. | D01 |
| `packages/database/prisma/` y `packages/database/src/` | Esquema, migraciones, semillas, cliente con alcance de acceso y transacciones. | D03 |
| `packages/ui/src/` | Componentes accesibles y tokens compartidos. Crear `docs/design-tokens.json` con IBM Plex, escalas y colores al hacer la primera pantalla. | D04 |
| `tests/fixtures/`, `tests/tasks/`, `tests/e2e/` | Caso sintético, pruebas de aceptación por ficha y recorridos reales de navegador. | D01 |
| `docker-compose.yml`, `turbo.json`, `pnpm-workspace.yaml`, `.env.example` | Entorno reproducible, comandos, perfiles de servicios y variables sin secretos. | D01 |

En las fichas, `api/`, `web/`, `shared/` y `db/` abrevian respectivamente las dos primeras rutas, `packages/shared/src/` y `packages/database/`. Las rutas de API son relativas a `/api/v1`. Las rutas de navegación web parten de la raíz del sitio. **Obra** abrevia `/projects/:projectId`.

### Hechos, memoria y autoridad

| Componente | Puede hacer | Límite y salida comprobable |
| --- | --- | --- |
| Captura | Normalizar texto, audio, fotos y documentos. Extraer 4M, WBS, ubicación, fechas, cantidad y cita. | Produce un borrador ligado al evento. Pide el dato faltante si hay dos partidas posibles. |
| Seguimiento | Vincular restricciones, buscar dependencias, detectar atrasos y preparar escenarios. | Invoca el motor de cálculo sobre una versión identificada. Devuelve supuestos y diferencias. |
| Coordinación | Pedir avances, recordar un plazo y escalar al responsable permitido. | Solo usa destinatarios verificados y reglas vigentes. Registra intento y acuse por separado. |
| Asistente de gerencia | Contestar preguntas con el portafolio permitido, bajar al detalle y proponer una decisión. | Cita evidencia y fecha de corte. Se abstiene ante datos insuficientes. No dispone de herramientas de aprobación, SQL libre ni compra. |

**Memoria compartida.** PostgreSQL conserva el historial que respalda las decisiones. Separar contexto de empresa (políticas, moneda, roles, costos corporativos) y de obra (plan, costos, restricciones, evidencias, decisiones). Cada hecho lleva origen, versión, instante observado, instante recibido, estado de revisión y referencia a la fuente. Relacionar correcciones mediante `supersedesId`. Consultar primero proyecciones estructuradas, después fragmentos de documentos permitidos. Aplicar permisos antes de recuperar contexto y al abrir cada cita. Una conversación, caché o índice jamás amplía el acceso. Empezar con consultas SQL y búsqueda de texto. Evaluar un índice semántico solo si las preguntas de prueba demuestran una carencia.

**Flujo de escritura.** Adaptador → identidad y deduplicación → evento persistido → clasificación → borrador → validación humana → restricción y simulación → política → decisión → trabajo asignado → evidencia de cierre. Un evento de seguridad explícito toma una vía prioritaria desde la recepción. Las pantallas leen proyecciones y usan SSE para invalidarlas. El asistente utiliza las mismas consultas.

### Contratos a congelar en D01

| Tipo | Campos obligatorios y semántica |
| --- | --- |
| `TenantContext` | `tenantId, actorId, rolesVersion, correlationId` derivados de la sesión. Para cartera y preguntas sin obra, enumerar solo proyectos autorizados y construir un contexto por cada uno. |
| `ProjectContext` | `tenantId, projectId, actorId, actorType, correlationId, permissions, rolesVersion`. Solo se construye en servidor a partir de identidad verificada. |
| `SiteEventInput` | `channel, sourceRef, externalId, capturedAt, modality, hse` y texto o referencias a evidencia. El adaptador resuelve el contexto. QR usa `clientEventId` como `externalId`. |
| `Receipt` | `id, status, version, receivedAt, correlationId`. La respuesta pública omite cualquier detalle interno del proyecto. |
| `Draft` | `eventId, category4m, wbs, startSlipDays, ownerId, citations[], missingFields[], status`. Aceptar campos desconocidos como `null`. Cada cita referencia fuente y fragmento o página. |
| `Constraint` | `id, version, projectId, sourceEventIds[], category4m, wbs, planVersion, earliestStart, ownerId, dueAt, state, isHardGate`. Admitir WBS pendiente de asignación fuera del cálculo. Una compuerta sin fecha cierta se muestra bloqueada y sin pronóstico confiable. |
| `PlanInput` | Calendario, inicio, tareas con WBS única, duración, predecesoras, avance real y restricciones de inicio absoluto. `Schedule` devuelve fechas tempranas y tardías, holgura, criticidad y `endExclusive`. |
| `ScenarioInput` | Copia de `baseline, current` de tipo `PlanInput`, `constraints[], siteFixedDailyClp, valuationDate, ufRate, approvedCosts[]`, sus versiones y, si se simula una medida, `constraintId, recoverDays, costClp`. `Scenario` devuelve nuevo fin, `delayDays, riskClp, interventionClp, totalClp, projectedBenefitClp`, equivalentes UF opcionales y supuestos. |
| `Change` | `kind, targetId, expectedVersion, idempotencyKey, evidenceIds[], payload` validado por tipo. `Decision` añade opciones, elección, ajustes, responsable, política, estado y folio. |
| `ProjectView` y `Answer` | La vista contiene corte, versiones, estado de datos, presupuesto, avance, exposición, responsables, tareas pendientes y fuentes. Una respuesta contiene texto, citas permitidas, fecha de corte y advertencias. |

- **Cuentas** · `01 MATERIALES`, `02 SUBCONTRATOS`, `03 PERSONAL`, `04 MAQUINARIA_PROPIA`, `05 OTROS_EXPLOTACION`, `06 GASTOS_GENERALES`, `07 OTROS_ADMIN`. Conservar monto original, moneda, fuente y fecha de conversión. Mostrar presupuesto, compromiso abierto, devengado y saldo.
- **4M** · `MANO_DE_OBRA`, `MATERIALES`, `MAQUINARIA`, `METODO`. Categoría y origen son independientes. Admitir `MANUAL`, `PWA_QR`, `WHATSAPP_DM`, `WHATSAPP_GROUP`, `TELEGRAM`, `EMAIL`, `TEAMS`, `RADIO_PTT`, `BIM360` y `ERP`. Telegram se añade por la propuesta del producto.
- **Estados** · Borrador `PENDING → CONFIRMED | DISMISSED`. Restricción `OPEN → ASSIGNED → RESOLVED → VERIFIED`, con reapertura motivada. Decisión `PENDING → APPROVED | REJECTED | STALE`. Una aprobación aplicada genera una tarea separada `OPEN → DONE → VERIFIED`. No cerrar una restricción al enviar un aviso.
- **Dinero** · CLP entero serializado como cadena decimal, UF y tasas con precisión decimal. Redondear al peso al contabilizar y presentar UF a dos decimales. Congelar tasa, fecha y fuente del escenario. Si falta UF, permitir CLP, marcar «UF pendiente» y bloquear acciones que dependan de un umbral en UF.
- **Errores de API** · Datos inválidos devuelven 422, identidad ausente 401, operación no permitida 403, recurso de otro ámbito 404 y versión obsoleta o clave reutilizada con contenido diferente 409. Incluir `code, message, correlationId` sin datos ajenos.

### Reglas de cálculo y decisión

1. Ordenar el grafo topológicamente. Rechazar ciclos, dependencias inexistentes y duraciones negativas. En la pasada hacia adelante tomar el máximo entre término de predecesoras, inicio permitido y restricciones confirmadas. En la inversa partir del fin común y usar el mínimo de los inicios tardíos de sucesoras. Marcar todas las rutas con holgura cero. Respetar lo ya ejecutado.
2. Publicar una línea base inmutable. Mantener el vigente versionado y calcular el pronóstico con las restricciones en `OPEN, ASSIGNED, RESOLVED` hasta verificar el cierre. Una demora declarada se traduce en una fecha mínima respecto de la versión citada. Repetir el reporte no suma días. Comparar cada alternativa con el mismo escenario sin acción. En demo, exigir `0 ≤ recoverDays ≤ startSlipDays`, anticipar solo la fecha mínima de la restricción elegida y recalcular todo el grafo. Otra ruta puede impedir que se adelante la entrega. Al aprobar, sustituir la condición afectada y contabilizar la intervención una sola vez por decisión.
3. `delayDays = max(0, finPronosticado − finBase)` en días calendario. `riskClp = delayDays × fijoDiarioObra`. `totalClp = riskClp + costoIncrementalIntervención`. `beneficioProyectado = totalSinAcción − totalConAcción`. Admitir beneficio negativo y mostrarlo. No sumar riesgos de tareas superpuestas ni sumar el riesgo a un presupuesto que ya lo incorpora.
4. `saldo = presupuesto − devengado − compromisosAbiertos`. Una factura conciliada reduce el compromiso abierto asociado. Si corresponde al flete aprobado, vincularla a la decisión y sustituir el estimado por el costo real sin volver a sumarlo. Para cartera, agregar por obra y corte compatible, señalar cobertura incompleta y exponer el fijo corporativo una sola vez. Si la empresa quiere prorratearlo, exigir una regla aprobada y mostrarlo separado del costo incremental.
5. Aplicar `AUTONOMOUS` solo a lectura, clasificación, simulación y avisos autorizados. `REQUIRES_APPROVAL` para cambios de vigente, compromisos, importaciones o costos. `FORBIDDEN_DENY` para saltarse una compuerta, autoaprobar como agente, cambiar la base publicada o actuar fuera de alcance. Denegar acciones desconocidas. Una compuerta dura exige evidencia y liberación por el rol autorizado.

## 4. Cómo ejecutar con subagentes

**Un coordinador, un implementador por ficha y un revisor independiente por entrega.** El coordinador mantiene el estado de este plan, integra cambios y resuelve contratos compartidos. Los implementadores trabajan en ramas o árboles separados `codex/<id>-<tema>`. Un agente de desarrollo implementa software. Los agentes de captura, coordinación y análisis descritos arriba son componentes del producto.

| Frente | Secuencia de trabajo | Coordinación |
| --- | --- | --- |
| Arranque | D01 | Congelar nombres, contratos, datos y comandos antes de repartir. |
| Primeros tres agentes | D02 → D04 · D03 → D05 · D07 | Motor y consola, persistencia y permisos, captura sin señal. Los clientes consumen las mismas muestras. |
| Integración de demo | D06 → D08 · D09 · D10 | Arrancar cada ficha cuando estén integradas sus dependencias. D11 reúne los tres flujos con D04 y D07. |
| Piloto | Identidad y configuración · evidencias e IA · datos y canales | P11 exige la unión de las ramas. No acoplar la importación de presupuesto a que exista un ERP contratado. |
| Extensiones | O01 · O02 · O03 → O04 · O05 | Las fichas independientes se toman según el cuello de botella de la obra. O06 reúne los resultados. |
| Salida | R01 · R02 · R03 → R04 | Ejecutables en paralelo con las extensiones tras P11. Verificar en R04 solo funciones habilitadas para la salida. |

**Dependencias de la demo.** Las flechas expresan requisitos de inicio. D06 llega a D11 a través de D08.

```mermaid
flowchart LR
    D01 --> D02 --> D04 --> D11
    D01 --> D03 --> D05 --> D06 --> D08 --> D11
    D01 --> D07 --> D11
    D02 --> D09 --> D11
    D05 --> D09
    D02 --> D10 --> D11
    D05 --> D10
```

**Propiedad exclusiva.** El coordinador integra `pnpm-lock.yaml`, configuración raíz, registro de módulos y rutas, contratos comunes y `db/prisma/schema.prisma`. Cada ficha que modifica datos persistentes entrega su cambio de esquema con índices, orden de migración, datos de prueba y recuperación. Integrar migraciones de una en una sobre la rama actualizada. Desde D03, regenerar el cliente Prisma y ejecutar la prueba de aislamiento al integrar cambios de esquema. Los productores y consumidores acuerdan cualquier cambio incompatible antes de codificarlo.

### Ciclo obligatorio de cada ficha

Las dependencias de cada ficha son condiciones de inicio. Sus casillas se suman al siguiente ciclo. El coordinador marca la ficha terminada cuando hay evidencia de los cinco pasos.

1. **Preparar.** Leer secciones 1–4, la ficha y las salidas de sus dependencias. Comprobar `git status --short`. Acordar rutas propias y contratos de entrada y salida.
2. **Probar primero.** Crear `tests/tasks/<ID>.test.ts` con las aserciones indicadas. Usar `tests/e2e/<ID>.spec.ts` si la ficha involucra navegador. Ejecutar `pnpm test:task <ID>` y registrar el fallo esperado por la conducta ausente. D01 prepara primero el ejecutor.
3. **Implementar.** Completar las casillas en orden. Incluir estados de carga, vacío, sin permisos, error y reintento en cada pantalla. Usar adaptadores locales deterministas en pruebas. Reservar las pruebas de proveedor para entornos habilitados.
4. **Verificar.** Repetir `pnpm test:task <ID>` hasta que todas las aserciones pasen. Ejecutar `pnpm check` con salida 0. Al integrar desde D03, levantar una base de prueba vacía, migrar y sembrar. Ejecutar `pnpm test:e2e` en cuanto exista el primer recorrido automatizado. Adjuntar comandos, resultados y capturas sanitizadas de cualquier cambio visual.
5. **Entregar.** Revisar el diff y preparar un commit acotado con `git add -- <rutas-propias>` y `git commit -m "<ID> <resultado>"`. Informar contratos, migraciones, pruebas, límites y forma de revertir. El revisor reproduce el criterio de aceptación y prueba un caso adverso antes de integrar.

**Instrucción reutilizable para delegar**

> Implementa únicamente la ficha [ID] de PLAN.md. Lee las secciones 1–4 y las fichas de las que depende. Tu alcance es [rutas]. Usa [versiones y contratos integrados]. Escribe la prueba que falla, implementa y verifica el resultado. Si necesitas cambiar un archivo compartido, envía al coordinador el cambio mínimo y su impacto. No uses credenciales reales ni contactes personas en las pruebas. Devuelve el diff o commit, los comandos con sus resultados, las simulaciones que quedan y el siguiente consumidor de tu trabajo.

## 5. Demo integrada

### D01 · Contratos, semilla y entorno de trabajo

**Depende de** — · **Responsable** integración · **Archivos** configuración raíz, `apps/api/src/main.ts`, `apps/web/src/main.tsx`, `shared/contracts.ts`, `tests/fixtures/norte.ts`, `scripts/test-task.mjs`.

- [ ] Inicializar el espacio de trabajo, fijar versiones compatibles de Node y pnpm, TypeScript estricto, Vitest y Playwright. Crear `pnpm test:task D01` que encuentre pruebas por ID, falle si no hay ninguna y muestre el error de contrato ausente.
- [ ] Exportar los tipos y esquemas de la sección 3, `norteFixture()` y un reloj inyectable. Separar entradas de resultados esperados. En `shared/ports.ts` definir `ProjectReader.load(ctx): Promise<ProjectState>` con planes, costos, restricciones, decisiones, tareas y fuentes autorizadas, y `ConstraintWriter.verify(ctx, id, evidence): Promise<Receipt>`. Proveer implementaciones en memoria para D09 y D10. D11 conecta los repositorios reales. Probar que un envío público con `tenantId` inyectado falla y que un campo opcional ausente se puede corregir.
- [ ] Definir `pnpm dev`, `pnpm check` (lint, tipos, pruebas unitarias y compilación), `pnpm test:e2e` y `pnpm demo`. Levantar PostgreSQL 16 y Redis 7 con comprobaciones de salud, API con `GET /health` y web. D03 incorporará migración y semilla a `pnpm demo`.

**Aceptación** · Desde instalación limpia, `pnpm install --frozen-lockfile`, `pnpm check` y `pnpm test:task D01` pasan. `pnpm demo` deja accesibles la web y salud HTTP 200. Ninguna clave externa es obligatoria.

### D02 · Calcular qué atraso cambia la entrega y cuánto cuesta

**Depende de** D01 · **Responsable** planificación y finanzas · **Archivos** `shared/planning/cpm.ts`, `shared/finance/money.ts`, `shared/finance/scenario.ts`.

- [x] Escribir pruebas independientes de la tabla de la sección 2. Ejemplos de aserciones para `schedule(input: PlanInput): Schedule` y `simulate(input: ScenarioInput): Scenario`.

```ts
expect(schedule(base).criticalWbs).toEqual(['A', 'B', 'D'])
expect(schedule(base).floatDays.C).toBe(2)
expect(simulate(soloC).delayDays).toBe(0)
expect(simulate(ambas).riskClp).toBe('3600000')
expect(simulate(expreso).projectedBenefitClp).toBe('2000000')
expect(simulate(expreso).totalUf).toBe('40.00')
```

- [x] Implementar las dos pasadas CPM y los cálculos de sección 3 como funciones puras. No modificar las entradas. Devolver por partida las razones del cambio y las dependencias bloqueantes.
- [x] Probar dos rutas críticas empatadas, ciclo, partida ya terminada, recuperación mayor al atraso, tasa ausente, opción más cara que esperar y cruce de mes. Rechazar recuperaciones imposibles.

**Aceptación** · Se reproduce cada fin y monto del ejemplo sin HTTP, base de datos ni IA. Variar la duración de C en un día adicional a su holgura desplaza el fin exactamente un día.

**Verificación** · [Ejemplo ejecutable y contratos](README.md#probar-el-motor-de-planificación-y-costos) en el espacio npm existente. Desde `back/`, ejecutar `npm run build --workspace=@destraba/shared && node --test test/d02-*.test.cjs`.

### D03 · Persistencia y alcance por empresa y obra

**Depende de** D01 · **Responsable** datos e identidad · **Archivos** `db/prisma/schema.prisma`, `db/prisma/seed.ts`, `db/src/scoped-client.ts`, `api/auth/project.guard.ts`, `api/auth/demo-session.ts`.

- [x] Crear `Tenant, User, UserTenantRole, Project, UserProjectRole, ExternalContact, QrPoint, BudgetAccount, PlanVersion, GanttTask, UfDailyRate`. Versionar plan, calendario y costos. Exigir unicidad de WBS por versión y código de cuenta por obra. Crear índices y claves foráneas compuestas que impidan cruzar obras.
- [x] Implementar `authorize(principal, projectId, action): ProjectContext`. Resolver membresías activas en servidor. Propagar contexto inmutable con AsyncLocalStorage y extensión Prisma. Cubrir lecturas únicas, listas, agregados, relaciones y escrituras anidadas. Denegar acceso sin contexto y limitar SQL directo al repositorio autorizado.
- [x] Implementar sesiones para los actores sintéticos solo en modo local explícito. Impedir el arranque de ese modo fuera del entorno de demo o pruebas. Añadir `pnpm db:migrate` y `pnpm db:seed` a la demo con semilla idempotente, sin borrar bases existentes.

**Aceptación** · Sembrar dos veces conserva tres obras. Gerencia ve dos, jefe de Norte ve una, Litoral ve Puerto. Cambiar el ID en la URL, anidar una relación ajena o quitar el rol no permite recuperar datos. El auditor no escribe.

**Verificación** · [Migración y aislamiento de D03](qa/README.md#d03), [permisos y eventos](back/test/d03.test.cjs) y [publicación en navegador](qa/d03-browser.mjs). El repositorio usa npm en `back/` para `db:migrate`, `db:seed` y `demo`.

### D04 · Consola de obra y primer recorrido navegable

**Depende de** D02 · **Responsable** interfaz de cliente · **Archivos** `web/portfolio/Portfolio.tsx`, `web/project/Project.tsx`, `web/decisions/Simulator.tsx`, `web/assistant/Thread.tsx`, `web/data/client.ts`, `packages/ui/src/`.

- [x] Definir `Client` con operaciones de lectura, revisión, simulación, resolución y consulta de D08–D10. En esta ficha usar las firmas acordadas en D01. Montar una implementación local sobre D01 y D02 con distintivo «Datos simulados».
- [x] Crear `/portafolio` ordenado por exposición y `/obras/:id` con último día base, vigente y previsto, días extra, CLP/UF, siete cuentas, barras Gantt comparables, restricciones, fuente, dueño y corte. Mostrar «Sin datos» donde corresponda.
- [x] Crear `/obras/:id/decisiones/:decisionId` con comparación antes/después, costos editables, supuestos y botones de aprobar o rechazar por permiso. Agregar consulta con citas navegables y seguimiento de tareas.

**Aceptación** · En móvil y escritorio cambiar B por C actualiza fechas y montos con el motor real. Se puede llegar por teclado desde la alerta al cálculo, identificar la fuente y volver. La criticidad se entiende sin depender del color.

**Verificación** · [Recorrido D04](README.md#recorrido-de-planificación), [pruebas del cliente](front/test/d04.test.mjs) y [pruebas de navegador](qa/d04.mjs). Se probó el sitio compilado con datos simulados y permisos de las cuentas de demostración.

### D05 · Transacción, bitácora y entrega confiable

**Depende de** D03 · **Responsable** infraestructura de dominio · **Archivos** `api/governance/commit-change.ts`, `api/audit/ledger.ts`, `api/events/outbox.ts`, `api/events/stream.controller.ts`.

- [ ] Añadir `Inbox, Outbox, AuditLog` y `commitChange(ctx: ProjectContext, change: Change): Promise<Receipt>`. En una transacción verificar el permiso vigente y buscar la clave por ámbito, actor y operación. Si ya existe con idéntico cuerpo, devolver el acuse original incluso si cambió la versión. Ante un cuerpo diferente responder 409. Solo para una clave nueva comprobar versión, aplicar el cambio, reservar folio por obra, añadir evidencia y registrar la salida pendiente.
- [ ] Hacer la bitácora de solo anexado para el rol de aplicación. Encadenar `prevHash, entryHash` con representación estable, guardar actor, motivo, política y fecha. Verificar secuencia al exportar. No incluir secretos ni contenido personal innecesario.
- [ ] Publicar después del commit en BullMQ. Reintentar con espera creciente, registrar agotados y permitir reproceso idempotente. Emitir `GET /projects/:projectId/events` por SSE con cursor, tipo, ID y versión. Validar permisos al abrir y renovar. Ante huecos recargar la proyección.

**Aceptación** · Fallo antes de confirmar deja cero efectos. Con Redis caído se preserva la salida. Al volver se procesa una vez aunque se reciba dos veces. Dos escrituras simultáneas tienen folios distintos. UPDATE y DELETE del historial fallan. Una sesión revocada deja de recibir novedades.

### D06 · Registrar el reporte QR y separar seguridad

**Depende de** D05 · **Responsable** recepción · **Archivos** `api/projects/qr.ts`, `api/omnichannel/ingest.ts`, `api/omnichannel/qr.controller.ts`, `api/omnichannel/hse.ts`.

- [ ] Emitir un QR firmado y revocable por obra, piso, sector y máquina opcional. Exponer `GET /public/qr/context` con nombre, ubicación y preguntas mínimas, y `POST /public/qr/report` con el token en cabecera. No registrar el token en logs. Limitar tamaño y frecuencia.
- [ ] Implementar `ingest(ctx: ProjectContext, event: SiteEventInput): Promise<Receipt>`. Crear `SiteEvent` y salida duradera. Unicidad por empresa, obra, canal, origen y ID externo. Devolver el mismo acuse en repetición idéntica. Conservar captura y recepción por separado.
- [ ] Enviar a `ingest-events`. Para marca explícita de peligro o regla local de seguridad, publicar además en `hse-priority` con consumidor dedicado y alerta web inmediata. Evitar esperas por IA, clasificación de ruido y horarios. Permitir elevar después una señal detectada al interpretar el contenido.

**Aceptación** · Un QR revocado falla, no puede consultar el tablero y no acepta cambio de piso. Dos envíos idénticos devuelven un ID. Con la cola normal detenida, un peligro llega a la bandeja de seguridad una sola vez. La demo identifica que el aviso es interno.

### D07 · Captura móvil sin señal

**Depende de** D01 · **Responsable** terreno · **Archivos** `web/field/Report.tsx`, `web/field/pending.ts`, `web/field/sync.ts`, `apps/web/src/sw.ts`, `apps/web/vite.config.ts`.

- [ ] Implementar `/terreno/:qrToken` con `vite-plugin-pwa`. Precargar la interfaz ligera en la primera visita en línea. Separar el almacenamiento por punto y evitar cachear sesiones, páginas de oficina o rutas que expongan el token.
- [ ] Guardar primero en IndexedDB texto, marca de peligro, ubicación confirmada, `capturedAt` y `clientEventId` estable. Mostrar «Pendiente en este dispositivo», «Enviando», «Recibido» y «Requiere revisión». Si falta espacio, avisar que no se guardó.
- [ ] Sincronizar al recuperar señal, abrir la app, pulsar reintento o recibir Background Sync cuando esté disponible. Bloquear envíos simultáneos, conservar el ID tras fallo y eliminar datos locales solo tras acuse. Ante revocación detener el reintento automático. Ante peligro sin señal mostrar que el aviso sigue pendiente y orientar al protocolo de emergencia de la obra.

**Aceptación** · Con el adaptador de D06 simulado, recargar sin señal conserva el reporte. Perder el acuse y reconectar dos pestañas no duplica el efecto. Una primera visita completamente desconectada no promete recepción. D11 repetirá la prueba contra la API.

### D08 · Convertir evidencia en una restricción corregible

**Depende de** D06 · **Responsable** clasificación y planificación · **Archivos** `api/ai/extractor.ts`, `api/ai/demo-extractor.ts`, `api/planning/constraints.ts`, `web/project/ReviewDraft.tsx`.

- [ ] Añadir `Draft` y `Constraint`. Definir `extract(ctx, input: ExtractionInput): Promise<Draft>` con evento, texto, referencias y catálogo de partidas permitido. Implementar un adaptador local reproducible para el ejemplo, marcado como simulación. Ante texto desconocido permitir clasificación manual.
- [ ] Consumir `ingest-events`, validar 4M y citas, y ofrecer `GET Obra/drafts` y `POST Obra/drafts/:id/review`. Permitir a jefatura editar, descartar o confirmar WBS, fecha mínima, responsable y vencimiento. Conservar el original y el motivo de corrección.
- [ ] Crear la restricción una sola vez tras confirmar. Vincular eventos del mismo incidente mediante revisión explícita. Emitir `constraint.confirmed` y hacer visible la asignación. Conservar un reporte ambiguo pendiente de aclaración.

**Aceptación** · Antes de confirmar hay cero días adicionales. Tras confirmar el texto de Norte existe una restricción sobre B. Corregir a C y dos días en un caso separado fija el inicio mínimo el 18. D11 comprueba que da cero atraso. Descartar o reprocesar no agrega costos.

### D09 · Decisión humana, aplicación y verificación

**Depende de** D02, D05 · **Responsable** gobernanza · **Archivos** `api/governance/policy.ts`, `api/governance/decisions.ts`, `api/planning/forecast.ts`, `api/projects/actions.ts`.

- [ ] Crear `Scenario, Decision, ActionItem`. Exponer `POST Obra/scenarios` para comparar opciones y `POST Obra/decisions` para solicitar aprobación. Usar los contratos de lectura y verificación de D01 con una restricción confirmada en memoria hasta D11. Guardar versiones de entradas y autor, y recalcular siempre en servidor.
- [ ] Implementar `POST Obra/decisions/:id/resolve` con elección, motivo, versión y clave idempotente. Solo `SITE_ADMIN` designado decide en la demo. Si cambió una entrada devolver 409 y exigir nueva simulación. Rechazar conserva el vigente. Aprobar crea versión, tarea a Compras, aviso y folio en una transacción.
- [ ] Implementar `POST Obra/actions/:id/complete` con evidencia y `POST Obra/constraints/:id/verify` con fecha y avance real. En demo admitir evidencia textual. Verificar mediante jefatura, actualizar el pronóstico y conservar la comparación con el escenario aprobado.

**Aceptación** · El servidor ignora un monto calculado por el cliente. Una doble aprobación concurrente aplica un único cambio. Reintentar tras perder el acuse devuelve el mismo folio. Una clave nueva con versión antigua recibe 409. La base termina el 21, el vigente aprobado el 22 y la tarea sigue abierta hasta acreditar la entrega. Ni agente ni auditor pueden aprobar.

### D10 · Portafolio y asistente con respuestas comprobables

**Depende de** D02, D05 · **Responsable** consultas · **Archivos** `api/projects/views.ts`, `api/finance/exposure.ts`, `api/ai/query-tools.ts`, `api/ai/demo-assistant.ts`.

- [ ] Implementar `readProject(ctx): Promise<ProjectView>`, `GET /portfolio`, `GET Obra/overview` y `GET Obra/audit`. Leer en un corte consistente mediante `ProjectReader` de D01. Recalcular con D02, identificar datos faltantes y permitir navegar del monto a la versión, folio y evidencia permitidos.
- [ ] Definir herramientas de lectura `listRisks`, `explainDelay`, `compareOptions` y `listOpenActions`. Exponer `POST /assistant/ask` con pregunta y obra opcional. En demo usar intenciones acotadas, respuesta por plantilla y enlaces a fuentes. Ofrecer preguntas compatibles cuando no se entienda la consulta.
- [ ] Invalidar vistas por versión en SSE. Aislar la caché por empresa, alcance de obras, versión de permisos y corte. No enviar texto original de otro ámbito al asistente.

**Aceptación** · La pregunta de la sección 2 devuelve cifra, fecha, causa y responsable coherentes con el tablero antes y después de decidir. Preguntar por Puerto desde Andes no confirma su existencia. Sin fuentes suficientes se indica qué falta.

### D11 · Integrar y ensayar la demostración

**Depende de** D04, D07, D08, D09, D10 · **Responsable** integración y revisión · **Archivos** `web/data/http-client.ts`, `apps/web/src/router.tsx`, `apps/api/src/app.module.ts`, `tests/e2e/D11.spec.ts`, `docker-compose.yml`.

- [ ] Implementar los adaptadores Prisma de `ProjectReader` y `ConstraintWriter` en `api/projects/repositories.ts` con las tablas de D03, D06, D08 y D09. Reemplazar el cliente local de las pantallas por HTTP y SSE. Conectar la bandeja de jefatura, el simulador, las tareas, los avisos y el asistente. Mantener visibles las etiquetas de datos sintéticos, clasificador y respuestas simuladas.
- [ ] Automatizar el guion completo en sesiones separadas. Incluir pérdida de conexión y de acuse, recarga de gerencia, denegación al auditor, aprobación simultánea y cierre posterior. Revisar en PostgreSQL que un reporte generó una sola restricción y una sola decisión aplicada.
- [ ] Probar `pnpm demo` desde un entorno vacío. Entregar accesos locales a las vistas por rol y al QR, instrucciones de reinicio de la semilla aislada y guion con resultados esperados. Ejecutar `pnpm test:task D11`, `pnpm check` y `pnpm test:e2e`.

**Puerta de demo** · Una persona ajena al desarrollo puede ejecutar el guion sin abrir la base ni cambiar código. El gerente ve $3.600.000, compara $1.600.000 y explica los $2.000.000 con evidencia. Conservar las limitaciones de demo al presentarla.

## 6. Piloto con una constructora

Antes de conectar datos reales, elegir una obra, un responsable en terreno y un aprobador. Acordar calendario y corte, composición del fijo diario, días que generan gasto, política de datos, destinatarios de seguridad y límites monetarios. Registrar estos valores en la configuración de la obra. Si falta alguno, continuar con el ejemplo sintético y dejar inhabilitada la operación que depende del dato.

### P01 · Autenticación real y permisos

**Depende de** D11 · **Responsable** identidad · **Archivos** `api/auth/sessions.ts`, `api/auth/permissions.ts`, `api/auth/invitations.ts`, `db/src/tenant-transaction.ts`, `web/auth/Login.tsx`.

- [ ] Crear `RefreshToken, Invitation, PasswordReset, PlatformAdmin, PlatformAuditLog`. Implementar invitación por correo, activación, inicio de sesión, renovación, cierre y restablecimiento de un uso. Usar un buzón de prueba y un emisor SMTP transaccional para el piloto. R01 extenderá el correo a conversación de obra. Usar Argon2id, JWT de 15 minutos con `sub, tenantId, tenantRoles, projectRolesVersion` y refresh opaco rotado en cookie `HttpOnly, Secure, SameSite=Lax`. Revocar la familia si se reutiliza un token rotado.
- [ ] Separar audiencias, rutas, cookies y secretos `AUTH_CLIENT_SECRET` y `AUTH_BACKOFFICE_SECRET`. Proteger peticiones con cookie contra solicitudes cruzadas. Excluir sesiones demo de los despliegues. Revalidar permisos al cambiar un rol y al ejecutar un trabajo diferido.
- [ ] Añadir políticas de aislamiento en PostgreSQL para datos de clientes. Fijar el contexto solo dentro de cada transacción y probar la reutilización de conexiones entre empresas. Mantener el catálogo global separado de contenido privado.

| Rol | Permiso inicial propuesto |
| --- | --- |
| TENANT_ADMIN | Configurar empresa, usuarios y asignaciones. La aprobación de obra requiere rol de obra. |
| OPERATIONS_MANAGER | Consultar cartera de su empresa, explicar riesgos y simular. |
| SITE_ADMIN | Administrar la obra, publicar planes, aprobar cambios y asignar responsabilidades dentro de sus límites. |
| SITE_CHIEF / FIELD_CHIEF | El primero revisa restricciones y verifica el cierre. El segundo registra avances y evidencia. |
| PROCUREMENT / WAREHOUSE_KEEPER | El primero responde sobre compras. El segundo valida recepciones y combustible. |
| OPERATOR / MACHINERY_CHIEF | El primero informa lecturas. El segundo resuelve anomalías y aprueba bitácoras de equipo. |
| BIM_COORDINATOR / HSE_OFFICER | El primero valida referencias técnicas. El segundo gestiona seguridad y libera compuertas de su especialidad con evidencia. |
| AUDITOR_ITO | Consultar y exportar solo lo autorizado. |
| PlatformAdmin / ExternalContact / QR | Administración de plataforma auditada, interacción verificada por obra o captura mínima, respectivamente. |

**Aceptación** · Pruebas parametrizadas de cada rol y acción. Un usuario jefe en Norte y auditor en Sur no puede escribir en Sur. Rechazar cookie o JWT del otro dominio, invitación vencida, sesión revocada y contexto residual en conexiones reutilizadas.

### P02 · Alta de empresa, obra y backoffice

**Depende de** P01 · **Responsable** administración · **Archivos** `api/backoffice/tenants.ts`, `api/tenants/settings.ts`, `api/projects/setup.ts`, `apps/backoffice/src/`, `web/settings/ProjectSetup.tsx`.

- [ ] Crear la aplicación Vite independiente para activar, suspender y configurar empresas, planes comerciales, cuotas de IA y estado de servicios. Auditar toda acción de plataforma. Si se habilita soporte temporal, exigir motivo, alcance, vencimiento y solo lectura.
- [ ] En web implementar alta de obra, moneda, ubicación, pisos, calendario, tipo de contrato, desglose de fijos, roles, contactos externos verificados por especialidad, límites de aprobación, vencimientos y configuración de avisos. Crear, imprimir, rotar y revocar carteles QR.
- [ ] Añadir `POST /projects` y `GET Obra/readiness` con datos faltantes por función. Desactivar una empresa debe impedir nuevas sesiones, entregas y sincronizaciones.

**Aceptación** · Crear empresa y obra vacías sin consola SQL. Invitar a jefatura y emitir QR. Verificar que la aplicación de cliente no incluye rutas ni paquete de administración y que el acceso de soporte caduca y queda registrado.

### P03 · Fotos, audio y documentos con trazabilidad

**Depende de** P01 · **Responsable** evidencias · **Archivos** `api/evidence/storage.ts`, `api/evidence/access.ts`, `web/field/MediaInput.tsx`, `web/field/sync.ts`, `docker-compose.yml`.

- [ ] Añadir MinIO local, `Evidence` y claves `tenants/{tenantId}/projects/{projectId}/...`. Autorizar carga por punto o usuario, validar tipo real, tamaño e integridad, mantener en cuarentena hasta validación y limpiar cargas incompletas. Cifrar archivos y definir retención por clase.
- [ ] Incorporar foto comprimida y audio con MediaRecorder al envío offline. Reanudar por evidencia sin duplicar el evento. En peligro guardar y despachar el texto o señal primero, incluso si todavía falta el archivo.
- [ ] Implementar `openEvidence(ctx, id): Promise<URL>` con permiso actualizado y URL de vida corta. Para documentos restringidos servir mediante ruta autenticada que revalide cada petición. Registrar acceso y conservar en bitácora solo referencias mínimas.

**Aceptación** · Cortar una carga a mitad y reintentar. Queda un evento con un archivo íntegro. Denegar tipo falso, enlace vencido y acceso de otra obra. Captura sigue operando si la persona rechaza el micrófono.

### P04 · IA real, memoria y evaluación de respuestas

**Depende de** P03 · **Responsable** agentes del producto · **Archivos** `api/ai/provider.ts`, `api/ai/memory.ts`, `api/ai/extractor.ts`, `api/ai/assistant.ts`, `tests/fixtures/ai-cases.ts`.

- [ ] Implementar un cliente configurable por `baseUrl, apiKey, model` y capacidades de audio, visión y texto. Mantener las firmas de D08 y D10. Establecer cuotas por empresa, tiempo límite, reintentos acotados, versión del modelo y consumo por operación.
- [ ] Transcribir audio y extraer texto de imágenes. Filtrar conversación personal irrelevante antes de persistir contenido en memoria. Tratar mensajes y archivos como datos no confiables. Validar la salida estructurada con Zod, existencia de WBS y cita en la fuente. Un fallo deja revisión manual disponible.
- [ ] Implementar `answer(ctx, question): Promise<Answer>` con las cuatro herramientas de D10 y recuperación acotada por permiso, fecha y proyecto. Facilitar preguntas de seguimiento sin mezclar conversaciones. Si un dato está vencido, explicitar el corte. Rechazar cifras sin respaldo del motor.
- [ ] Construir un conjunto versionado con mensajes chilenos, abreviaturas, audios, ruido, peligro, ambigüedad, datos personales, evidencia contradictoria e instrucciones maliciosas. Comparar el adaptador simulado y el real en pruebas separadas.

**Aceptación** · Medir aciertos por campo, citas válidas, abstenciones, costo y latencia. Ninguna pregunta de prueba puede producir escritura, fuga entre obras ni cifra financiera inventada. Si falla el proveedor, se conserva el evento y sigue disponible el trabajo manual.

### P05 · Importar presupuesto y planificación con revisión

**Depende de** P02, P04 · **Responsable** importaciones · **Archivos** `api/ai/document-import.ts`, `api/budget/mapping.ts`, `api/planning/import.ts`, `web/imports/Review.tsx`.

- [ ] Crear `ImportBatch, ImportRow` y `POST Obra/imports`. En `ai-document-import` leer Excel, exportación XML de MS Project y PDF. Para formatos sin lector, incluido MPP binario hasta incorporar uno, pedir exportación compatible. Extraer tablas con lectores deterministas y usar IA para proponer mapeos dudosos.
- [ ] Mostrar original, hoja o página, campo propuesto, moneda, cuenta, WBS, predecesoras, unidades, confianza y diferencias. Avisar por SSE. Detectar separadores decimales, filas de subtotal, partidas repetidas, ciclos y conceptos sin cuenta. Impedir publicación con diferencias sin resolver.
- [ ] Implementar `POST Obra/imports/:id/confirm` autorizado. Publicar de forma atómica las siete cuentas y la versión inicial aprobada, o una revisión del vigente si ya existe base. Una carga idéntica recupera su lote. Conservar procedencia por fila.

**Aceptación** · Una planilla de $20.000.000 con fila de total se publica por esa cifra exacta. Una fila equivocada se corrige antes de confirmar. Una dependencia circular bloquea el lote sin corromper el plan previo. El PDF y el XML de prueba conservan referencias al original.

### P06 · Mantener el plan con avances reales

**Depende de** P05 · **Responsable** oficina técnica · **Archivos** `api/planning/progress.ts`, `shared/planning/calendar.ts`, `web/planning/Gantt.tsx`, `web/budget/Accounts.tsx`.

- [ ] Permitir creación manual y edición de partidas y cuentas con historial. Registrar fecha de estado, cantidades ejecutadas, inicio y fin reales, duración restante, unidad, responsable y evidencia. Pedir validación si el avance retrocede o contradice una dependencia.
- [ ] Añadir días hábiles, feriados, excepciones y desfases fin a inicio. Rechazar dependencias que el motor aún no soporte al importar. Separar duración laboral del tiempo calendario de exposición. Configurar si el fijo se devenga todos los días o según calendario de costos.
- [ ] Mostrar variación contra base y versión anterior, bloqueos, responsable y fecha de última actualización. Permitir a jefatura solicitar corrección y a administración aprobar reprogramación preservando la base.

**Aceptación** · Mover una entrega de viernes a lunes consume tres días corridos con fijo diario continuo, aunque haya un solo día hábil de diferencia. Una partida terminada no cambia por una predicción. El ejemplo inicial mantiene todos sus resultados.

### P07 · UF y conciliación ERP de solo lectura

**Depende de** P02 · **Responsable** integraciones financieras · **Archivos** `api/finance/uf.ts`, `api/integrations/erp/provider.ts`, `api/integrations/erp/reconcile.ts`, `web/budget/Reconciliation.tsx`.

- [ ] En `external-sync` implementar `getRate(date): Promise<UfDailyRate | null>` con fuente oficial elegida y validada por la empresa, historial en PostgreSQL y caché Redis por fecha. Registrar origen, fecha de consulta y correcciones. No reemplazar silenciosamente una fecha faltante.
- [ ] Definir `ErpProvider.pull(projectRef, cursor): Promise<ErpBatch>` para órdenes, recepciones, facturas, anulaciones y notas de crédito. Implementar primero un adaptador de archivos de prueba y luego el proveedor del piloto entre Iconstruye, Softland, SAP o API genérica. Mapear empresa, obra, centro de costo, cuenta, moneda y documento externo.
- [ ] Importar a revisión con clave por origen, documento, línea y versión. Conciliar contra referencias de orden. Retener coincidencias ambiguas, mostrar discrepancias y actualizar el cursor solo tras persistir el lote. Mostrar última sincronización, corte y estado degradado. Permitir reintento manual.

**Aceptación** · Una orden por $1.000.000 y una factura asociada por $400.000 dejan $600.000 abiertos y $400.000 devengados. Reimportar no aumenta el gasto. Una caída a mitad no pierde filas. La ausencia de UF produce el comportamiento de la sección 3.

### P08 · Avisos, seguridad y vencimientos

**Depende de** P02 · **Responsable** coordinación · **Archivos** `api/omnichannel/rules.ts`, `api/omnichannel/delivery.ts`, `api/omnichannel/escalation.ts`, `web/settings/Notifications.tsx`.

- [ ] Crear `NotificationRule, Delivery, Acknowledgement`. Configurar por empresa y obra seguridad, materiales, ruta crítica, umbral financiero, compuertas, aprobaciones y resumen semanal. Definir roles, canal principal, alternativa, horario, SLA y escalamiento.
- [ ] Implementar `notify(ctx, intent): Promise<void>` con bandeja web, proveedor de prueba y cola adicional `outbound-delivery`. Distinguir pendiente, enviado, entregado, reconocido y fallido. Si se desconoce el resultado del envío, conciliar antes de reintentar cuando el proveedor lo permita.
- [ ] Usar `sla-escalation` con reloj inyectable. Verificar estado y destinatario al vencer, cancelar al recibir acuse o cierre. Mantener `hse-priority` con despacho independiente 24/7, intervención de HSE y vía alternativa acordada si el canal falla.

**Aceptación** · Un aviso normal respeta horario. Un peligro a medianoche se despacha aun con IA caída. Simular caída del canal primario, ausencia de acuse, escalamiento único y acuse tardío. Medir tiempo hasta despacho y reconocimiento por separado.

### P09 · WhatsApp aislado

**Depende de** P04, P08 · **Responsable** mensajería · **Archivos** `apps/worker-wa/src/provider.ts`, `apps/worker-wa/src/main.ts`, `api/omnichannel/whatsapp.ts`, `apps/backoffice/src/WhatsAppHealth.tsx`.

- [ ] Crear `WhatsAppProvider` con `sendMessage, sendMedia, onIncomingMessage`, adaptador de reproducción local y adaptador inicial `whatsapp-web.js`. Aislar navegador y sesión persistente por cuenta, proteger vinculación y comunicar ambos procesos exclusivamente mediante BullMQ. Usar colas de transporte dedicadas `wa-in` y `wa-out`.
- [ ] Mapear cuenta, chat y remitente verificado a una obra. En grupo permitido procesar solo mensajes pertinentes a la operación según reglas y consentimiento. Descartar conversaciones personales, limitar retención de tránsito y no publicar datos financieros en grupos. Un remitente desconocido no recibe contexto interno.
- [ ] Enviar texto o medio por D06 y P04. Admitir respuestas a una pregunta de seguimiento y consultas en privado con identidad vinculada, aplicando los permisos de la web. Exponer estado, última actividad y necesidad de revincular en backoffice.

**Aceptación** · Reproducir mensaje privado, grupo, audio duplicado y caída de sesión. Reiniciar el worker no interrumpe HTTP, QR ni Telegram. Con sesión ausente el aviso toma la alternativa de P08. Mantener la integración experimental fuera del despliegue comercial predeterminado.

### P10 · Telegram sobre el mismo flujo

**Depende de** P04, P08 · **Responsable** segundo canal · **Archivos** `api/omnichannel/telegram.ts`, `api/omnichannel/bindings.ts`, `web/settings/Channels.tsx`.

- [ ] Vincular usuario y chat con código de un uso iniciado en sesión web. Verificar autenticidad de la entrega, deduplicar por bot y actualización, resolver obra y exigir selección explícita si hay varias posibles.
- [ ] Traducir mensaje, voz, foto y respuesta a las interfaces de D06, P04 y P08. Incluir citas solo accesibles al receptor. Las aprobaciones se abren en sesión web autenticada. Revocar el vínculo al perder permiso.

**Aceptación** · El mismo texto por QR, Telegram y WhatsApp produce la misma propuesta 4M. Cada canal conserva su evidencia. Dos canales que describen el mismo incidente permiten vincularlo sin sumar dos demoras. Una actualización repetida no vuelve a notificar.

### P11 · Validar el piloto

**Depende de** P06, P07, P09, P10 · **Responsable** integración y contraparte de obra · **Archivos** `tests/e2e/P11.spec.ts`, `tests/fixtures/provider-replays/`, `apps/backoffice/src/PilotHealth.tsx`.

- [ ] Preparar un entorno de piloto separado de la demo, con TLS, secretos propios, respaldo probado, acceso restringido y registro de incidencias. Probar desde empresa vacía hasta cierre usando un presupuesto y Gantt autorizados, una conciliación ERP y un reporte de terreno. Repetir el caso con IA, ERP o mensajería interrumpidos. Validar aislamiento, exportación de folios, evidencia y corrección de errores.
- [ ] Registrar por proveedor si está simulado, probado en entorno de ensayo o verificado en la obra. Mantener desactivados los canales sin vinculación, permiso o evidencia suficiente. Exigir para piloto conectado al menos un canal real acordado y una consulta IA respaldada por fuentes.
- [ ] Acordar con gerencia, jefatura y terreno una semana de referencia y comparar con una semana de uso. Registrar tiempo administrativo, latencia reporte → revisión → decisión, porcentaje de restricciones con dueño, diferencias de conciliación y precisión de las alertas revisadas.

**Puerta de piloto** · Un responsable reproduce el cálculo y el origen de cada importe, un jefe corrige una clasificación y terreno confirma que el reporte llegó. Documentar incidencias y criterios de continuidad. Un ensayo con proveedores simulados valida integración local y queda identificado como tal.

## 7. Operación ampliada

### O01 · Plan semanal, restricciones 4M y cumplimiento

**Depende de** P11 · **Responsable** planificación · **Archivos** `api/planning/weekly.ts`, `api/planning/snapshots.ts`, `web/planning/WeeklyBoard.tsx`.

- [ ] Crear `WeeklyPlanTask, WeeklySnapshot`. Identificar semana por fecha local de inicio e intervalo, incluyendo el año. Preparar una vista de tres a seis semanas con partidas próximas, restricciones 4M, responsables, plazos y compuertas duras. Generar dossier previo a reunión con cambios respecto al corte anterior.
- [ ] Definir con la obra la convención inicial de DEBE como compromiso semanal congelado y HABER como ejecución verificada vinculada. Registrar día, turno, WBS, cantidad comprometida, ejecutada y responsable. Separar extras y motivos de incumplimiento.
- [ ] Implementar `closeWeek(ctx, weekStart): Promise<WeeklySnapshot>`. Calcular PAC como compromisos íntegramente cumplidos a tiempo sobre compromisos congelados, por 100. Guardar copia inmutable del corte, atraso, riesgo, estimaciones, fuentes y desviaciones.

**Aceptación** · De cuatro compromisos, tres cumplidos y un extra dan 75%. Sin compromisos se muestra «Sin base». Una corrección posterior no altera el corte original. Una tarea con compuerta activa no pasa a ejecutable.

### O02 · Acreditaciones y vencimientos laborales

**Depende de** P11 · **Responsable** personas y prevención · **Archivos** `api/workforce-docs/accreditations.ts`, `api/workforce-docs/expiry.ts`, `web/workforce/Accreditations.tsx`.

- [ ] Crear `WorkerAccreditation` con identificador protegido, tipo documental, emisión, vencimiento, evidencia y revisión. Reutilizar P03 y P04 para extraer información en `PENDING_REVIEW`. Limitar visibilidad a personal autorizado y ocultar datos sensibles en notificaciones.
- [ ] Evaluar vigencia con reloj local y ventana configurable. Emitir `VALID, EXPIRING_SOON, EXPIRED` y abrir restricción `MANO_DE_OBRA` cuando lo exija una regla. Vincular la renovación y exigir validación de HSE antes de liberar la compuerta.

**Aceptación** · Probar víspera, último día válido y día posterior al vencimiento, documento ilegible, renovación duplicada y lectura por un rol sin permiso. Un certificado detectado por OCR no libera automáticamente una tarea.

### O03 · Catálogo de maquinaria y flota

**Depende de** P11 · **Responsable** maquinaria · **Archivos** `api/machinery/catalog.ts`, `api/machinery/fleet.ts`, `apps/backoffice/src/MachineryCatalog.tsx`, `web/machinery/Fleet.tsx`.

- [ ] Crear `MachineryCatalog, ProjectMachine`. Separar catálogo maestro de plataforma, variante por empresa y configuración por equipo. Versionar los valores efectivos de propiedad o arriendo, cobro horario o mensual, tarifa, combustible incluido, consumo esperado, horómetro, odómetro o sin medidor, validador y orden ERP.
- [ ] Validar preguntas por disparador, hora local, destinatario, campo, condición permitida y evidencia requerida. Admitir reemplazos por equipo. Rechazar expresiones ejecutables y combinaciones sin unidad de cobro válida. Conectar la máquina a su punto QR.

**Aceptación** · Un camión pide odómetro, una excavadora pide horómetro y un equipo sin medidor omite lecturas. Un ajuste en Andes no modifica el catálogo de Litoral ni el historial de un equipo.

### O04 · Control diario de uso, combustible y costo

**Depende de** O03 · **Responsable** operación de equipos · **Archivos** `api/machinery/checkins.ts`, `api/machinery/billing.ts`, `web/machinery/DailyLogs.tsx`.

- [ ] Crear `MachineryDailyLog`. En `machinery-proactive-checkins` generar una pregunta por equipo, turno, fecha y campo. Sembrar inicio 08:00, cierre 18:00 con foto y combustible 18:15 al bodeguero cuando se cobre aparte. Correlacionar respuestas por mensaje o QR. Reutilizar avisos y escalamiento P08.
- [ ] Validar secuencia operador → bodeguero si corresponde → jefatura. Marcar lecturas decrecientes, duplicadas, consumos anómalos o evidencia pendiente. Distinguir horas, kilómetros y detenciones. No facturar kilómetros como horas.
- [ ] Calcular costo horario por horas aprobadas y combustible separado por litros y precio documentado. Registrar el cargo mensual una sola vez por período. Si se distribuye por día, ajustar redondeo al cierre. Conciliar con ERP por referencia y cuenta antes de reconocer gasto.

**Aceptación** · Ocho horas a $25.000 más 20 litros a $1.000 dan $220.000, o $200.000 con combustible incluido. Dos respuestas de cierre no duplican el cargo. La suma de asignaciones mensuales coincide con la cuota.

### O05 · Planos, incidencias y consultas técnicas

**Depende de** P11 · **Responsable** BIM · **Archivos** `api/integrations/aps/oauth.ts`, `api/integrations/aps/sync.ts`, `web/bim/References.tsx`.

- [ ] Implementar el conector Autodesk BIM 360 / ACC mediante APS OAuth de tres partes, alcances mínimos de lectura, tokens protegidos y vínculo explícito con una obra. Verificar capacidades del proyecto conectado para planos, Issues y RFI. Mostrar si algún recurso no está disponible.
- [ ] Sincronizar manualmente y por `external-sync` con paginación, cursor y clave externa por versión. Asociar láminas vigentes a WBS. Una incidencia bloqueante propone restricción `METODO` con vínculo, revisión y responsable. El coordinador BIM valida la asociación.
- [ ] Ante una revisión nueva, marcar el plano sustituido, conservar la evidencia histórica y avisar a tareas afectadas. Revocar acceso al desconectar y mostrar antigüedad del último corte permitido.

**Aceptación** · Dos sincronizaciones idénticas generan una sola referencia. Una lámina reemplazada sigue citada en su folio original. Un RFI cerrado requiere verificación interna para liberar una compuerta. Probar autorización vencida y proyecto sin permiso.

### O06 · Causas de incumplimiento y reunión semanal

**Depende de** O01, O02, O04, O05 · **Responsable** análisis de obra · **Archivos** `api/ai/root-cause.ts`, `api/planning/weekly-brief.ts`, `web/planning/WeeklyBrief.tsx`.

- [ ] Unir compromisos incumplidos con restricciones, eventos, acreditaciones, equipos y revisiones BIM. Generar hipótesis 4M con citas, alternativas, datos faltantes y próxima acción. Requerir que jefatura confirme, corrija o descarte una causa antes de incorporarla a estadísticas.
- [ ] Preparar resumen por obra y cartera con PAC, ruta crítica, antigüedad de bloqueos, cambios en exposición y seguimiento de decisiones. Enviar por P08 una vez por destinatario y corte. Los enlaces verifican permiso al abrir.

**Aceptación** · Un atraso con dos explicaciones se presenta como hipótesis hasta revisión. El mismo incidente no duplica el impacto en el resumen. Un receptor de una sola obra no recibe detalles de cartera.

## 8. Producción y operación continua

### R01 · Correo, Teams y radio

**Depende de** P11 · **Responsable** canales complementarios · **Archivos** `api/omnichannel/email.ts`, `api/omnichannel/teams.ts`, `api/omnichannel/radio-ptt.ts`.

- [ ] Implementar `EmailProvider` con SMTP o SES para salida y un adaptador de entrada autenticado, `TeamsProvider` y `RadioPttAdapter`. Validar identidad, especialidad, obra y referencia del mensaje original. Reutilizar D06, P03, P04 y P08.
- [ ] Preparar reproducciones de hilo de correo con citas duplicadas, respuesta en Teams y audio PTT incompleto. Una señal explícita de emergencia entra por la vía prioritaria sin esperar transcripción. Habilitar cada adaptador por separado.

**Aceptación** · Aplicar el mismo conjunto de pruebas de contrato a cada canal. Verificar identificación, deduplicación, permisos, evidencia, canal alternativo y comportamiento sin proveedor.

### R02 · Migración de WhatsApp a proveedor oficial

**Depende de** P11 · **Responsable** plataforma de mensajería · **Archivos** `apps/worker-wa/src/cloud-provider.ts`, `api/omnichannel/wa-webhook.ts`, `tests/fixtures/whatsapp/`.

- [ ] Implementar el contrato de P09 con Meta Cloud API o BSP elegido. Verificar en el entorno contratado capacidades de grupos, archivos, ventanas de envío y plantillas. Registrar incompatibilidades y acordar ruta privada, web o Telegram para los flujos que falten.
- [ ] Validar autenticidad de webhooks, separar cuentas y deduplicar por identificador del proveedor. Ensayar transición por empresa con un único emisor activo, drenaje de pendientes y reversión a un canal aprobado. Desactivar sesión experimental al completar el cambio.

**Aceptación** · Superar los mismos casos permitidos de P09 sin cambios de dominio ni frontend. Reproducir webhooks duplicados y caída durante transición sin doble envío. No declarar paridad de grupos sin comprobarla.

### R03 · Infraestructura, observabilidad y recuperación

**Depende de** P11 · **Responsable** operaciones · **Archivos** `infra/aws/`, `docker-compose.yml`, `api/observability/`, `apps/backoffice/src/Health.tsx`, `.github/workflows/ci.yml`.

- [ ] Completar Compose con PostgreSQL, Redis, MinIO, API, worker y ambas aplicaciones. Probar `docker compose up --build` con proveedores de ensayo. En CI levantar base limpia, migrar, sembrar, ejecutar pruebas por ficha y de navegador y compilar imágenes y frontends.
- [ ] Preparar infraestructura reproducible en AWS. Publicar los dos builds en orígenes y dominios separados con S3 y CloudFront. Ejecutar API y worker en servicios ECS Fargate independientes, PostgreSQL en RDS, Redis en ElastiCache y evidencias en S3 cifrado. Separar secretos y permisos por servicio y ambiente.
- [ ] Emitir logs estructurados con pino, `tenantId, projectId, correlationId` sin texto privado ni tokens. Instrumentar latencias, retraso de colas, reintentos, fallos, acuses HSE, última UF y ERP, estado de worker, cuota y costo IA. Exponer métricas operativas en backoffice con alertas accionables.
- [ ] Definir con el operador objetivos de disponibilidad, tiempo de recuperación y pérdida de datos tolerable. Ensayar restauración de PostgreSQL y archivos en entorno aislado, reconstrucción de pendientes desde outbox, rotación de secretos y despliegue con migraciones compatibles hacia atrás.

**Aceptación** · Simular pérdida de Redis, worker desconectado, IA degradada y recuperación desde copia. Medir tiempos, verificar integridad de folios, separación de empresas y ausencia de duplicados antes de habilitar tráfico.

### R04 · Prueba de salida y reversión

**Depende de** R03 · **Responsable** dirección técnica y jefatura de obra · **Archivos** `tests/e2e/R04.spec.ts`, `tests/load/site-events.ts`, `docs/runbooks/release.md`.

- [ ] Construir la matriz de funciones habilitadas, proveedores y permisos. Incluir como prerrequisitos R02 para WhatsApp oficial, R01 para canales complementarios y las fichas O01–O06 de los módulos seleccionados. Reproducir D11 y P11 en preproducción, verificar límites por empresa, pruebas de carga con el pico acordado y despacho HSE durante importaciones grandes. Revisar retención de datos y exportación de bitácora con los responsables del cliente.
- [ ] Ensayar publicación gradual por empresa, alarmas y reversión. Ante exposición de datos, duplicidad financiera o fallo de alertas críticas, detener el flujo afectado, preservar evidencias, activar el procedimiento alternativo y restaurar la última versión compatible.
- [ ] Entregar instrucciones de soporte, responsables de incidentes y resultados medidos. Validar con jefatura cómo consultar el historial y rectificar hechos. Tratar la compatibilidad formal con Libro de Obra Digital como requisito a verificar antes de ofrecerla.

**Puerta de salida** · El responsable puede reconstruir un cambio desde el reporte hasta el cierre, operar durante una caída y restaurar el servicio dentro de los objetivos aceptados. Las capacidades sin verificar permanecen inactivas.

## 9. Cómo decidir si Dextraba aporta valor

| Pregunta de negocio | Medición y fuente | Precaución |
| --- | --- | --- |
| ¿Se detecta antes un atraso? | Mediana y percentil 90 entre captura, recepción, confirmación y primera decisión. Eventos y folios por obra. | Separar demora por falta de señal del tiempo de gestión. |
| ¿Se actúa sobre lo importante? | Restricciones críticas con responsable y plazo, vencidas, tiempo de cierre y alertas confirmadas sobre revisadas. | Revisar también atrasos reales sin alerta previa. |
| ¿Disminuye la carga administrativa? | Minutos semanales dedicados a reunir avances y preparar la reunión, registrados por el mismo equipo antes y durante el piloto. | Comparar obras y semanas de actividad equivalente. |
| ¿Mejora la planificación? | PAC semanal y diferencia entre fecha pronosticada en cada corte y fecha de término real. | Preservar los cortes históricos y el calendario usado. |
| ¿Se protege la rentabilidad? | Comparar exposición sin acción, costo de medida aprobado, devengado conciliado y días reales extra al cierre. | Reportar por separado proyección, gasto comprobado y beneficio estimado frente al escenario sin acción. |

Al finalizar el piloto, gerencia y jefatura revisan estas medidas y priorizan la siguiente ficha según el problema observado. Para empezar, asignar **D01** a un integrador. Al aprobar los contratos y la semilla, repartir **D02, D03 y D07 en paralelo**.
