# Promociones

## Configuración

Abrir **Promociones** en el sidebar (icono de etiquetas), o `/en/promotions`. Se administra una promoción publicada a la vez.

1. Elegir **CyberMonday**, **Black Friday** o **Personalizada** y el nombre a mostrar.
2. Revisar el logo o subir uno propio. La vista previa permite comprobar el resultado antes de guardar.
3. Elegir inicio y cierre en los calendarios en español. Las fechas y horas siempre corresponden a Argentina (UTC−03:00), aunque la computadora tenga otra zona horaria.
4. Editar mensaje, botón y condiciones.
5. Elegir los productos y las miniaturas. Revisar la frecuencia del popup.
6. Activar y pulsar **Guardar cambios**. La tienda consulta cambios cada 60 segundos y al volver a la pestaña.

No se publica una campaña por subir un logo, cambiar el tipo o abrir una vista previa: los cambios se aplican al guardar. Cambiar el tipo restablece el logo y la selección de productos, pero conserva textos, fechas y el identificador interno.

## Tipos y productos

- **CyberMonday:** logo oficial precargado y productos activos con la etiqueta `cyberMonday`.
- **Black Friday:** productos activos con la etiqueta `blackFriday`. No se inventa un logo oficial; se puede subir uno o usar el nombre con diseño tipográfico.
- **Personalizada:** permite elegir y ordenar hasta 24 productos activos del catálogo, sin exigir etiquetas de eventos. El botón abre `/shop?promotion=<id>` y solo muestra los productos seleccionados de la campaña vigente. Una campaña vencida o un enlace con otro identificador no expone todo el catálogo como si estuviera en promoción.

El popup admite de 1 a 3 miniaturas. Solo se muestran productos con stock positivo. En eventos, la selección automática toma los productos elegibles en orden estable, y la manual elige las miniaturas entre esos productos. La tienda no agrega una sección promocional grande en el inicio.

La campaña **no modifica descuentos ni precios**: toma los precios finales del sistema. Revisar su vigencia comercial en Precios.

## Logos

- Subir **PNG o WebP**, de hasta **2 MB** y **4096 × 4096 px**. Se recomienda fondo transparente y margen suficiente alrededor de la marca.
- La imagen mantiene sus colores y proporciones en el contador fijo y el popup. No se aplican filtros ni recortes.
- **Quitar** usa el nombre de la promoción; en CyberMonday se ofrece **Usar logo oficial** para recuperarlo.
- Si falla la descarga de una imagen en la tienda, también se usa el nombre como respaldo.
- El logo oficial de CyberMonday se carga sin modificaciones desde `https://assets.cybermonday.com.ar/assets/2026/imgs/icons/cybermonday.svg`. Publicar marcas únicamente con autorización.
- La subida usa el almacenamiento R2 existente del sistema (`lib/r2-storage.js` y su configuración actual), en `promociones/logos/`, con nombre único. No se agregan credenciales nuevas al cliente.
- La ruta `/api/promotions/logo` exige una sesión Firebase válida, igual que el guardado. Verifica tamaño, MIME, firma del archivo y dimensiones; no permite subir SVG, HTML o archivos con un MIME falso.
- Subir crea un recurso de imagen; guardar vincula su URL a la campaña. Quitar o reemplazar no borra imágenes antiguas del almacenamiento para no romper referencias existentes. Un logo subido y luego descartado puede quedar sin utilizar.

## Extender o crear otra promoción

Para **extender**, cambiar el cierre, marcar “¡Extendimos las ofertas!” y guardar. La campaña conserva automáticamente su identificador y la frecuencia del popup.

Para otra promoción, usar la acción secundaria **Crear otra promoción** del encabezado y confirmar **Crear promoción**. Está separada de las fechas; para editar o extender la promoción actual basta con **Guardar cambios**. Conserva textos, identidad y productos como punto de partida, genera un identificador interno único y limpia fechas, activación y estado de extensión. Elegir otro tipo si corresponde.

