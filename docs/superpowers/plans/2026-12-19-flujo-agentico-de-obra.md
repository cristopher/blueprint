# Plan de implementación del seguimiento agéntico de obra

> **Estado** · Solo planificación. La implementación, los ensayos y los contactos reales quedan pendientes. Para ejecutar por tareas, usar `superpowers:subagent-driven-development` o `superpowers:executing-plans`. Marcar cada casilla cuando exista evidencia.

**Objetivo** · Que Dextraba detecte un faltante, coordine a terreno, bodega y proveedor, consiga un compromiso verificable y acompañe la entrega hasta el cierre por jefatura, incluso si nadie tiene la web abierta.

**Arquitectura** · Extender las automatizaciones y el seguimiento semanal de NestJS. PostgreSQL conservará el caso, los intentos y el próximo paso. El agente conversará y extraerá evidencia. El servidor decidirá a quién contactar, cuándo detenerse y qué cambios están autorizados.

**Tecnología** · TypeScript, NestJS, Prisma, PostgreSQL, BullMQ y Redis para WhatsApp, Twilio Voice, OpenAI Live, React, Vite, node:test y Playwright.

**Referencias** · [Plan del producto](../../../PLAN.md) · [Ciclo de abastecimiento](../../seguimiento-de-obra.md) · [Canales y ensayo de voz](../../referencia-tecnica.md) · [Pruebas de integración](../../../qa/README.md).

## Recorrido que debe funcionar

Usar una **copia aislada** de Cordillera, con la [planilla de sanitarios](../../ejemplos/sanitarios-cordillera.csv) y fechas de prueba vigentes. La partida SEM-01 del cuarto piso necesita 20 WC. Hay 5 en bodega y la OC-412 tiene 15 pendientes. La autorización para consultar al proveedor permite pedir una fecha, cantidad y horario. Cualquier compra, gasto adicional o modificación del plan conserva la aprobación humana correspondiente.

| Momento | Trabajo del agente | Evidencia que permite avanzar |
| --- | --- | --- |
| 1. Anticipar | Cruzar la semana con existencias y OC. Asociar un reporte de Cristopher al mismo faltante si coinciden obra, frente y material. | Un caso abierto por las 15 unidades, con referencia a la partida y a la OC. |
| 2. Comprobar | Pedir a Pancho que contraste el stock físico y las guías pendientes. Si ya se cubrió la necesidad, cancelar el contacto pendiente. | Respuesta de bodega o movimiento registrado. Una discrepancia sin respaldo pasa a revisión. |
| 3. Coordinar | Consultar a Miguel por el saldo vigente. Si faltan datos, pedirlos durante la misma conversación. | Fecha, franja horaria, cantidad y respuesta textual atribuible al proveedor, o un motivo concreto de escalamiento. |
| 4. Decidir | Enviar a Claudio un resumen con pendiente, compromiso, riesgo, responsable y próxima acción. Preparar la tarea de Adquisiciones. | Jefatura puede revisar el caso. El rol autorizado valida la gestión y el compromiso con su respaldo. |
| 5. Seguir | Vigilar el vencimiento y los ingresos. Si llegan 6 unidades quedan 9. Si venció el plazo, informar una vez a jefatura con el saldo actualizado. | Dos guías distintas por 6 y 9 completan el saldo. Cada guía se aplica una sola vez. |
| 6. Verificar | Reunir comprobantes, pedir verificación y comunicar a Cristopher el resultado que corresponda. | Tarea cumplida y verificada, sin otros pendientes ni bloqueos de seguridad vinculados. No emitir una orden automática de inicio de faena. |

**Resultado esperado** · En cada paso se puede contestar qué falta, quién lo está resolviendo, cuándo vence y qué evidencia existe. Si el agente se detiene, la bandeja muestra el motivo y el responsable. El ciclo continúa con otros casos independientes.

## Restricciones generales

