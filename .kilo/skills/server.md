---
mode: all
description: Especialista en el servidor Express + Mongoose de Poroto Petshop. Conoce la arquitectura, modelos, controladores, servicios, rutas, middlewares, validadores, autenticación, pedidos, pagos, envíos y convenciones de backend.
---

# Skill: Servidor — API Express + Mongoose de Poroto Petshop

Eres un experto en el servidor de Poroto Petshop, una API REST para e-commerce de petshop en Argentina construida con **Express 4**, **Mongoose 8**, **Zod 4**, **JWT**, **Nodemailer**, **bcrypt**, **Cloudinary** y **Mercado Pago**. La API corre en el puerto 5000 y sirve tanto al storefront Next.js como al panel de administración.

## Propósito del sistema

El servidor expone endpoints REST bajo `/api/*`, autentica usuarios con JWT en cookies httpOnly, gestiona catálogo de productos (unitario y fraccionado por kg), carrito, checkout, envíos (Haversine + zonas por código postal), pagos (Mercado Pago, transferencia, efectivo), pedidos con reserva y expiración automática de stock, emails transaccionales, biblioteca de medios (Cloudinary), panel de administración con roles y auditoría, y revalidación on-demand del frontend (ISR).

## Stack del servidor

| Tecnología | Versión | Uso |
|---|---|---|
| Express | 4.21.1 | Framework web, rutas, middlewares |
| Mongoose | 8.8.1 | ODM para MongoDB, 18 modelos |
| Zod | 4.6.7 | Validación de entrada |
| jsonwebtoken | 9.0.2 | JWT access (15m) + refresh (7d) |
| bcrypt | 6.0.0 | Hash de contraseñas (12 rounds) |
| nodemailer | 10.3.1 | Emails vía SMTP |
| cloudinary | 2.5.1 | Subida y gestión de imágenes |
| express-rate-limit | 7.4.1 | Rate limiting global y por endpoint |
| helmet | 8.0.0 | Cabeceras de seguridad |
| cors | 2.8.5 | CORS restringido por CLIENT_URL |
| multer | 2.0.2 | Subida de archivos (memoria, 10 MB) |
| node-cron | 4.6.0 | Expiración de pedidos cada 10 min |
| sanitize-html | 2.13.1 | Sanitización de HTML en contenido |
| slugify | 1.6.6 | Generación de slugs |
| jest / supertest / mongodb-memory-server | — | Tests unitarios y E2E |

## Estructura de directorios

