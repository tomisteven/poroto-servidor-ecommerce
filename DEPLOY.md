# Deploy del servidor en Vercel

API de producción: **https://api.porotopetshop.com.ar** (dominio propio en Vercel).
Sitio cliente: **https://porotopetshop.com.ar** (Netlify).

Este repositorio contiene solo la API Express. Vercel detecta Express
automáticamente y lo ejecuta como una única función serverless.

## 1. Configuración de Vercel

- Framework preset: **Express** (o detección automática).
- Node.js: 22.
- No hace falta build command ni output directory.
- `vercel.json` define los cron jobs diarios y `installCommand`.
- En producción no se abre un puerto ni corre `node-cron`: los procesos programados
  se llaman por HTTP desde los cron jobs. El arranque local con puerto y cron vive en
  `src/local.js`.

## 2. Crear el subdominio de la API

1. En Vercel: **Project → Settings → Domains → Add domain** y agregar
   `api.porotopetshop.com.ar`.
2. Vercel muestra el registro DNS a crear (normalmente CNAME `api` →
   `cname.vercel-dns.com`). Copiar el valor exacto que muestre Vercel.
3. En Netlify: **Domains → porotopetshop.com.ar → DNS settings / Records → Add new record**:
   - Type: `CNAME`
   - Name: `api`
   - Value: el target que indicó Vercel (normalmente `cname.vercel-dns.com`)
   - TTL: automático / por defecto
4. Esperar la verificación de Vercel (emite el certificado SSL automáticamente).
5. Verificar: `https://api.porotopetshop.com.ar/api/health` debe responder
   `status: ok` y `database: connected`.

> El alias `https://poroto-servidor-ecommerce.vercel.app` sigue funcionando, pero la
> configuración final usa el subdominio propio.

## 3. Variables de entorno (Vercel → Production)

El archivo local `server/.env.vercel` (ignorado por Git) ya tiene todos los valores
finales, incluidos los secretos. Cargarlas en **Project → Settings → Environment
Variables**. Si se importa el `.env`, en el dashboard dejar `MAIL_FROM` sin comillas:
`Poroto Petshop <porotopetshop@gmail.com>`.

### Aplicación, CORS y cookies

| Variable | Valor final |
| --- | --- |
| `NODE_ENV` | `production` |
| `PORT` | No definir en Vercel |
| `CLIENT_URL` | `https://porotopetshop.com.ar` |
| `SERVER_PUBLIC_URL` | `https://api.porotopetshop.com.ar` |
| `COOKIE_SAMESITE` | `lax` |
| `COOKIE_DOMAIN` | Vacío |
| `JWT_ACCESS_SECRET` | Copiar de `server/.env.vercel` (secreto largo) |
| `JWT_REFRESH_SECRET` | Copiar de `server/.env.vercel` (secreto largo distinto) |
| `JWT_ACCESS_EXPIRES` | `15m` |
| `JWT_REFRESH_EXPIRES` | `7d` |
| `ACCESS_COOKIE_MAX_AGE` | `900000` |
| `REFRESH_COOKIE_MAX_AGE` | `604800000` |

### Base de datos y admin

| Variable | Valor final |
| --- | --- |
| `MONGODB_URI` | Copiar de `server/.env.vercel` (Atlas, incluye credenciales) |
| `ADMIN_NAME` | `Administrador` |
| `ADMIN_EMAIL` | `admin@porotopetshop.com` |
| `ADMIN_PASSWORD` | Solo se usa al ejecutar el seed; no cambia el admin existente |

> La contraseña del admin actual se cambia desde el panel de administración.

### Cloudinary

| Variable | Valor final |
| --- | --- |
| `CLOUDINARY_CLOUD_NAME` | `rgdqfigi` |
| `CLOUDINARY_API_KEY` | Copiar de `server/.env.vercel` |
| `CLOUDINARY_API_SECRET` | Copiar de `server/.env.vercel` |
| `CLOUDINARY_FOLDER` | `poroto-petshop` |