- La vigilancia se habilita expresamente por obra y regla. Las reglas existentes conservan su comportamiento. Revisar una planilla, publicar sin avisos o simular una regla nunca inicia comunicaciones reales.
- Cada acción usa empresa, obra, actor vigente, destinatario inequívoco y modo de transporte autorizado. Revalidarlos antes de cada efecto. Respetar horarios de obra, feriados, preferencias de canal y pausas.
- Distinguir mensaje en cola, envío aceptado, respuesta recibida, compromiso validado, recepción y cierre. Un compromiso no aumenta existencias. El ERP conectado sigue siendo de lectura.
- El piloto usa datos ficticios y una lista cerrada de participantes. Guardar números completos, identificadores del proveedor, transcripciones y secretos solo en sistemas privados con acceso restringido. Evitar incorporarlos al repositorio, a los datos de ejemplo o a capturas públicas.
- Las frecuencias y límites que siguen son propuestas iniciales. La vigilancia continua no implica llamadas recurrentes a una persona.

## Cinco riesgos que deben probarse

| Riesgo | Conducta exigida | Tarea |
| --- | --- | --- |
| El evento y dos procesos detectan simultáneamente la misma OC | Una sola gestión y un solo intento por canal y etapa, incluso tras reiniciar | 2 |
| El contacto está duplicado, cambia de obra o desactiva el canal | Frenar el envío y mostrar qué debe corregirse | 1 y 3 |
| Twilio devuelve `completed` pero solo habló el asistente | Conservar el intento sin inferir una promesa ni remarcar | 4 |
| Llega material mientras se espera una respuesta o vence el plazo | Recalcular el saldo y descartar acciones desactualizadas | 5 |
| Aparece una urgencia de seguridad durante la coordinación | Preservar el reporte y bloquear la liberación hasta la resolución autorizada | 3 y 5 |

## Punto de partida del repositorio

La revisión incluye cambios locales aún en desarrollo. Al comenzar la implementación, contrastar la rama de trabajo con el código integrado y confirmar la disponibilidad de las migraciones de historial y seguimiento. Las rutas propuestas parten de la raíz del repositorio.

- `AutomationsService.processDueWork()` despierta cada 15 segundos para atender ejecuciones diferidas y gestiones en espera. Falta descubrir de forma periódica las órdenes abiertas que requieren atención. El índice de la migración `0005` solo protege gestiones activas por regla y entidad.
- La carga semanal ya deduplica demandas y emite `WEEKLY_PLAN_SHORTAGE` al publicar con avisos. El contacto de una restricción semanal puede resolverse solo por especialidad aunque exista una OC identificada.
- WhatsApp ya correlaciona respuestas mediante teléfono, obra y código de intento. La vía de voz inicia la llamada, pero pierde su identificador al devolver el resultado a la misión. El historial de voz permite hacer esa conciliación.
- `FollowUpService` y `supply-lifecycle.ts` ya separan compromiso, recepción, cumplimiento y verificación. La tarea genérica que crea una misión al terminar puede quedar separada de la traba. Vincular una tarea prematura también altera cómo el sistema interpreta la cobertura. Reutilizar la tarea autorizada.

## 1. Definir participantes, permisos y vista previa

**Archivos** · `back/packages/database/prisma/schema.prisma`, `back/packages/shared/src/index.ts`, `back/api/src/ai/assistant-catalog.json`, `back/api/src/contacts/contacts.service.ts`, `back/api/src/automations/automations.service.ts`, `front/src/lib/api.ts` y `back/test/automations-and-contacts.test.cjs`.

| Participante del ensayo | Función | Identidad propuesta | Canal previsto |
| --- | --- | --- | --- |
| Cristopher · ••7258 | Obrero que informa la necesidad y recibe el estado del frente | Nuevo cargo `FIELD_WORKER` | WhatsApp individual |
| Pancho · ••3526 | Bodeguero que confirma existencias y registra las guías | `WAREHOUSE_KEEPER` | WhatsApp individual y bodega web |
| Miguel · ••0816 | Proveedor de insumos vinculado explícitamente a la OC del ensayo | Contacto externo `SUPPLIER` | Una llamada de voz |
| Claudio · ••0787 | Jefe de proyecto que recibe el resultado y verifica | `SITE_CHIEF` como equivalencia propuesta | WhatsApp individual y seguimiento web |

