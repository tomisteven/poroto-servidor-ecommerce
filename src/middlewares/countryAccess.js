const env = require('../config/env');
const { timingSafeEqualStrings } = require('../utils/safeCompare');

const COUNTRY_HEADER = 'x-vercel-ip-country';
const INTERNAL_HEADER = 'x-poroto-internal';

const ALLOWED_COUNTRIES = new Set(
  String(env.ALLOWED_COUNTRY_CODES || 'AR')
    .split(',')
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean)
);

// Rutas que deben seguir disponibles desde cualquier país:
// - Webhook de Mercado Pago: lo llama Mercado Pago desde sus servidores y ya
//   valida su propia firma criptográfica.
// - Cron interno de Vercel: protegido por CRON_SECRET.
// - Health check: no expone datos.
// - Redirects públicos: los necesita el proxy de Netlify para resolver redirecciones.
const EXEMPT_PATHS = [
  /^\/api\/payments\/mercadopago\/webhook\/?$/i,
  /^\/api\/internal\/cron(?:\/|$)/i,
  /^\/api\/health\/?$/i,
  /^\/api\/storefront\/redirects\/?$/i,
];

function requestPath(req) {
  const raw = String(req.originalUrl || req.url || '').split('?')[0];
  if (raw.length > 1) return raw.replace(/\/+$/, '');
  return raw;
}

function hasValidInternalSecret(req) {
  const provided = req.get(INTERNAL_HEADER) || '';
  const expected = env.REVALIDATE_SECRET || '';
  return Boolean(provided && expected && timingSafeEqualStrings(provided, expected));
}

function countryAccess(req, res, next) {
  // Los preflight CORS no llevan datos ni sesión.
  if (String(req.method || '').toUpperCase() === 'OPTIONS') return next();

  if (hasValidInternalSecret(req)) return next();

  const path = requestPath(req);
  if (EXEMPT_PATHS.some((pattern) => pattern.test(path))) return next();

  const country = String(req.get(COUNTRY_HEADER) || '')
    .trim()
    .toUpperCase();

  // En desarrollo local o pruebas el header de Vercel no existe; en producción
  // Vercel lo completa siempre con el país real del visitante.
  if (!country) return next();
  if (ALLOWED_COUNTRIES.has(country)) return next();

  res.set('Cache-Control', 'no-store');
  return res.status(403).json({
    success: false,
    code: 'COUNTRY_NOT_ALLOWED',
    message: 'Este servicio está disponible solo para Argentina.',
  });
}

module.exports = countryAccess;
module.exports.countryAccess = countryAccess;
module.exports.ALLOWED_COUNTRIES = ALLOWED_COUNTRIES;
module.exports.EXEMPT_PATHS = EXEMPT_PATHS;