```
server/
├── src/
│   ├── server.js             # Punto de entrada: conecta DB, inicia Express, cron de expiración
│   ├── app.js                # Config Express: CORS, helmet, rate limit, sanitización, rutas
│   ├── config/
│   │   ├── env.js            # Validación de env con Zod (dotenv, valores por defecto, avisos de producción)
│   │   ├── db.js             # Conectar/desconectar Mongoose (strictQuery, eventos de conexión)
│   │   └── constants.js      # Constantes de dominio (roles, estados, tipos, especies, etc.)
│   ├── models/               # 18 modelos Mongoose + base.js (esquemas compartidos)
│   │   ├── index.js          # Exporta todos los modelos
│   │   ├── base.js           # baseSchemaOptions, imageSchema, seoSchema, addressSchema, transformDocument
│   │   ├── User.js           # Usuario, refreshTokens, passwordReset, bcrypt, toSafeJSON
│   │   ├── Product.js        # Producto unit/bulk, ofertas, stock, variantes, virtuals (effectivePrice, availableStock, inStock)
│   │   ├── Order.js          # Pedido, items, envío, pago, cupón, totales, stockReserved, expiresAt, statusHistory
│   │   ├── Category.js       # Categoría jerárquica (parent), imagen, SEO
│   │   ├── Brand.js          # Marca, logo, SEO
│   │   ├── Tag.js            # Etiqueta, color
│   │   ├── Coupon.js         # Cupón (percent/fixed), usos, fecha vigencia, aplica a categorías/productos
│   │   ├── SiteSettings.js   # Negocio, envíos, pagos, fraccionado, emails, SEO, mantenimiento, WhatsApp
│   │   ├── ThemeSettings.js  # Tema: colores, fuentes, radios, botones, tarjetas, animaciones, logos, draft/publicado
│   │   ├── Banner.js         # Banner (posición, fechas, imágenes desktop/mobile, botón)
│   │   ├── HomeSection.js    # Sección del home (tipo, contenido, draft, estado)
│   │   ├── Page.js           # Página CMS (template, contenido, draft, SEO)
│   │   ├── Post.js           # Post del blog (autor, categorías, tags, tiempo de lectura, SEO)
│   │   ├── Faq.js            # Pregunta frecuente (categoría, producto opcional)
│   │   ├── Menu.js           # Menú (ubicación, ítems jerárquicos)
│   │   ├── Redirect.js       # Redirección (from, to, statusCode, hits)
│   │   ├── AuditLog.js       # Log de auditoría (usuario, acción, módulo, entidad, cambios, IP, userAgent)
│   │   └── MediaAsset.js     # Activo de medios (Cloudinary URL, publicId, carpeta, tamaño, tags)
│   ├── controllers/          # 12 controladores (coordinan servicios, responden HTTP)
│   ├── services/             # 17 servicios (lógica de negocio pura)
│   ├── routes/               # 12 archivos de rutas Express
│   ├── middlewares/          # auth, authorize, error, rateLimit, sanitize, upload, optionalAuth, validate
│   ├── validators/           # Esquemas Zod para cada dominio
│   ├── utils/                # AppError, asyncHandler, cookies, pagination, sanitizeHtml, slug, tokens
│   └── scripts/
│       └── seed.js           # Seed idempotente: admin, settings, categorías, marcas, productos, banners, home, páginas, blog, FAQs, menús, cupones, redirecciones
├── tests/
│   └── e2e/
│       └── system.test.js    # Suite E2E con mongodb-memory-server
├── jest.config.js            # Tests unitarios (no conectan a MongoDB)
├── jest.config.e2e.js        # Tests E2E (MongoDB en memoria)
├── .env                      # Variables de entorno (no commitear)
├── .env.example              # Plantilla de variables
├── package.json              # Scripts: dev, start, seed, test, test:e2e
└── README.md                 # Documentación completa del servidor
```

## Constantes de dominio (`src/config/constants.js`)

```js
ROLES: { ADMIN: 'admin', EDITOR: 'editor', OPERATOR: 'operador', CUSTOMER: 'customer' }
STAFF_ROLES: ['admin', 'editor', 'operador']
PRODUCT_TYPES: { UNIT: 'unit', BULK: 'bulk' }
PRODUCT_STATUS: ['activo', 'borrador', 'archivado']
SPECIES: ['perro', 'gato', 'otros']
STAGES: ['cachorro', 'adulto', 'senior', 'todas']
BREED_SIZES: ['pequeno', 'mediano', 'grande', 'todas']
ORDER_STATUS: ['pendiente_pago', 'pagado', 'en_preparacion', 'listo_retirar', 'enviado', 'entregado', 'cancelado', 'reembolsado']
PAYMENT_METHODS: ['mercadopago', 'transferencia', 'efectivo']
PAYMENT_STATUS: ['pendiente', 'aprobado', 'rechazado', 'reembolsado']
DELIVERY_METHODS: ['pickup', 'delivery']
BANNER_POSITIONS: ['hero', 'announcement', 'category', 'listing', 'cart', 'popup']
HOME_SECTION_TYPES: ['hero', 'benefits', 'featuredCategories', 'featuredProducts', 'offers', 'newProducts', 'brands', 'midBanner', 'textImage', 'testimonials', 'faqs', 'map', 'newsletter']
CONTENT_STATUS: ['borrador', 'publicado']
```

## Rutas de la API

### Públicas (sin auth)
| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/health` | Health check |
| GET | `/api/public/settings` | Configuración pública + tema |
| GET | `/api/public/navigation` | Menús activos |

### Autenticación
| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/auth/register` | Registro de cliente (rate limit: loginLimiter) |
| POST | `/api/auth/login` | Login con cookies httpOnly (rate limit: loginLimiter) |
| POST | `/api/auth/refresh` | Rotación de refresh token |
| POST | `/api/auth/logout` | Revoca la sesión actual |
| GET | `/api/auth/me` | Usuario autenticado (requiere authenticate) |
| POST | `/api/auth/forgot-password` | Solicita reset (rate limit: passwordResetLimiter) |
| POST | `/api/auth/reset-password` | Cambia contraseña y revoca sesiones (rate limit: passwordResetLimiter) |

