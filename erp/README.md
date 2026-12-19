# Cordillera ERP

Sistema ERP autónomo de abastecimiento, bodega y adquisiciones de obra para integración con Destraba mediante el contrato REST de Defontana Chile.

Incluye la empresa `ANDES`, el centro de negocio `CORD-01` (`Conjunto Cordillera`), la bodega `BOD-CORD` y dos edificios de siete pisos (`ED-N` y `ED-S`). Parte con tres artículos base (`SAN-WC-01`, `HER-TAL-01`, `MAT-FIERRO-A630`), tres proveedores, la `OC-412` por 20 WC (5 recibidos) y la unidad `WC-401` planificada en el piso 4 del Edificio Norte.

## Arranque

Desde esta carpeta, con Node.js 22 o posterior, ejecuta `npm start`. Para las pruebas ejecuta `npm test`. Usa solo la biblioteca estándar y persiste todos los cambios en `data/state.json`.

Con Docker Compose:

```sh
docker compose up --build -d --wait
```

La instancia Docker guarda el estado en el volumen `erp_data`. El puerto publicado se configura con `ERP_PORT` (`3910` por defecto). Abre [Cordillera ERP](http://127.0.0.1:3910/).

## Capacidades operativas en consola (`/console/*`)

- **Órdenes de Compra (OC):** emitir nuevas órdenes (`OC-413`, `OC-414`, …) con una o múltiples líneas, proveedor existente o nuevo y centro de negocio; recepcionar despachos parciales o totales con número de guía (sumando automáticamente al stock físico de `BOD-CORD`); cerrar (`CERRADO`), anular (`ANULADO`) o reabrir órdenes.
- **Bodega e Inventario (`BOD-CORD`) y Kardex:** dar de alta nuevos productos/SKUs, editar maestro y stock, eliminar artículos sin referencias activas y ejecutar movimientos de Kardex (`IN` ingreso, `OUT` salida a terreno, `ADJUST` conteo físico exacto, `RESERVE` reserva para partida y `UNRESERVE` liberación de reserva).
- **Proveedores y Unidades de Obra:** administrar el directorio de proveedores (cuya razón social se vincula con Contactos, WhatsApp y llamadas en Destraba) y planificar o quitar unidades `WC-*` por edificio y piso.
- **Control de disponibilidad e integración:** simular caída de `/api/PurchaseOrder/Get` (`HTTP 503`) o restaurar el conjunto de datos inicial en un clic.

## API de integración Defontana (`/api/*`)

| Ruta | Función |
| --- | --- |
| `/health` | Disponibilidad del proceso |
| `/api/auth` | Parámetros `Client`, `Company`, `User` y `Password`. Devuelve un token Bearer válido por 60 s con aislamiento de instantánea |
| `/api/sale/GetProducts` | Catálogo paginado (`pageNumber`, `itemsPerPage`) con `stock` físico y `totalReservedStock` en `BOD-CORD` |
| `/api/PurchaseOrder/List` | Listado paginado (`Page`, `ItemsPerPage`) de todas las órdenes emitidas y su estado vigente |
| `/api/PurchaseOrder/Get?Number=<N>&Series=OC` | Detalle de proveedor, centro de negocio y líneas con cantidad pedida y recibida |
| `/api/Construction/Units?businessCenterId=CORD-01` | Unidades planificadas por edificio, piso, código y SKU |

Credenciales por defecto: `destraba-demo`, `ANDES`, `simulator` y `fixture-only` (configurables con `ERP_CLIENT`, `ERP_USER` y `ERP_PASSWORD`).