### Mercado Pago

| Variable | Valor final |
| --- | --- |
| `MP_ACCESS_TOKEN` | Copiar de `server/.env.vercel` |
| `MP_PUBLIC_KEY` | Copiar de `server/.env.vercel` |
| `MP_WEBHOOK_SECRET` | Copiar de `server/.env.vercel` |
| `MP_NOTIFICATION_URL` | Vacío (eliminar cualquier URL vieja de ngrok) |
| `MP_WEBHOOK_URL` | `https://api.porotopetshop.com.ar/api/payments/mercadopago/webhook` |
| `MP_PREAPPROVAL_BACK_URL` | `https://porotopetshop.com.ar/suscripcion?mp=retorno` |

En el panel de Mercado Pago, actualizar la URL de notificaciones/webhooks a
`https://api.porotopetshop.com.ar/api/payments/mercadopago/webhook`.

### Email (Gmail SMTP)

| Variable | Valor final |
| --- | --- |
| `MAIL_PROVIDER` | `smtp` |
| `RESEND_API_KEY` | Vacío |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `465` |
| `SMTP_SECURE` | `true` |
| `SMTP_USER` | `porotopetshop@gmail.com` |
| `SMTP_PASS` | Copiar de `server/.env.vercel` (contraseña de aplicación de Gmail, 16 caracteres) |
| `MAIL_FROM` | `Poroto Petshop <porotopetshop@gmail.com>` |

### Revalidación, crons, OpenAI e integraciones

| Variable | Valor final |
| --- | --- |
| `CLIENT_REVALIDATE_URL` | `https://porotopetshop.com.ar/api/revalidate` |
| `REVALIDATE_SECRET` | Copiar de `server/.env.vercel` (idéntico al de Netlify) |
| `CRON_SECRET` | Copiar de `server/.env.vercel` (secreto largo) |
| `POS_SYNC_API_KEY` | Copiar de `server/.env.vercel` |
| `OPENAI_API_KEY` | Copiar de `server/.env.vercel` |
| `OPENAI_MODEL` | `gpt-4o-mini` |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` |
| `OPENAI_TIMEOUT_MS` | `60000` |
| `SUBSCRIPTION_SCHEDULER_ENABLED` | `false` |
| `SUBSCRIPTION_SCHEDULER_CRON` | `0 8 * * *` |
| `SUBSCRIPTION_SCHEDULER_TIMEZONE` | `America/Argentina/Buenos_Aires` |
| `NOMINATIM_USER_AGENT` | `poroto-petshop/1.0` |
| `GOOGLE_MAPS_API_KEY` | Vacío (opcional) |
| `MAPBOX_ACCESS_TOKEN` | Vacío (opcional) |

### Alternativa provisoria sin subdominio

Si todavía no se creó `api.porotopetshop.com.ar`, usar temporalmente:

```env
SERVER_PUBLIC_URL=https://poroto-servidor-ecommerce.vercel.app
MP_WEBHOOK_URL=https://poroto-servidor-ecommerce.vercel.app/api/payments/mercadopago/webhook
COOKIE_SAMESITE=none
COOKIE_DOMAIN=
```

En Netlify usar `NEXT_PUBLIC_API_URL=https://poroto-servidor-ecommerce.vercel.app`.
Con `COOKIE_SAMESITE=none` el login del admin puede fallar en Safari/Firefox/incógnito
por bloqueo de cookies de terceros. Al crear el subdominio, volver a `COOKIE_SAMESITE=lax`,
`SERVER_PUBLIC_URL=https://api.porotopetshop.com.ar` y redeployar ambos proyectos.

## 4. CORS y cookies

`CLIENT_URL` acepta varios orígenes separados por coma y el primero se usa para armar
links en emails. El origen del navegador debe coincidir exactamente con `CLIENT_URL`
(sin barra final). `CLIENT_URL=https://porotopetshop.com.ar`; `www` redirige 301 al apex.