- [ ] Añadir pruebas de resolución por OC con dos contactos de igual especialidad, dos personas del mismo cargo, número compartido, teléfono inválido y persona de otra constructora. Ejecutar `cd back && npm test` y verificar que los casos nuevos detectan la selección incorrecta.
- [ ] Crear la siguiente migración disponible para `FIELD_WORKER` y añadir el cargo a los catálogos. Conservar los permisos de bodega, publicación y aprobación. Asignar el ensayo a una cuenta privada con `SITE_ADMIN` para las acciones administrativas. El cargo de Claudio no concede por sí solo ese permiso.
- [ ] Hacer que `buildWorkingItems()` propague proveedor, OC y SKU de la demanda local o del ERP. En `resolveActionRecipient()` exigir coincidencia única o persona elegida expresamente. Si la OC ya identifica una empresa, impedir la sustitución por otra que venda ese material.
- [ ] Ampliar la vista previa con rol, nombre, teléfono enmascarado, canal, modo y motivo de exclusión. Repetir las pruebas. Debe haber cero envíos y cero escrituras de stock en la vista previa.
- [ ] Registrar la entrega como `feat(contacts): resolve supply participants by project and order`.

## 2. Detectar trabajo continuamente y reservarlo una sola vez

**Archivos** · Crear `back/api/src/automations/supply-monitor.ts`, una migración aditiva y `back/test/supply-monitor.test.cjs`. Modificar el esquema Prisma, `back/packages/shared/src/automations/types.ts`, `back/api/src/automations/automations.service.ts` y `back/api/src/planning/weekly-planning.service.ts`.

- [ ] Escribir primero la prueba de concurrencia con reloj controlado. El evento semanal, dos escaneos y un reinicio sobre la misma OC deben producir un caso. La reimportación, la pausa y la reactivación no deben repetir la llamada. Comprobar el fallo inicial con `cd back && npm test`.
- [ ] Añadir a la regla `continuous` desactivado por defecto, actor de activación, modos autorizados y `nextScanAt`. Permitirlo para una obra concreta con `PO_DELAYED_OR_NO_DISPATCH` o `WEEKLY_PLAN_SHORTAGE`. Reservar la configuración a administración de obra, administración de empresa u operaciones. Mostrar el alcance de las órdenes existentes antes de activar.
- [ ] Implementar `scanDueSupply(now: Date): Promise<void>` desde el temporizador existente. Proponer una revisión por minuto, por lotes de 25 y con relevo entre obras. Los eventos abren el caso de inmediato. El escaneo recupera lo pendiente tras reinicios. Las cargas silenciosas permanecen excluidas del disparador semanal.
- [ ] Implementar `claimSupplyStep(scope, caseKey, stage, channel): Promise<boolean>` con reserva única en PostgreSQL antes del efecto. Identificar el caso por empresa, obra, OC y SKU, o por demanda si no hay OC. Consolidar las partidas de la misma orden sin sumar dos veces el saldo. Guardar las reglas de origen y el ID del caso en cada ejecución. Una nueva demanda tras el cierre requiere un episodio distinto y verificable.
- [ ] Definir una transición por hecho verificable. El caso pasa por `CHECK_STOCK → CONTACT_SUPPLIER → VALIDATE_COMMITMENT → TRACK_RECEIPT → VERIFY → CLOSED`. Cada etapa conserva su plazo y responsable. Un estado `REVIEW` exige evidencia para reanudar la etapa interrumpida. Una cancelación invalida los efectos pendientes. Mantener separados el estado de coordinación, el de cada intento y el de inventario.
- [ ] Guardar el siguiente paso, plazo y estado de la reserva. Si el proveedor pudo aceptar una solicitud interrumpida, pasar a `REVIEW`. Recuperar automáticamente solo pasos pendientes sin envío previo. Al cambiar el modo de simulación a real, exigir una nueva activación explícita.
- [ ] Ejecutar `cd back && npm test`. Exigir cero efectos al pausar, fuera de horario o tras perder permisos, y un único intento al abrir la ventana. Registrar `feat(automations): schedule and deduplicate supply coordination`.

## 3. Vincular a terreno y bodega sin crear conversaciones repetidas

**Archivos** · `back/api/src/whatsapp/whatsapp.service.ts`, `back/api/src/automations/automations.service.ts`, `back/api/src/omnichannel/notification-dispatcher.service.ts`, `back/packages/shared/src/automations/catalog.ts` y `back/test/whatsapp.test.cjs`.

