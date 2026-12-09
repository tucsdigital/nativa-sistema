# Guía Unificada del Módulo API Ecommerce + Firestore

## Objetivo

Este documento centraliza todo lo necesario para:

- Entender cómo funciona la integración con ecommerce externo.
- Saber qué endpoints usar para lectura y escritura.
- Ver exactamente qué colecciones de Firestore se leen/escriben.
- Copiar este módulo a otro sistema de forma manual (archivos/carpetas).

## Alcance del módulo

Incluye estas áreas:

- Catálogo y precios (`/api/productos/search`, `/api/precios`).
- Cobertura logística y tarifas (`/api/check-delivery-radius`, `/api/logistica/cobertura`, `/api/envios/zonas`).
- Clientes y direcciones (`/api/v1/clientes*` y `/api/users/[email]/profiles`).
- Órdenes/ventas (`/api/orders*`, `/api/ventas*`).
- Stock y reservas (`/api/v1/stock*`).
- Webhooks de pago y actualización de estado.
- Carga de comprobantes de transferencia (`/api/ventas/[orderId]/comprobante`).

## Seguridad y autenticación

Actualmente conviven 3 esquemas:

1. HMAC + API key (recomendado para integraciones externas)
- Headers: `X-Api-Key`, `X-Request-Timestamp`, `X-Request-Hash`, `X-Request-Signature`.
- `X-Request-Hash` debe ser `HMAC-SHA256`.
- Firma: `HMAC_SHA256(sharedSecret, "${timestamp}:${rawBody}")` en hex.
- Ventana de tiempo: 5 minutos.

2. API key simple
- Algunos endpoints aceptan solo `X-Api-Key`.

3. Bearer Firebase token
- Usado en algunos flujos no `v1`.

Variables críticas:

- `EXTERNAL_API_API_KEY`
- `EXTERNAL_API_SHARED_SECRET`
- `NEXT_PUBLIC_FIREBASE_*`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `GOOGLE_CLOUD_PROJECT`/`GCLOUD_PROJECT` (fallback)
- `DEV_BYPASS_AUTH` (solo desarrollo)

## Mapa de endpoints (lectura/escritura)

## 1) Catálogo y precios

### GET `/api/productos/search?q=...&limit=...`
- Uso: búsqueda de productos para ecommerce.
- Firestore: lee `productos`.
- Salida: `items[]` con `external` y campos de integración (`minimoCompra`, `pack`, etc.).
- Observación: tiene cache en memoria (TTL corto).

### GET `/api/precios`
- Uso: precio de un producto por `id`, `codigo`, `nombre` o listado completo (`all=1`).
- Firestore: lee `productos`.
- Regla: solo devuelve productos con `estadoTienda === "Activo"`.

### POST `/api/precios`
- Uso: cotización por lote de ítems.
- Firestore: lee `productos` (si se envían IDs).
- No escribe en Firestore.

## 2) Cobertura logística

### GET `/api/check-delivery-radius?lat=...&lng=...&weightKg=...`
- Uso: validar si una dirección está en radio y calcular costo por tramo.
- Firestore: lee `settings/general` (locations + shippingTiers).
- Respuesta clave: `isInRadius`, `canShip`, `price`, `tierKm`, `nearestStore`.

### GET `/api/logistica/cobertura`
- Misma lógica que `check-delivery-radius`.
- Firestore: lee `settings/general`.

### GET/PUT `/api/envios/zonas`
- GET: devuelve configuración normalizada de zonas/tramos.
- PUT: actualiza `settings/general` con `locations` y `shippingTiers`.
- Firestore: lee/escribe `settings/general`.

## 3) Clientes y direcciones (integración externa)

### POST `/api/v1/clientes` (HMAC)
- Uso: crear/actualizar cliente por email (upsert).
- Firestore:
- Lee `clientes` (por email).
- Escribe `clientes` (create/update).

### GET `/api/v1/clientes/by-email?email=...` (HMAC)
- Uso: obtener cliente por email.
- Firestore: lee `clientes`.

