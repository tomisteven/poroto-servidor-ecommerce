# Server — API Poroto Petshop

API REST en Express + MongoDB/Mongoose.

## Scripts

```bash
npm run dev     # nodemon
npm start       # producción
npm run seed    # datos de ejemplo
npm test        # Jest: tokens, roles y validadores
```

## Deploy

La API está preparada para Vercel como función serverless. Ver
[`DEPLOY.md`](./DEPLOY.md) para variables, MongoDB Atlas, cookies, cron jobs y
checklist de producción.

## Variables

Copiar `.env.example` a `.env`. Las variables se validan con Zod al arrancar (`src/config/env.js`).

## Estructura

```text
src/
├── config/        env, db, constantes
├── controllers/   auth, admin, public
├── middlewares/   auth, authorize, validate, rateLimit, sanitize, error
├── models/        18 modelos Mongoose
├── routes/        auth, admin, public
├── scripts/       seed
├── services/      auth, audit, settings, navigation
├── utils/         AppError, asyncHandler, cookies, tokens
├── validators/    esquemas Zod
├── app.js         app Express (entry en Vercel)
├── local.js       arranque local con puerto y node-cron
└── server.js      alias de exportación para Vercel

tests/             unitarios de tokens, authorize y validadores
```

## Autenticación

- `accessToken` (15 min) y `refreshToken` (7 días) en cookies httpOnly.
- La cookie de refresh sólo se envía a `/api/auth`; la de acceso a todo el sitio.
- El refresh token se guarda hasheado (SHA-256) en el usuario y rota en cada uso.
- Si se detecta reutilización de un refresh token, se revocan todas las sesiones.
- En producción con dominios distintos: `COOKIE_SAMESITE=none`.

## Respuestas

Éxito:

```json
{ "success": true, "data": { } }
```

Error:

```json
{ "success": false, "message": "Mensaje amigable", "code": "CODE", "details": { } }
```

## Seed

`npm run seed` crea:

- Usuario admin (`ADMIN_EMAIL` / `ADMIN_PASSWORD`).
- `SiteSettings` y `ThemeSettings`.
- Categorías, marcas, etiquetas.
- Productos unit y bulk con relación bolsa/fraccionado.
- Banners, secciones de home, páginas, blog, FAQs, menús, cupón y redirección.

Es idempotente: usa `findOne` antes de crear y no pisa cambios existentes.