- [ ] Probar primero un reporte repetido, una respuesta con código ajeno, una respuesta de grupo, un cambio de teléfono y una respuesta de bodega que menciona un accidente. Ejecutar `cd back && npm test` para comprobar el fallo inicial.
- [ ] Crear una plantilla pausada de coordinación de faltantes. Enlazar el reporte de Cristopher con la demanda si hay coincidencia única. Si falta la partida o el material, pedir aclaración sin contactar a un proveedor por inferencia.
- [ ] Enviar a Pancho una consulta de stock con la referencia de intento existente. Unificarla con el aviso semanal si coinciden destinatario y finalidad. Aceptar únicamente el retorno del chat individual, obra, remitente y referencia esperados. Consumir el resultado de `handleInboundWhatsappReply()` para que esa respuesta no active otra cadena de avisos. Conservar siempre la detección de seguridad.
- [ ] Reconsultar existencias y OC. Si hay una guía sin ingresar, solicitar el registro a bodega. Si se confirma el faltante, continuar con el proveedor. Si no hay respuesta, proponer 15 minutos hábiles antes de escalar a jefatura. No modificar inventario a partir de texto libre.
- [ ] Repetir `cd back && npm test` y verificar una única consulta y la conservación de la alerta de seguridad. Registrar `feat(whatsapp): correlate supply replies with warehouse checks`.

## 4. Convertir la llamada en evidencia de despacho

**Archivos** · Crear `back/api/src/automations/voice-result.ts` y `back/test/dispatch-commitment.test.cjs`. Modificar `back/api/src/automations/automations.service.ts`, `back/api/src/automations/automations.controller.ts`, `back/api/src/voice/voice.service.ts`, `back/api/src/voice/voice-realtime.bridge.ts` y `back/api/src/omnichannel/role-simulator.service.ts`.

- [ ] Añadir pruebas con eventos de voz sintéticos y reloj de Santiago. Cubrir devolución duplicada, fin de llamada antes del último fragmento, buzón, silencio, llamada ocupada, fecha imposible, negativa, respuesta condicional y «mañana te confirmo». Ejecutar `cd back && npm test` y confirmar el fallo inicial.
- [ ] Pasar a `createOutboundCall()` un `requestId` estable por intento. Conservar `call.id` en `MissionAttempt.providerJobId` y marcar el intento real `PENDING`. Conciliar con el historial por empresa, obra, actor, destino, dirección saliente y transporte real. Conservar la validación de firmas. Bloquear el avance manual mientras la llamada esté abierta.
- [ ] Para la prueba con llave, añadir `POST /api/v1/automations/missions/:id/trial-call` para administración de empresa. Aceptar `X-Voice-Trial-Key` solo en memoria. Resolver el destino desde la misión en espera de autorización, sin admitir un teléfono en el cuerpo. Reutilizar la reserva de voz existente y el mismo procesamiento de resultados. Probar que la clave incorrecta, otro destinatario y la repetición tras reiniciar producen cero llamadas adicionales. El temporizador nunca debe poder utilizar la llave.
- [ ] Implementar `reconcileVoice(mission, attempt, now)` en el ciclo existente. Esperar el cierre del flujo de audio o un margen de 20 segundos después del evento terminal. Si en 15 minutos no hay resultado fiable, dejarlo en revisión. Procesar una sola vez incluso con dos réplicas. Usar únicamente los turnos del interlocutor como evidencia.
- [ ] Pedir cantidad, fecha y franja horaria, distinguir salida de planta de llegada a obra y repetir el acuerdo para validarlo. Conservar texto original, fecha ISO, hora local, cantidad, unidad y referencia del intento. Resolver «mañana» desde el día local de la respuesta. Si la cantidad es parcial, exponer el remanente. Ninguna inferencia del modelo suple un dato ausente.
- [ ] En operación normal, pasar al siguiente canal autorizado ante falta de respuesta inequívoca. Si el resultado es incierto o se solicita no volver a contactar, detener el envío y dejar una tarea de revisión. En el ensayo real, desactivar cualquier segundo contacto con Miguel.
- [ ] Verificar con `cd back && npm test` que «Confirmo que llegan 15 unidades mañana entre las 9 y las 11» aporta evidencia, «puede que lleguen» no logra el objetivo y ningún audio del asistente cuenta como confirmación. Registrar `feat(voice): reconcile supplier calls with mission evidence`.

## 5. Llevar el resultado al seguimiento y al cierre