La promoción anterior no cambia hasta guardar; al guardar se reemplaza. Si la nueva no se activa, queda desactivada al guardarse. **Volver a la promoción anterior** permite recuperar lo que se estaba editando, incluidos cambios aún no guardados. Cuando se publica una promoción nueva, el popup puede volver a mostrarse a quienes ya vieron la anterior. La interfaz usa siempre “promoción”, sin pedir al usuario que configure conceptos técnicos de campañas.

## Compatibilidad y despliegue

- Desplegar ambos proyectos. La tienda usa `/api/promotions`, que consulta `/api/settings/promotions` del sistema usando `NEXT_PUBLIC_API_BASE` o `NEXT_PUBLIC_API_BASE_URL`.
- La tienda acepta respuestas anteriores y recurre al endpoint anterior si el nuevo aún devuelve 404.
- Las rutas `/api/settings/cyber-monday` y `/api/cyber-monday` siguen funcionando como alias; `/en/cyber-monday` redirige al módulo nuevo.
- Para evitar una migración destructiva o perder la campaña ya publicada, los datos siguen en **`settings/cyberMonday`**. Los nuevos campos son `type`, `name` y `logoUrl`.
- Los documentos anteriores se interpretan como CyberMonday con su logo oficial, conservando ID, fechas, productos y preferencias.
- Se conserva la clave local de frecuencia del popup para que un despliegue o una extensión no lo reinicie accidentalmente.
- La lectura devuelve solo configuración de presentación. La escritura y la carga de logos requieren ID token Firebase válido y verificación de revocación, sin bypass de desarrollo ni acceso anónimo.
- Todos los usuarios autenticados en ese proyecto Firebase pueden administrar promociones. No se exigen roles de administrador, correo verificado, dominio Nativa ni listas de correos; `PROMOTION_ADMIN_EMAILS` y `CYBER_CAMPAIGN_ADMIN_EMAILS` ya no se utilizan.
- La escritura usa Firebase Admin y requiere las credenciales de servicio existentes del mismo proyecto (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, o Application Default Credentials).

## Tienda

La promoción se presenta únicamente con una barra compacta de contador y un popup. El menú y el contador comparten un encabezado fijo al hacer scroll, tanto en escritorio como en móvil, sin superponerse. No hay una sección promocional adicional debajo del banner principal. Cerrar el popup no reinicia ni detiene el contador y el botón de la barra permite reabrirlo desde cualquier posición de la página. En móvil, las miniaturas se deslizan horizontalmente y el cierre y el botón principal permanecen visibles al desplazar el contenido.

El popup prioriza las miniaturas: logo compacto, título de hasta dos líneas en móvil, productos y precios antes del contador, y una única acción principal. En teléfonos y pantallas bajas se oculta visualmente la descripción larga (se conserva para accesibilidad) y el contador usa una fila compacta. Las cards tienen ancho contenido (hasta 180px en escritorio y 164px en móvil), foto vertical 3:4 con `object-fit: cover` para llenar el marco sin deformación, y altura según su contenido: sin estiramiento de filas ni espacio reservado para títulos cortos. Solo en horizontal de muy poca altura se reduce la foto para mantener precios y botón visibles. Las condiciones se pueden desplegar. No hay textos de instrucciones sobre la interfaz ni un enlace secundario para cerrar. El alto respeta el espacio dinámico del navegador y las áreas seguras; el pie tiene su propio espacio y no se superpone a los productos. La vista previa del sistema representa esta versión móvil; el catálogo y el contador no cambian con estos ajustes de cards.

Los precios del popup, catálogo, detalle y vista previa usan `resolveProductPricing` (`lib/product-pricing.js` en sistema y `src/lib/product-pricing.js` en tienda; mantener ambas copias sincronizadas). Si el final de la API es menor que la base, se respeta sin volver a descontar. Si son iguales, se aplica el descuento separado: porcentaje o importe, nunca ambos. Se aceptan valores numéricos como texto y campos heredados. El popup muestra el precio anterior tachado también en móvil. El descuento condicionado a transferencia se mantiene separado del precio general. La prueba `node scripts/test-product-pricing.cjs` verifica los tres mapeadores reales de tienda y la paridad con sistema, sin acceder a la base de datos.

