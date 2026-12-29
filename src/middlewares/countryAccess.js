const env = require('../config/env');
const { timingSafeEqualStrings } = require('../utils/safeCompare');

const INTERNAL_HEADER = 'x-poroto-internal';
const COUNTRY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const FAILURE_CACHE_TTL_MS = 5 * 60 * 1000;
const LOOKUP_TIMEOUT_MS = 1800;
const MAX_CACHE_ENTRIES = 5000;

const ALLOWED_COUNTRIES = new Set(
  String(env.ALLOWED_COUNTRY_CODES || 'AR')
    .split(',')
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean)
);

// Rutas que deben seguir disponibles desde cualquier país:
// - Webhook de Mercado Pago: lo llama Mercado Pago desde sus servidores y ya
//   valida su propia firma criptográfica.
// - Cron interno: protegido por CRON_SECRET.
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

function normalizeIp(value) {
  let ip = String(value || '').trim();
  if (!ip) return '';
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (ip.includes('%')) ip = ip.split('%')[0];
  return ip;
}

function isPrivateIp(ip) {
  if (!ip) return true;
  if (ip === '::' || ip === '::1' || ip === '0:0:0:0:0:0:0:1') return true;
  if (/^(?:fc|fd|fe8|fe9|fea|feb|ff)[0-9a-f]{0,2}:/i.test(ip)) return true;
  if (/^(?:0|10|127)\./.test(ip)) return true;
  if (/^192\.168\./.test(ip)) return true;
  if (/^169\.254\./.test(ip)) return true;
  const match = /^172\.(\d+)\./.exec(ip);
  if (match && Number(match[1]) >= 16 && Number(match[1]) <= 31) return true;
  return false;
}

async function fetchJson(url, timeoutMs = LOOKUP_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function defaultLookupCountry(ip) {
  const encoded = encodeURIComponent(ip);

  const primary = await fetchJson(`https://api.country.is/${encoded}`);
  let code = String(primary?.country || '').trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(code)) return code;

  const fallback = await fetchJson(`https://ipwho.is/${encoded}`);
  if (fallback?.success !== false) {
    code = String(fallback?.country_code || '').trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(code)) return code;
  }

  return '';
}

function createCountryAccess({
  lookup = defaultLookupCountry,
  allowedCountries = ALLOWED_COUNTRIES,
  successTtlMs = COUNTRY_CACHE_TTL_MS,
  failureTtlMs = FAILURE_CACHE_TTL_MS,
  now = () => Date.now(),
} = {}) {
  const cache = new Map();

  function saveInCache(ip, country) {
    if (cache.size >= MAX_CACHE_ENTRIES && !cache.has(ip)) {
      const currentTime = now();
      for (const [key, entry] of cache) {
        if (entry.expiresAt <= currentTime) cache.delete(key);
      }
      while (cache.size >= MAX_CACHE_ENTRIES) {
        cache.delete(cache.keys().next().value);
      }
    }
    cache.set(ip, {
      country,
      expiresAt: now() + (country ? successTtlMs : failureTtlMs),
    });
  }

  return async function countryAccess(req, res, next) {
    // Los preflight CORS no llevan datos ni sesión.
    if (String(req.method || '').toUpperCase() === 'OPTIONS') return next();

    if (hasValidInternalSecret(req)) return next();

    const path = requestPath(req);
    if (EXEMPT_PATHS.some((pattern) => pattern.test(path))) return next();

    const ip = normalizeIp(req.ip || req.socket?.remoteAddress || '');
    if (!ip || isPrivateIp(ip)) return next();

    const cached = cache.get(ip);
    let country = '';

    if (cached && cached.expiresAt > now()) {
      country = cached.country;
    } else {
      try {
        country = String((await lookup(ip)) || '')
          .trim()
          .toUpperCase();
      } catch (error) {
        country = '';
      }
      if (!/^[A-Z]{2}$/.test(country)) country = '';
      saveInCache(ip, country);
    }

    // Si el servicio de geolocalización falla, no bloqueamos compras legítimas.
    // El bloqueo principal del sitio ya se hace en el edge de Netlify.
    if (!country) return next();
    if (allowedCountries.has(country)) return next();

    res.set('Cache-Control', 'no-store');
    return res.status(403).json({
      success: false,
      code: 'COUNTRY_NOT_ALLOWED',
      message: 'Este servicio está disponible solo para Argentina.',
    });
  };
}

const countryAccess = createCountryAccess();

module.exports = countryAccess;
module.exports.createCountryAccess = createCountryAccess;
module.exports.resolveClientIp = normalizeIp;
module.exports.isPrivateIp = isPrivateIp;
module.exports.ALLOWED_COUNTRIES = ALLOWED_COUNTRIES;
module.exports.EXEMPT_PATHS = EXEMPT_PATHS;