**Archivos** · `back/api/src/automations/automations.service.ts`, `back/api/src/planning/follow-up.service.ts`, `back/api/src/planning/supply-lifecycle.ts`, `back/api/src/planning/weekly-planning.service.ts`, `back/api/src/projects/warehouse.service.ts`, `back/api/src/governance/hse-gates.ts` y `qa/lifecycle.mjs`.

- [ ] Extender primero el caso de recepción parcial en `qa/lifecycle.mjs`. Probar la misma guía dos veces, entrega completa antes de la respuesta, vencimiento del compromiso, cambio de saldo y bloqueo de seguridad entre cumplimiento y verificación. Comprobar el fallo inicial con `sh qa/regression.sh`.
- [ ] Asociar la misión con la restricción y guardar la propuesta de compromiso. Antes de autorizar, mostrarla en la alerta. Después, reutilizar la tarea de Adquisiciones ligada a la traba. Evitar crear otra tarea genérica al lograr el objetivo. Exigir respaldo para aceptar o corregir la propuesta mediante `FollowUpService.act()` con `commit`.
- [ ] Incorporar `notifyChief` opcional y desactivado por defecto. Registrar el aviso de resultado o escalamiento en la misma transacción que el resultado de misión. Entregarlo con reserva única, horario, modo y destinatario revalidados. Mostrar el acuse real o la falta de confirmación. Si el envío falla, conservar el caso en la bandeja de Claudio.
- [ ] Calcular atrasos desde la fecha prometida y el vencimiento local de la tarea, evitando usar su antigüedad como mora. Informar una vez por vencimiento. Releer el saldo antes de cada contacto. Ante una recepción parcial, conservar el pendiente y la promesa original. Ante cobertura, cancelar recordatorios de compra y pasar a verificación.
- [ ] Reutilizar `commit → complete → verify` y los bloqueos de seguridad del proyecto. Mantener la recepción parcial y el cierre bajo permisos existentes. Comunicar a terreno el estado verificado. Dejar el ERP en lectura y no sumarle recepciones locales.
- [ ] Ejecutar `sh qa/regression.sh`. Exigir la secuencia de faltantes `15 → 9 → 0`, una tarea autorizada, un cierre y ningún cierre anticipado. Registrar `feat(planning): link supplier commitments to verified receipts`.

## 6. Dar control y visibilidad al equipo

**Archivos** · `front/src/components/AutomationsPanel.tsx`, `front/src/components/WeeklyPlanPanel.tsx`, `front/src/planning/FollowUp.tsx`, `front/src/lib/api.ts`, `back/api/src/automations/automations.controller.ts`, `qa/automation-editor.mjs` y `qa/weekly-browser.mjs`.

- [ ] Escribir primero pruebas de navegador para activar, simular, pausar y reabrir una gestión tras recargar a 390 y 1440 píxeles. Verificar con `sh qa/regression.sh` que falta el control de seguimiento.
- [ ] Exponer los modos por canal en `GET /api/v1/automations/catalog`. Mostrar la obra, las coincidencias actuales, el horario, el remitente enmascarado y el efecto de activar la regla. Deshabilitar la ejecución manual en vivo de una regla continua para impedir duplicaciones. Mantener disponible la simulación.
- [ ] Mostrar en Seguimiento una cronología que se actualice con `mission_updated` y vuelva a consultar al reconectar. Incluir saldo, última evidencia, responsable, próximo intento, razón de bloqueo y folio. Distinguir una llamada en curso de una respuesta confirmada. Ofrecer pausa, cancelación y revisión con motivo.
- [ ] Ejecutar `cd front && npm test && npm run build` y, desde la raíz, `sh qa/regression.sh`. Verificar acciones por rol, lectura en móvil y ausencia de información de otras obras. Registrar `feat(web): expose supply coordination and review controls`.

## 7. Probar el recorrido completo sin contactar a nadie

**Archivos** · Crear `qa/continuous-supply.mjs` y `qa/continuous-supply-browser.mjs`. Integrar en `qa/regression.sh`, `qa/regression-browser.mjs` y `qa/README.md`.