`COOKIE_SAMESITE=lax` funciona porque sitio y API comparten el dominio padre
`porotopetshop.com.ar`. Con `COOKIE_DOMAIN` vacío las cookies quedan host-only en
`api.porotopetshop.com.ar`, con `httpOnly` y `secure` en producción.

## 5. Base de datos

Usar **MongoDB Atlas**. `localhost` no existe en Vercel.

- `MONGODB_URI` con la cadena de Atlas.
- Habilitar el acceso de red desde Vercel (por ejemplo `0.0.0.0/0` en Atlas con un
  usuario de base de datos con permisos solo sobre esta base).
- Elegir la región de la función Vercel cerca de la región de Atlas para reducir latencia.
- La conexión se reutiliza entre invocaciones.

## 6. Cron jobs

`vercel.json` define dos ejecuciones diarias (Vercel usa UTC):

| Endpoint | Schedule | Hora Argentina |
| --- | --- | --- |
| `/api/internal/cron/orders` | `0 4 * * *` | 01:00 |
| `/api/internal/cron/subscriptions` | `0 11 * * *` | 08:00 |

Los endpoints aceptan `GET` y `POST` y validan:

```http
Authorization: Bearer <CRON_SECRET>
```

o el header `x-cron-secret`. Vercel envía el header automáticamente si existe la
variable `CRON_SECRET` en el proyecto.

**Plan Hobby:** Vercel solo permite cron jobs una vez por día. El cron de pedidos queda
diario; para liberar stock cada 10 minutos hace falta Vercel Pro (`*/10 * * * *`) o un
servicio externo que llame al endpoint con el secreto.

## 7. Límites de Vercel

- **Body máximo:** 4.5 MB. La API limita las imágenes a 4 MB.
- **Duración:** hasta 300 segundos en Hobby.
- **Sin filesystem persistente:** las imágenes van a Cloudinary.
- **Rate limiting:** `express-rate-limit` usa memoria por instancia; para límites
  estrictos entre instancias, usar un store externo (Redis/Upstash).
- **Webhooks:** funcionan como cualquier endpoint HTTP; configurar la URL pública en
  Mercado Pago.
- **Videos del hero:** se suben directo desde el navegador a Cloudinary con una firma
  temporal generada por la API (`POST /api/admin/media/signature`).
- **`sanitize-html`:** queda fijado en `2.17.0`. Las versiones `2.18+` usan
  `htmlparser2` 12, ESM-only, y rompen el `require()` CommonJS en Vercel
  (`ERR_REQUIRE_ESM`). No actualizar a `^2.18` sin migrar esa dependencia.

## 8. Seed y primer admin

No ejecutar el seed automáticamente en cada deploy. Para la primera carga:

1. Configurar `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`.
2. Ejecutar `npm run seed` localmente apuntando `MONGODB_URI` a Atlas, o correrlo una
   sola vez como tarea manual.
3. Verificar el login del admin.
4. No volver a correr el seed en producción sin revisar qué datos crea.

## 9. Checklist después del deploy

1. `GET https://api.porotopetshop.com.ar/api/health` responde `ok` y `database: connected`.
2. Login del admin desde `https://porotopetshop.com.ar` (cookies incluidas) y recarga
   de sesión.
3. Lectura de productos desde el storefront.
4. Chat "Porotito" (`POST /api/storefront/chat`) responde.
5. Subida de una imagen de hasta 4 MB.
6. Crear una suscripción personalizada y verla en el admin.
7. Probar el webhook de Mercado Pago en sandbox y verificar la URL nueva en el panel.
8. Ejecutar manualmente los cron con el header del secreto o revisar sus logs en Vercel.
9. Verificar el envío de emails (recuperación de contraseña / formulario de contacto).

## 10. Desarrollo local

```bash
npm install
npm run dev
```

El servidor local sigue usando `node-cron` y `app.listen`. El entry de Vercel reutiliza
el mismo `src/app.js`, así que no hay dos implementaciones distintas.