### PUT `/api/v1/clientes/by-email/{email}` (HMAC)
- Uso: actualizar cliente por email (upsert).
- Firestore: lee/escribe `clientes`.

### GET/POST `/api/v1/clientes/{id}/direcciones` (HMAC)
- GET: listar direcciones.
- POST: crear dirección.
- Firestore: lee/escribe subcolección `clientes/{id}/direcciones`.

### PUT `/api/v1/clientes/{id}/direcciones/{dirId}` (HMAC)
- Uso: actualizar dirección existente.
- Firestore: lee/escribe `clientes/{id}/direcciones/{dirId}`.

### GET `/api/users/{email}/profiles`
- Uso: perfil adaptado para ecommerce.
- Firestore: lee `clientes`.

## 4) Ventas y órdenes

### POST `/api/ventas`
- Uso: recibir ventas del ecommerce externo.
- Firestore:
- Lee `ventas` (idempotencia por `idExterno`, cálculo correlativo `VENTA-xxxxx`).
- Escribe `ventas` (nueva venta).
- Reglas:
- Estandariza `medioPago`, `tipoEnvio`, `estadoEnvio`.
- Aplica lógica especial para pendientes de logística.

### GET `/api/ventas/buscar/{externalReference}`
- Uso: consultar estado de venta por `idExterno` o `numeroPedido`.
- Firestore: lee `ventas`.

### POST `/api/orders` (HMAC)
- Uso: crear orden en colección `orders`.
- Firestore:
- Lee `orders` (verifica existencia por `orderId`).
- Escribe `orders` (documento nuevo).

### GET `/api/orders?userId={email}`
- Uso: listar pedidos para usuario externo.
- Firestore:
- Lee `ventas` por `cliente.email`.
- Lee `envios` por `numeroPedido` (enriquecimiento).
- Lee `productos` (imagen por ítem).

### GET `/api/orders/simple?userId={email}`
- Uso: listado simplificado de ventas sin enriquecimientos pesados.
- Firestore: lee `ventas`.

### GET `/api/orders/{id}`
- Uso: detalle de orden.
- Firestore:
- Busca en `orders` por `orderId`.
- Fallback en `ventas` por `docId`, `numeroPedido`, `idExterno`.
- Lectura opcional de `envios` para completar datos.

### POST `/api/orders/{id}/mark-success`
- Uso: forzar estado exitoso de orden.
- Firestore: lee/escribe `orders`.

## 5) Pagos y reservas de stock

### POST `/api/orders/{id}/payment-webhook` (HMAC)
- Uso: recibir evento de pago.
- Firestore:
- Lee/escribe `paymentsWebhooks` (idempotencia por `paymentId`).
- Lee/escribe `orders` (actualiza `paymentStatus`, `status`).
- Lee/escribe `reservasStock` (si pago `approved`/`rejected`: `consumida`/`liberada`).

### GET `/api/v1/stock?id=...` o `?ids=a,b`
- Uso: stock total/reservado/disponible.
- Firestore:
- Lee `productos`.
- Lee `reservasStock` (solo activas no vencidas).

### POST `/api/v1/stock/reservar` (HMAC)
- Uso: reservar stock temporal.
- Firestore:
- Lee `productos`.
- Lee `reservasStock` activas.
- Escribe `reservasStock`.
- Soporta idempotencia con `Idempotency-Key`.

### POST `/api/v1/stock/liberar`
- Uso: liberar una reserva.
- Firestore: lee/escribe `reservasStock`.

## 6) Comprobantes de transferencia

### POST `/api/ventas/{orderId}/comprobante`
- Uso: subir comprobante PDF/JPG/PNG (max 10MB).
- Auth: Bearer Firebase o `X-Api-Key`.
- Firestore:
- Lee `ventas` (por `numeroPedido` o `idExterno`).
- Escribe subcolección `ventas/{ventaId}/comprobantes`.
- Actualiza `ventas` (`comprobante_recibido`, `ultimoComprobante`).
- Storage: sube archivo a R2 (`lib/r2-storage.js`).

