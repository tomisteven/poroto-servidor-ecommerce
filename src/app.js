const express = require('express');
const mongoose = require('mongoose');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const morgan = require('morgan');

const env = require('./config/env');
const { connectDB } = require('./config/db');
const AppError = require('./utils/AppError');
const routes = require('./routes');
const sanitizeRequest = require('./middlewares/sanitize');
const countryAccess = require('./middlewares/countryAccess');
const { apiLimiter } = require('./middlewares/rateLimit');
const { notFoundHandler, errorHandler } = require('./middlewares/error');

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

const allowedOrigins = env.CLIENT_URL.split(',')
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      console.warn(
        `[cors] origen bloqueado: ${origin}. Permitidos: ${
          allowedOrigins.join(', ') || '(ninguno)'
        }`
      );
      return callback(new AppError('Origen no permitido por CORS.', 403, 'CORS_NOT_ALLOWED'));
    },
    credentials: true,
  })
);

app.get('/api/health', async (req, res) => {
  try {
    await connectDB();
    res.json({
      success: true,
      data: {
        status: 'ok',
        service: 'poroto-petshop-api',
        database: mongoose.connection.readyState === 1 ? 'connected' : 'unknown',
        timestamp: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error('[health] no se pudo conectar a MongoDB:', error.message);
    res.status(503).json({
      success: false,
      code: 'DATABASE_UNAVAILABLE',
      message: 'La API no pudo conectarse a la base de datos.',
      data: {
        status: 'degraded',
        service: 'poroto-petshop-api',
        database: 'disconnected',
        timestamp: new Date().toISOString(),
      },
    });
  }
});

if (env.NODE_ENV !== 'test') {
  if (env.NODE_ENV === 'production') {
    // No registrar query strings: los links de seguimiento y recuperación
    // pueden incluir email o tokens en la URL.
    morgan.token('safe-url', (req) => String(req.originalUrl || '').split('?')[0]);
    app.use(morgan(':method :safe-url :status :res[content-length] - :response-time ms'));
  } else {
    app.use(morgan('dev'));
  }
}

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));
app.use(cookieParser());
app.use(sanitizeRequest);

// La API no debe indexarse en buscadores. Además de responder JSON, puede
// recibir rastreos de prueba sobre la raíz; se los excluye explícitamente.
app.use((req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
});

app.get('/robots.txt', (req, res) => {
  res
    .type('text/plain')
    .set('Cache-Control', 'public, max-age=3600')
    .send('User-agent: *\nDisallow: /\n');
});

// En Vercel cada invocación puede reutilizar la conexión; connectDB es idempotente.
// Nos conectamos solo cuando entra una ruta /api y después del rate limit, así
// escaneos, 404 o pedidos frenados no abren conexiones a MongoDB.
const ensureDatabase = async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (error) {
    next(error);
  }
};

// Restricción geográfica: solo Argentina (excepto webhooks, cron, health y
// llamadas internas firmadas del storefront). Se evalúa antes del rate limit y
// de abrir conexiones a MongoDB para frenar tráfico extranjero cuanto antes.
app.use('/api', countryAccess);
app.use('/api', apiLimiter, ensureDatabase, routes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
