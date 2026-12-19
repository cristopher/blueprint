# Cordillera ERP

Aplicación independiente para pruebas locales de abastecimiento de obra. Incluye una empresa, dos edificios de siete pisos, tres artículos y una orden de compra de 20 WC. El simulador parte con cinco unidades recibidas y un WC planificado en el piso 4 del Edificio Norte.

## Arranque

Desde esta carpeta, con Node.js 22 o posterior, ejecuta `npm start`. Para las pruebas ejecuta `npm test`. Usa solo la biblioteca estándar y guarda los datos en `data/state.json`.

También puedes ejecutar `docker compose up --build -d --wait` desde esta carpeta. La instancia Docker guarda el estado en el volumen `erp_data`. Puedes detenerla con `docker compose stop` y volver a iniciarla con `docker compose start`. El puerto publicado se configura con `ERP_PORT` y vale 3910 por defecto.

Abre [Cordillera ERP](http://127.0.0.1:3910/). La consola de administración está pensada para una máquina local y una red Docker de confianza. Funciona sin inicio de sesión. No la expongas a internet ni uses datos o credenciales reales.

## Operación de la demo

- **Guardar recepción** fija el total acumulado de WC recibidos, entre 0 y 20. Actualiza la bodega y el saldo pendiente.
- **Crear WC** registra un código como `WC-402` en el edificio y piso seleccionados. Repetir la operación conserva la unidad original. Cambiar el piso de un código ya usado en ese edificio produce un conflicto. Planificar un WC deja las existencias intactas.
- **Simular caída** devuelve HTTP 503 en el detalle de la orden. La consola sigue disponible para restablecer el servicio.

## API de lectura

Este simulador implementa una parte pequeña del contrato de Defontana. Todos los recursos se consultan con GET. La consola usa rutas privadas distintas bajo `/console/`.

| Ruta | Función |
| --- | --- |
| `/health` | Disponibilidad del proceso |
| `/api/auth` | Parámetros `Client`, `Company`, `User` y `Password`. Devuelve un token Bearer válido por 60 segundos |
| `/api/sale/GetProducts` | Catálogo y existencias de la bodega `BOD-CORD` |
| `/api/PurchaseOrder/List` | Orden de compra de la empresa |
| `/api/PurchaseOrder/Get?Number=412&Series=OC` | Cantidad pedida y recibida en el centro `CORD-01` |
| `/api/Construction/Units?businessCenterId=CORD-01` | Extensión propia que lista las unidades por código de edificio, piso, código de unidad y SKU |

Los valores de prueba para autenticar son `destraba-demo`, `ANDES`, `simulator` y `fixture-only`, en ese orden. Cambia el cliente, usuario y clave con `ERP_CLIENT`, `ERP_USER` y `ERP_PASSWORD`. Evita registrar la URL de autenticación. Los recursos de negocio requieren `Authorization: Bearer <token>`. Cada token mantiene una vista coherente de las existencias y órdenes del momento de acceso. Solicita un token nuevo para consultar cambios.

El catálogo y la lista de órdenes caben en una página fija. La demo omite los filtros de fecha y paginación. No incluye contabilidad, facturación ni envíos externos.