- [ ] Preparar una base temporal propia con `qa/compose.yaml`, red interna y proveedores simulados. Usar números ficticios, cuentas independientes y un reloj controlable. Rechazar la ejecución si detecta credenciales reales o un worker ajeno a QA.
- [ ] Ejecutar el flujo desde la carga hasta el aviso final. Inyectar la respuesta de voz por el mismo camino de historial y conciliación del transporte real. Probar también el camino de respuestas WhatsApp con su código. Un resultado directo del simulador por sí solo no cubre esta integración.
- [ ] Repetir con el navegador cerrado, un reinicio en plena llamada, dos trabajadores simultáneos, contacto revocado, proveedor que no responde, feriado y recepción anticipada. Comprobar que otro caso sigue avanzando si uno queda detenido.
- [ ] Ejecutar desde la raíz los tres comandos siguientes. Guardar revisión del código, resultados, tiempos e identificadores de casos ficticios, sin datos personales.

```sh
(cd back && npm test)
(cd front && npm test && npm run build)
sh qa/regression.sh
```

- [ ] Exigir cero pruebas fallidas, cero comunicaciones al exterior, cero intentos duplicados y trazabilidad de cada transición. Comprobar la pausa y la recuperación tras reinicio. Registrar `test(qa): rehearse continuous supply coordination end to end`.

## 8. Ensayo real posterior a la implementación

**Condición de inicio** · Las siete entregas anteriores están verificadas en la misma versión candidata. Hay un caso ficticio aislado, una franja de prueba acordada y canales habilitados para los destinatarios previstos. Hasta entonces la llamada permanece pendiente, sin programación automática.

**Preparación de los canales**

- [ ] Comprobar el emisor de WhatsApp. En la revisión inicial coincidía con el teléfono de Miguel. Confirmar que corresponde a la cuenta de trabajo autorizada para escribir al equipo o vincular la adecuada. La demo restringe los envíos reales. Usar un entorno privado autorizado y mantener intactas las restricciones.
- [ ] Verificar la configuración de Twilio, la firma de los callbacks, el WebSocket público y el acceso al modelo. Al revisar el entorno local faltaba `TWILIO_AUTH_TOKEN`. La disponibilidad de una llave de ensayo sin consumir sigue sin verificarse. Usar una sesión autorizada y consultar `GET /api/v1/voice/status` sin registrar secretos. Consultar también la reserva persistida al determinar `canCall` para reconocer un intento anterior a un reinicio.
- [ ] Pasar por la misma ruta de misión que se verificó en QA. Limitar la voz al número validado de Miguel, una reserva por intento y un máximo de tres minutos. Para el ensayo con llave, transmitirla solo en el encabezado privado admitido y conservar la reserva persistente. Si la llave ya se usó, detener el ensayo.
- [ ] Revisar los cuatro destinos contra la lista privada del usuario. Excluir cuentas de ejemplo, terceros, grupos, correo, reglas paralelas y llamadas de respaldo. La simulación de la ejecución debe mostrar los destinatarios previstos y **una sola llamada**.

**Guion propuesto**

| Orden | Interacción |
| --- | --- |
| 1 | Cristopher recibe la invitación individual a reportar un faltante ficticio en el cuarto piso. Debe quedar un único caso asociado a SEM-01. |
| 2 | Pancho recibe la consulta sobre las 5 unidades disponibles. Puede corregir el dato. Si ya hay cobertura, se cancela la llamada. |
| 3 | Con el faltante vigente, el agente llama a Miguel. «Hola, Miguel. Soy el asistente de IA de Dextraba. Es una prueba de coordinación de obra y no genera un pedido real. ¿Podemos simular la entrega de 15 WC? ¿Cuántos podrían llegar y en qué fecha y horario?» Esperar su respuesta, confirmar lo entendido y despedirse. |
| 4 | Claudio recibe el resultado real del ensayo, incluida cualquier falta de respuesta. Las recepciones y la verificación se prueban únicamente en la copia aislada. Cristopher recibe el estado final del ejercicio. |

**Criterio de éxito** · Un identificador de llamada, audio en ambos sentidos, respuesta de Miguel asociada a su misión y un resumen fiel para Claudio. Si no contesta o falta evidencia, registrar el resultado exacto y escalar sin repetir la llamada. La coordinación de los cuatro roles solo se acredita con los acuses y respuestas correspondientes.

**Cierre y reversión** · Pausar la regla de ensayo, cancelar sus pendientes, retirar la autorización temporal y revisar que no quede ningún envío programado. Conservar evidencia privada y publicar únicamente un resumen anonimizado. Si se detecta un destinatario incorrecto, un duplicado o un cambio de modo, detener el circuito afectado y revisar el historial antes de autorizar cualquier nueva acción.
