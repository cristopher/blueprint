# Del faltante al cierre verificado

La pregunta de jefatura es qué sigue en riesgo y quién debe actuar. En **Trabas y Decisiones** se revisa el faltante y se autoriza su gestión. **Planificación → Gantt y presupuesto → Seguimiento** reúne la fecha comprometida, los movimientos aplicados y el respaldo del cierre.

## Qué cambia en cada paso

| Hecho | Efecto en la obra | Quién lo registra |
| --- | --- | --- |
| Revisión del Excel o CSV | Consulta las existencias sin publicar ni iniciar gestiones. Si falta la demanda, la unidad o la coincidencia de catálogo, identifica la partida sin verificar. | Usuario con escritura en la obra |
| Publicación semanal | Guarda la versión y conserva la Gantt publicada. Una carga repetida actualiza el caso activo de la misma obra, fuente, WBS semanal, material, inicio, frente y turno. Si el catálogo identifica el mismo SKU, alternar entre el nombre y el código conserva el caso. | Usuario con escritura en la obra |
| Autorización de despacho | Confirma el faltante y crea una tarea de Adquisiciones. Mantiene las cantidades y el riesgo. | Administración de obra |
| Decisión económica aprobada | Registra el costo y la recuperación prevista, con folio y tarea. Incluso si recupera todos los días, se debe verificar la ejecución. | Administración de obra |
| Compromiso | Guarda el respaldo del proveedor y la fecha prometida. El material sigue pendiente. | Adquisiciones o administración de obra |
| Recepción local | Registra la cantidad y aplica el ingreso una vez por orden de necesidad. Una recepción parcial deja visible el saldo. Elegir una OC requiere guía y rebaja su saldo local. | Bodega, administración de constructora o gerencia de operaciones |
| Cobertura | Al cubrir la demanda deja de computarse la demora del material. Se mantienen costos aprobados. Una traba sin tareas ni bloqueo de seguridad puede cerrarse por existencias. | Bodega local o comprobación en la siguiente carga del ERP |
| Cumplimiento | Registra comprobante, autor y hora. Una tarea de abastecimiento exige cobertura completa. | Rol responsable o administración de obra |
| Verificación | Registra el resultado de la revisión, autor y hora. La traba cierra al verificar todas sus tareas y despejar las urgencias vinculadas. | Jefatura o administración de obra |

Cada ingreso tiene una clave de reintento. Reutilizarla con datos distintos produce un conflicto. Una guía ya registrada para el mismo material de la obra se rechaza incluso con otra clave. Si se registran varios artículos en una guía, se hace una entrada por material. Los folios y cantidades aplicados se pueden consultar en la tarea.

El ERP conectado es de lectura. Una entrada local queda pendiente de conciliación y no se suma a la existencia que entrega el proveedor. La carga siguiente comprueba la demanda con su saldo actualizado. Esta consulta no certifica que el ERP haya registrado una guía específica.

## Plazo e impacto económico

La columna opcional `atraso_dias` acepta enteros de 0 a 365. Un cero explícito es válido. Con el plazo en blanco o sin una partida vigente, el impacto queda pendiente y la traba no cumple umbrales monetarios por un importe supuesto. Usa `gantt_ref` para vincular una WBS semanal distinta o registra el vínculo manualmente con su fundamento.

La proyección usa el costo diario de la versión publicada. El impacto marginal indica cuánto bajaría el atraso de entrega si se eliminara solo esa traba, descontando las holguras. Dos trabas que empatan en el mismo límite pueden tener impacto marginal cero y seguir atrasando la obra en conjunto. El total se calcula sobre la red completa.

## Seguridad y comunicaciones

Una urgencia HSE vinculada impide liberar la partida y aprobar medidas, descartar la traba o verificar su cierre. También impide reemplazar un plan completo que podría eliminar el vínculo. Acusar recibo conserva el bloqueo. Se requiere una resolución fundamentada por Prevención o administración de obra y, en Lookahead, la liberación técnica de la restricción. Una nueva urgencia vuelve a bloquearla. Un reporte sin partida asociada permite seguimiento sin inferir un frente.

Al publicar, los avisos quedan desactivados por defecto. Para activarlos, administración de obra revisa los destinatarios directos, los modos de llamada o WhatsApp y las reglas aplicables antes de autorizar la carga. Una regla puede resolver destinatarios adicionales al ejecutarse. Una reimportación de la misma traba activa ya gestionada omite el reenvío.

Los avisos por decisión económica siguen las reglas de notificación de decisiones. La aprobación guarda un aviso único en la misma transacción. Tras un reinicio, la API recupera los pendientes. Si la entrega real quedó incierta, el estado `REVIEW` requiere revisar el proveedor antes de repetir la comunicación.

## Integración y actualización

Las rutas llevan el prefijo `/api/v1` y la sesión de la persona que opera.

| Ruta | Entrada |
| --- | --- |
| `POST /planning/weekly/review` | Formulario con `projectId` y `file` |
| `GET /planning/weekly/recipients?projectId=…` | Reglas y destinatarios aplicables |
| `POST /planning/weekly/upload` | Formulario de revisión con `autoDispatch` opcional |
| `POST /planning/weekly/alerts/:id/action` | `action` y, si el saldo cambió, `expectedShortageQty` revisado |
| `POST /planning/projects/:projectId/constraints/:id/estimate` | `wbsCode`, `slipDays`, `evidence`, `expectedUpdatedAt` |
| `POST /projects/:projectId/material-receipts` | `material`, `quantity`, `idempotencyKey` y, para imputar a una OC, `purchaseOrderId` y `guide` |
| `POST /planning/projects/:projectId/tasks/:id` | `action` con valor `commit`, `complete` o `verify`, más `evidence`. Para comprometer se agrega `promisedDate` en formato AAAA-MM-DD. |

Aplica las migraciones del repositorio antes de iniciar la nueva API. La revisión `0013_histories` conserva cargas, llamadas y avisos de decisión en PostgreSQL. El inicio puede importar los JSON anteriores disponibles. Los registros ya descartados de esos archivos no se pueden reconstruir con esta importación. La revisión `0014_supply_lifecycle` vincula tareas con decisiones previas y marca para revisión los atrasos automáticos de faltantes abiertos. Los cierres históricos sin una relación comprobable entre tarea y traba requieren revisión individual.

[Instrucciones de QA y pruebas reproducibles](../qa/README.md) · [Recorrido de Cordillera](../README.md)
