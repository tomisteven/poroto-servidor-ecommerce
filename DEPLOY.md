# Deploy del servidor en Vercel

Este repositorio contiene solo la API Express. Vercel detecta Express
automáticamente y lo ejecuta como una única función serverless.

## 1. Crear el repositorio

Subí **solamente el contenido de la carpeta `server/`** como raíz del repositorio.
No incluyas `node_modules/` ni `.env`.

El `.gitignore` de esta carpeta ya excluye esos archivos.

## 2. Configurar Vercel

- Importar el repositorio.
- Framework preset: **Express** (o dejar detección automática).
- Node.js: 22.
- No hace falta build command ni output directory.
- `vercel.json` ya define los cron jobs diarios.

Vercel detecta `src/app.js` y `src/server.js`. En producción no se abre un puerto
ni se ejecutan tareas `node-cron`: los procesos programados se llaman por HTTP
desde los cron jobs. El arranque local con puerto y cron vive en `src/local.js`.

## 3. Base de datos

Usar **MongoDB Atlas** (o un Mongo accesible públicamente). `localhost` no existe
en Vercel.

- Configurar `MONGODB_URI` con la cadena de Atlas.
- Habilitar el acceso de red desde Vercel. Lo más simple es `0.0.0.0/0` en Atlas
  (con un usuario de base de datos con permisos solo sobre esta base).
- Elegir la región de la función Vercel cerca de la región de Atlas para reducir
  latencia.

La conexión se reutiliza entre invocaciones; no se abre una conexión nueva por
request.

## 4. Variables de entorno

Cargar en **Project → Settings → Environment Variables** (Production y Preview).

### Obligatorias

| Variable | Ejemplo |
| --- | --- |
| `NODE_ENV` | `production` |
| `MONGODB_URI` | `mongodb+srv://...` |
| `JWT_ACCESS_SECRET` | secreto largo y aleatorio |
| `JWT_REFRESH_SECRET` | otro secreto largo y aleatorio |
| `CLIENT_URL` | `https://tienda.tudominio.com` |
| `SERVER_PUBLIC_URL` | `https://api.tudominio.com` |
| `CLIENT_REVALIDATE_URL` | `https://tienda.tudominio.com/api/revalidate` |
| `REVALIDATE_SECRET` | mismo valor que en Netlify |
| `CRON_SECRET` | secreto largo para los cron jobs |

### Cookies y CORS

| Variable | Valor |
| --- | --- |
| `COOKIE_SAMESITE` | `lax` si cliente y API comparten dominio padre; `none` si son sitios distintos |
| `COOKIE_DOMAIN` | vacío (host-only) salvo que necesites compartir cookies entre subdominios |

`CLIENT_URL` acepta varios orígenes separados por coma. Tiene que coincidir
exactamente con el origen del navegador (sin barra final).

### Servicios

| Variable | Uso |
| --- | --- |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Imágenes |
| `MP_ACCESS_TOKEN`, `MP_PUBLIC_KEY`, `MP_WEBHOOK_SECRET` | Mercado Pago |
| `MP_WEBHOOK_URL` | URL pública del webhook (si queda vacía se arma con `SERVER_PUBLIC_URL`) |
| `MP_PREAPPROVAL_BACK_URL` | Vuelta después del preapproval |
| `MAIL_PROVIDER`, `RESEND_API_KEY` o `SMTP_*`, `MAIL_FROM` | Emails |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | SEO/contenido con IA y asistente virtual del chat de la tienda |
| `POS_SYNC_API_KEY` | Sincronización del POS |
| `GOOGLE_MAPS_API_KEY` / `MAPBOX_ACCESS_TOKEN` | Mapas y distancias |

### Scheduler

En Vercel dejar:

```env
SUBSCRIPTION_SCHEDULER_ENABLED=false
```

El scheduler diario se ejecuta por el cron job `/api/internal/cron/subscriptions`.
En local sigue funcionando con `node-cron`.

## 5. Cron jobs

`vercel.json` define dos ejecuciones diarias (Vercel usa UTC):

| Endpoint | Schedule | Hora Argentina |
| --- | --- | --- |
| `/api/internal/cron/orders` | `0 4 * * *` | 01:00 |
| `/api/internal/cron/subscriptions` | `0 11 * * *` | 08:00 |

Los endpoints aceptan `GET` y `POST` y validan:

```http
Authorization: Bearer <CRON_SECRET>
```

o el header `x-cron-secret`.

**Plan Hobby:** Vercel solo permite cron jobs una vez por día. El cron de pedidos
queda diario; si necesitás liberar stock cada 10 minutos, usá Vercel Pro con
`*/10 * * * *` o un servicio externo que llame al endpoint con el secreto.

## 6. Límites de Vercel

- **Body máximo:** 4.5 MB. La API limita las imágenes a 4 MB para dejar margen.
- **Duración:** hasta 300 segundos en Hobby.
- **Sin filesystem persistente:** las imágenes van a Cloudinary; no se guardan
  archivos locales.
- **Rate limiting:** `express-rate-limit` usa memoria por instancia. Para límites
  estrictos entre instancias, usar un store externo (Redis/Upstash).
- **Webhooks:** funcionan como cualquier endpoint HTTP; configurar la URL pública
  de Vercel en Mercado Pago.
- **Videos del hero:** se suben directo desde el navegador a Cloudinary con una
  firma temporal generada por la API (`POST /api/admin/media/signature`). Así no
  pasan por el límite de 4.5 MB de Vercel.
- **`sanitize-html`:** queda fijado en `2.17.0`. Las versiones `2.18+` usan
  `htmlparser2` 12, que es ESM-only y rompe el `require()` de CommonJS en Vercel
  con `ERR_REQUIRE_ESM`. No actualizar a `^2.18` sin migrar esa dependencia.

## 7. Seed y primer admin

No ejecutes el seed automáticamente en cada deploy. Para la primera carga:

1. Configurar `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`.
2. Ejecutar `npm run seed` localmente apuntando `MONGODB_URI` a Atlas, o correrlo
   una sola vez como tarea manual.
3. Verificar el login del admin.
4. No volver a correr el seed en producción sin revisar qué datos crea.

## 8. Checklist después del deploy

1. `GET /api/health` responde `ok`.
2. Login del admin desde el dominio de Netlify (cookies incluidas).
3. Lectura de productos desde el storefront.
4. Subida de una imagen de hasta 4 MB.
5. Crear una suscripción personalizada y verla en el admin.
6. Probar el webhook de Mercado Pago en sandbox.
7. Ejecutar manualmente los cron con el header del secreto.
8. Verificar el envío de emails.

## 9. Desarrollo local

```bash
npm install
npm run dev
```

El servidor local sigue usando `node-cron` y `app.listen`. El entry de Vercel
reutiliza el mismo `src/app.js`, así que no hay dos implementaciones distintas.