## Operaciones Firestore por colección

- `productos`: lectura en búsqueda/precios/stock/listados.
- `clientes`: create/update/get de perfil cliente.
- `clientes/{id}/direcciones`: CRUD de direcciones (flujo `v1`).
- `ventas`: alta de ventas externas, búsqueda por referencia.
- `ventas/{ventaId}/comprobantes`: metadatos de comprobantes.
- `orders`: alta y actualizaciones de estado/pago.
- `envios`: lectura para enriquecer respuestas de pedidos.
- `settings/general`: configuración logística (zonas y tramos).
- `reservasStock`: reserva, consulta de disponibilidad, liberación/consumo.
- `paymentsWebhooks`: idempotencia y trazabilidad de eventos de pago.

## Flujo recomendado (punta a punta)

1. Buscar productos y precios:
- `GET /api/productos/search`
- `GET/POST /api/precios`

2. Validar cobertura y costo envío:
- `GET /api/check-delivery-radius`

3. Asegurar cliente y direcciones:
- `POST /api/v1/clientes`
- `GET/POST /api/v1/clientes/{id}/direcciones`

4. Reservar stock:
- `POST /api/v1/stock/reservar`

5. Crear orden o venta:
- `POST /api/orders` (modelo `orders`) o
- `POST /api/ventas` (modelo `ventas`, integración histórica)

6. Procesar pago:
- webhook `POST /api/orders/{id}/payment-webhook`

7. Subir comprobante si corresponde:
- `POST /api/ventas/{orderId}/comprobante`

## Qué copiar al otro sistema (migración manual)

Para replicar este módulo, copiar como mínimo:

- Carpeta `app/api/ventas`
- Carpeta `app/api/orders`
- Carpeta `app/api/v1/clientes`
- Carpeta `app/api/v1/stock`
- Archivo `app/api/v1/webhooks/mercadoPago/route.js` (si lo usás)
- Archivo `app/api/v1/pagos/checkout/route.js` (si lo usás)
- Archivo `app/api/productos/search/route.js`
- Archivo `app/api/precios/route.js`
- Archivo `app/api/check-delivery-radius/route.js`
- Archivo `app/api/logistica/cobertura/route.js`
- Archivo `app/api/envios/zonas/route.js`
- Archivo `app/api/users/[email]/profiles/route.js`

Dependencias de librerías:

- `lib/firebase.js`
- `lib/firebase-admin.js`
- `lib/settings.js`
- `lib/cors-publico.js`
- `lib/api-helpers.js` (si reutilizás wrappers)
- `lib/pricing.js`
- `lib/producto-utils.js`
- `lib/r2-storage.js` (si usás comprobantes)
- Variables de entorno de R2: `R2_BUCKET`, `R2_PUBLIC_BASE`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` y `R2_TOKEN` (opcional)

Dependencias npm:

- `firebase`
- `firebase-admin`
- `@aws-sdk/client-s3` (si usás R2)

## Checklist post-copia

- Configurar variables de entorno en el nuevo sistema.
- Verificar que existan las colecciones de Firestore esperadas.
- Probar firma HMAC con reloj sincronizado (ventana 5 min).
- Validar CORS según dominios reales (evitar `*` en producción).
- Testear idempotencia en `stock/reservar` y `payment-webhook`.
- Confirmar que los modelos `orders` y `ventas` estén alineados con tu frontend.

## Notas importantes de diseño

- Convivencia de modelos: hoy existen rutas `v1` y rutas nuevas en paralelo.
- Convivencia de colecciones: `orders` y `ventas` representan pedidos con contratos distintos.
- Si querés reducir complejidad en el sistema nuevo, conviene elegir un modelo único y dejar alias temporales.
- No replicar secretos hardcodeados: mover claves/API keys a variables de entorno o secret manager.