El popup reutiliza `ProductCard` del catálogo con la variante `popup`, sin botones de carrito adicionales. El diseño de precios está separado: `CatalogProductPrices` conserva la presentación original del catálogo (precio anterior, precio general con `c/u`, badge de porcentaje y una píldora de transferencia); `ProductPrices` mantiene la presentación compacta del popup. Ambos calculan con `resolveProductPricing`, sin duplicar descuentos. El popup oculta efectivo mediante `showCash={false}`, también en la vista previa del sistema; las cards del catálogo no agregan un bloque de efectivo. La ficha conserva la oferta presencial de efectivo en depósito (`CASH_DEPOSIT_DISCOUNT_PCT`), como alternativa a transferencia, no como un tercer descuento acumulado. Cada beneficio de pago se calcula sobre el precio ya rebajado del producto: 20% de producto más 10% del medio de pago equivale a 28% total, no 30%. El efectivo presencial no agrega una opción de pago online.

La normalización de transferencia es común para cards, carrito, checkout, registro del pedido y vista previa: admite `0.10`, `10`, `10%` y coma decimal; cero desactiva la etiqueta. Mantener `NEXT_PUBLIC_TRANSFERENCIA_DESCUENTO_PCT` igual en los dos proyectos y, si se usa, `TRANSFERENCIA_DESCUENTO_PCT` del servidor con el mismo valor. El servidor conserva prioridad para su configuración privada. `node scripts/test-product-payment-labels.cjs` renderiza los precios reales y prueba acumulación, condiciones y configuración cero sin crear pedidos.

El contador comparte el contenedor sticky del navbar. Al inicio ocupa todo el ancho, sin márgenes ni esquinas redondeadas. Solo al superar 8px de scroll se reduce al mismo ancho máximo y márgenes del menú, con borde, sombra, separación y bordes redondeados. El contenido permanece centrado en ambos estados; volver al inicio restaura el ancho completo, sin superponer el menú ni perder acceso al botón en móvil.

Se excluyen carrito, checkout, autenticación, cuenta y pagos. No se abre automáticamente encima de otro diálogo. Mientras la promoción está activa se suspende el popup anterior de ofertas. El banner 09 del carrusel principal es independiente de las promociones: permanece primero en escritorio y móvil, aunque no haya campaña activa o sea de otro tipo.

Inicio y cierre usan la hora del servidor. Al vencer se ocultan los componentes sin recargar; ante un fallo de lectura se dejan de anunciar hasta la siguiente consulta exitosa.

## Pruebas

Desde `sistema`, sin publicar ni modificar datos reales:

```sh
node scripts/test-cyber-campaign.cjs
node scripts/test-promotions.cjs
node scripts/test-promotion-logo-route.cjs
node scripts/test-argentina-date.cjs
```

Con el sistema local en `http://localhost:3101`:

```sh
node scripts/test-campaign-date-picker.cjs
node scripts/test-campaign-lifecycle.cjs
```

Con la tienda en `http://localhost:3100`:

```sh
node scripts/test-cyber-storefront.cjs
```

Las pruebas de navegador usan Puppeteer y fixtures aislados. Comprueban tipos de campaña, carga/vista previa/eliminación de logos, rechazo de SVG, conservación de la campaña anterior, calendario y zonas horarias, productos y enlaces personalizados, contador, accesibilidad, tamaños de pantalla, programación y vencimiento. No inician sesión real ni escriben datos en producción. La carga real al bucket R2 requiere una sesión válida y no se ejecuta con fixtures. Las pruebas de la administración requieren `esbuild` del entorno de desarrollo.