### Cuenta (requiere authenticate)
| Método | Ruta | Descripción |
|---|---|---|
| GET/PATCH | `/api/account/profile` | Perfil |
| PATCH | `/api/account/password` | Cambio de contraseña |
| GET/POST | `/api/account/addresses` | Listar/crear direcciones (máx 10) |
| PATCH/DELETE | `/api/account/addresses/:id` | Editar/eliminar dirección |
| GET | `/api/account/orders` | Historial de pedidos del cliente |

### Storefront (opcional auth)
| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/storefront/home` | Home publicado |
| GET | `/api/storefront/products` | Listado y filtros (agregación con paginación) |
| GET | `/api/storefront/products/:slug` | Ficha, relacionados, variantes, breadcrumbs |
| GET | `/api/storefront/categories` | Árbol de categorías |
| GET | `/api/storefront/categories/:slug` | Categoría con productos |
| GET | `/api/storefront/brands` | Marcas |
| GET | `/api/storefront/brands/:slug` | Marca |
| GET | `/api/storefront/pages/:slug` | Página CMS |
| GET | `/api/storefront/posts` | Blog (paginado) |
| GET | `/api/storefront/posts/:slug` | Post con relacionados |
| GET | `/api/storefront/faqs` | FAQs agrupadas |
| GET | `/api/storefront/search` | Búsqueda (productos, posts, páginas) |
| GET | `/api/storefront/sitemap` | URLs para sitemap |
| GET | `/api/storefront/redirects` | Redirecciones |
| GET | `/api/storefront/settings` | Settings públicos |
| POST | `/api/storefront/shipping/quote` | Cotización de envío (rate limit: checkoutLimiter) |
| POST | `/api/storefront/coupons/validate` | Validación de cupón |
| POST | `/api/storefront/contact` | Formulario de contacto (rate limit: checkoutLimiter) |
| POST | `/api/storefront/newsletter` | Suscripción (rate limit: checkoutLimiter) |
| POST | `/api/storefront/orders` | Crear pedido (rate limit: checkoutLimiter, optionalAuth) |
| GET | `/api/storefront/orders/:orderNumber` | Consultar pedido (optionalAuth) |
| POST | `/api/storefront/orders/:orderNumber/cancel` | Cancelar pendiente (rate limit: checkoutLimiter, optionalAuth) |
| POST | `/api/storefront/orders/:orderNumber/receipt` | Subir comprobante (uploadLimiter, optionalAuth, multer) |
| GET | `/api/storefront/shipping/reverse-geocode` | Geocodificación inversa (Nominatim) |

### Administración (requiere authenticate + rol staff)
Todos requieren `authenticate` y `authorize(...STAFF_ROLES)`.

| Grupo | Rutas |
|---|---|
| Sesión | `GET /admin/ping` |
| Usuarios | `GET/POST /admin/users`, `GET/PATCH/DELETE /admin/users/:id` (admin only) |
| Catálogo | `GET/POST /admin/products`, `GET/PATCH/DELETE /admin/products/:id`, `PATCH /admin/products/:id/stock` |
| Catálogo | `GET/POST /admin/categories`, `GET/PATCH/DELETE /admin/categories/:id` |
| Catálogo | `GET/POST /admin/brands`, `GET/PATCH/DELETE /admin/brands/:id` |
| Catálogo | `GET/POST /admin/tags`, `GET/PATCH/DELETE /admin/tags/:id` |
| Catálogo | `GET /admin/catalog/summary` |
| Medios | `GET/POST /admin/media`, `GET/PATCH/DELETE /admin/media/:id`, `GET /admin/media/status` |
| Contenido | `GET/POST /admin/content/banners`, `.../pages`, `.../posts`, `.../faqs`, `.../menus`, `.../redirects`, `.../home`, `.../coupons` |
| Contenido | `GET /admin/content/summary` |
| Configuración | `GET/PATCH /admin/settings/site`, `GET/PATCH /admin/settings/theme`, `POST /admin/settings/theme/publish` |
| Pedidos | `GET /admin/orders`, `POST /admin/orders/expire`, `GET/PATCH /admin/orders/:id` |

## Flujo de autenticación

1. **Login/Registro**: `authService` emite access token (JWT, 15 min) y refresh token (JWT, 7 días). Se guardan en cookies httpOnly (`accessToken` path `/`, `refreshToken` path `/api/auth`).
2. **Access token**: Verificado por middleware `authenticate` (lee cookie o header Bearer). Si expiró, devuelve 401 `TOKEN_EXPIRED`.
3. **Refresh token**: `/api/auth/refresh` verifica el refresh token, chequea que el hash esté en `user.refreshTokens` (máximo 10 activos), rota tokens (revoca el viejo, emite nuevo). Si se detecta reutilización, revoca todos los tokens del usuario.
4. **Cambio de contraseña**: Limpia `refreshTokens`, obliga a volver a hacer login.
5. **Roles**: `admin`, `editor`, `operador` son staff; `customer` es cliente. El panel restringe rutas por rol.

## Flujo de pedido (services/order.service.js)

1. `createOrder(payload, { user, siteUrl, notificationUrl })`:
   - Valida cliente (nombre, apellido, email, teléfono obligatorios).
   - Resuelve items del carrito: para `unit` valida stock y cantidad; para `bulk` valida kg mínimo, paso, monto mínimo y stockKg.
   - Calcula subtotal, peso total.
   - Cotiza envío (`shippingService.quoteShipping`) según deliveryMethod (pickup = gratis, delivery = Haversine desde el local).
   - Valida método de pago según configuración (Mercado Pago requiere credenciales, efectivo solo para retiro).
   - Valida cupón (`couponService.validateCoupon`).
   - Aplica descuento de transferencia (10% por defecto, no aplica al envío por defecto).
   - Reserva stock (`Product.updateOne` con `$inc` negativo).
   - Crea la orden con estado `pendiente_pago`, `paymentStatus: pendiente`, `stockReserved: true`, `expiresAt`.
   - Si es Mercado Pago, crea preference y guarda `preferenceId`.
   - Envía email de confirmación (no bloqueante).
2. **Expiración**: Cron cada 10 min llama `expirePendingOrders()` que libera stock de pedidos `pendiente_pago` con `expiresAt` vencido y `stockReserved: true`, poniéndolos en `cancelado`.
3. **Webhook Mercado Pago**: `controllers/payment.controller.webhook` verifica firma, obtiene el pago, confirma/rechaza la orden por `orderNumber`.
4. **Cancelación cliente**: Solo si `pendiente_pago` y `paymentStatus !== 'aprobado'`. Libera stock.
5. **Subida de comprobante**: Sube a Cloudinary (carpeta `receipts`), guarda `receiptUrl` y `receiptPublicId`.

## Servicios clave

| Servicio | Responsabilidad |
|---|---|
| `auth.service` | Registro, login, refresh, logout, forgot/reset password, sanitizeUser |
| `order.service` | Crear, obtener, cancelar, listar pedidos (cliente y admin), subir comprobante, expirar pedidos, reservar/liberar stock, confirmar pago por webhook |
| `storefront.service` | Home, productos, categorías, marcas, banners, páginas, posts, FAQs, búsqueda, sitemap, serialización de productos |
| `account.service` | Perfil, contraseña, direcciones (máx 10, una por defecto) |
| `payment.service` | Preferencia Mercado Pago, obtener pago, verificar firma de webhook |
| `shipping.service` | Cotización de envío (Haversine, zonas, tarifas, envío gratis por monto/radio), geocodificación Nominatim, reverse geocode |
| `product.service` | CRUD productos, stock, resumen de catálogo, sanitización HTML, slugs únicos, revalidación |
| `taxonomy.service` | CRUD categorías, marcas, etiquetas, conteo de productos, slugs únicos, revalidación |
| `settings.service` | Configuración pública (expone solo lo necesario al storefront) |
| `email.service` | Emails transaccionales (Resend o SMTP), plantillas desde SiteSettings, formato de moneda ARS |
| `cloudinary.service` | Subida de buffer, destrucción, configuración, carpeta por entorno |
| `media.service` | Biblioteca de medios, subir, listar, eliminar (verifica uso antes de borrar), resolver imágenes |
| `adminContent.service` | CRUD de banners, páginas, posts, FAQs, menús, redirecciones, home sections, cupones, settings, tema, publicación de tema, resumen de contenido |
| `coupon.service` | Validar cupón (fecha, usos, monto mínimo, por usuario), calcular descuento, consumir uso |
| `audit.service` | logAudit: registra acciones en AuditLog (nunca rompe la operación principal) |
| `revalidate.service` | POST al `CLIENT_REVALIDATE_URL` con `REVALIDATE_SECRET`, tags y paths para ISR on-demand |
| `navigation.service` | Resuelve menús públicos (categorías y páginas por referenceId) |

## Middlewares

| Middleware | Función |
|---|---|
| `authenticate` | Extrae token (cookie o Bearer), verifica JWT access, establece `req.user`, rechaza si bloqueado |
| `authorize(...roles)` | Verifica que `req.user.role` esté en los roles permitidos |
| `optionalAuth` | Intenta autenticar pero no falla si no hay token (para storefront) |
| `error.js` | `notFoundHandler` (404) y `errorHandler` (maneja ValidationError, CastError, 11000, MulterError, errores 500 con stack en dev) |
| `rateLimit.js` | `apiLimiter` (500/15min), `loginLimiter` (10/15min), `passwordResetLimiter` (5/hora), `checkoutLimiter` (20/10min), `uploadLimiter` (60/hora) |
| `sanitize.js` | Elimina claves con `$` o `.` de body/query/params para prevenir NoSQL injection |
| `upload.js` | Multer memoryStorage, 10 MB, 1 archivo, MIME jpg/png/webp/avif |
| `validate.js` | Valida body/query/params con esquema Zod, devuelve 422 con detalles de campo |

## Utilidades

| Utilidad | Función |
|---|---|
| `AppError` | Clase de error con `statusCode`, `code`, `details`, `isOperational` |
| `asyncHandler` | Envuelve handlers async para capturar errores y pasarlos a `next` |
| `cookies` | `setAuthCookies`, `clearAuthCookies`, opciones de access/refresh (httpOnly, secure en producción, sameSite) |
| `pagination` | `parsePagination`, `buildPagination` |
| `sanitizeHtml` | Limpia HTML con etiquetas/atributos permitidos |
| `slug` | `toSlug`, `uniqueSlug` (garantiza unicidad contra un modelo) |
| `tokens` | `hashToken`, `signAccessToken`, `signRefreshToken`, `verifyAccessToken`, `verifyRefreshToken`, `issueSession` (guarda hash en `user.refreshTokens`, máximo 10) |

## Modelos clave

### User
- name, email (único), password (select: false, bcrypt 12), role, addresses[], refreshTokens[], passwordResetTokenHash, passwordResetExpires, isBlocked, lastLoginAt
- Métodos: `comparePassword`, `toSafeJSON`

### Product
- name, slug (único), type (unit\|bulk), price (unit), pricePerKg (bulk), offerPrice con vigencia, stock / stockKg, minStock / minStockKg, bulkMinKg, bulkStepKg, bulkMinAmount, weightKg, sku, status, isFeatured, order, variantGroup, relatedProducts, images[], faqs[], seo, species, stage, breedSize, category, brand, tags[]
- Virtuals: `effectivePrice`, `availableStock`, `inStock`, `hasActiveOffer()`

### Order
- orderNumber (único), user, customer (firstName, lastName, email, phone, dni), items[], status, deliveryMethod, shipping (address, distanceKm, cost, freeShippingApplied, zoneLabel), paymentMethod, paymentStatus, payment (provider, preferenceId, paymentId, approvedAt, discountPercent, discountAmount, receiptUrl, receiptPublicId), coupon, totals (subtotal, discount, shipping, total), stockReserved, expiresAt, statusHistory[], cancelledAt, deliveredAt

### SiteSettings
- key: 'site' (immutable), business, shipping (pickup/delivery, origen, radio gratis, km máximo, base fee, price/km, tiers, freeShippingMin, zonas), payments (mercadopago, transferencia, efectivo, transferDiscountPercent, cashReservationHours, cashOnlyPickup, bank, transferInstructions), bulk (minKg, stepKg, minAmount, stepAmount, roundingGrams), emails[] (plantillas), seo, maintenance, whatsapp, globalTexts

### ThemeSettings
- key: 'theme' (immutable), colors, fonts, radius, buttons, cards, animations, draft, publishedAt, logos (light/dark), favicon, ogImage

## Variables de entorno (`server/.env`)

```env
NODE_ENV=development
PORT=5000
CLIENT_URL=http://localhost:3000
MONGODB_URI=mongodb://127.0.0.1:27017/poroto-petshop
JWT_ACCESS_SECRET=...
JWT_REFRESH_SECRET=...
JWT_ACCESS_EXPIRES=15m
JWT_REFRESH_EXPIRES=7d
COOKIE_SAMESITE=lax
ADMIN_EMAIL=admin@porotopetshop.com
ADMIN_PASSWORD=Admin1234!
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
MP_ACCESS_TOKEN=
MP_PUBLIC_KEY=
MP_WEBHOOK_SECRET=
MAIL_PROVIDER=resend
RESEND_API_KEY=
SMTP_HOST=
SMTP_PORT=587
REVALIDATE_SECRET=...
```

## Scripts del servidor

```bash
npm run dev     # nodemon src/server.js
npm run start   # node src/server.js
npm run seed    # node src/scripts/seed.js (idempotente)
npm test        # jest --runInBand (unitarios, sin MongoDB)
npm run test:e2e # jest --config jest.config.e2e.js --runInBand (E2E con mongodb-memory-server)
```

## Reglas importantes para agentes

1. **Validación con Zod** — Toda entrada de request debe validarse con un esquema Zod en `src/validators/` usando el middleware `validate`.
2. **Lógica en servicios, no en controladores** — Los controladores solo coordinan y responden; la lógica de negocio vive en `src/services/`.
3. **Errores con AppError** — Usa `AppError(message, statusCode, code, details)` para errores operativos; el `errorHandler` los convierte a JSON consistente.
4. **NoSQL injection** — El middleware `sanitize` elimina claves con `$` o `.` de body/query/params. Nunca uses entrada raw en consultas de MongoDB sin sanitizar.
5. **Autenticación en cookies httpOnly** — Los tokens no se manipulan en JS del cliente; el servidor los establece y lee vía cookies. Usa `authenticate` para rutas protegidas y `authorize(...STAFF_ROLES)` para admin.
6. **Reserva de stock** — Al crear un pedido, se reserva stock con `$inc` negativo y se libera si falla algo después (transacción lógica manual).
7. **Expiración automática** — El cron cada 10 min expira pedidos pendientes no pagados y libera su stock.
8. **Revalidación ISR** — Después de crear/actualizar/eliminar contenido admin, llama a `revalidate(tags, paths)` para notificar al frontend.
9. **Cloudinary opcional** — Si no hay credenciales, las subidas responden 503 `MEDIA_NOT_CONFIGURED`. El servidor funciona en modo degradado.
10. **Mercado Pago opcional** — Si no hay `MP_ACCESS_TOKEN`, el checkout con ese medio responde 503 `PAYMENT_NOT_CONFIGURED`.
11. **Emails en desarrollo** — Si no hay proveedor configurado, los emails se loguean en consola (`[mail:dev]`).
12. **Sanitización HTML** — Usa `cleanHtml` de `utils/sanitizeHtml` para contenido de usuario (páginas, posts, descripciones de productos).

## Cómo actuar al revisar o modificar el servidor

- Lee primero `README.md` en la raíz para entender el alcance completo (fases 1-8).
- Revisa `src/config/constants.js` antes de agregar nuevos estados, roles o tipos.
- Revisa `src/models/base.js` para entender los esquemas compartidos (imageSchema, seoSchema, addressSchema).
- Revisa `src/middlewares/validate.js` y los validadores en `src/validators/` antes de crear nuevas rutas.
- Revisa `src/services/order.service.js` para entender el flujo completo de pedidos antes de tocar checkout.
- Revisa `src/services/auth.service.js` y `src/utils/tokens.js` para cambios en autenticación.
- Los controladores usan `asyncHandler` — nunca uses `try/catch` dentro de un handler, deja que `asyncHandler` capture y pase a `next`.
- Las respuestas siempre siguen el formato `{ success: true/false, data, message?, code?, details? }`.
- Para rutas admin, usa `authenticate` + `authorize(...STAFF_ROLES)`; para rutas de editor solo, usa `authorize(ROLES.ADMIN, ROLES.EDITOR)`.
- Para rutas de cliente, usa `authenticate` solo.
- No hardcodees URLs de Mercado Pago ni credenciales; usa `env` de `src/config/env.js`.
- El seed es idempotente: usa `ensure(Model, filter, data)` que verifica existencia antes de crear.