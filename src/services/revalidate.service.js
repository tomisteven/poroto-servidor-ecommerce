const env = require('../config/env');

async function revalidate(tags = [], paths = []) {
  if (!env.CLIENT_REVALIDATE_URL) return { ok: false, reason: 'NOT_CONFIGURED' };

  try {
    const response = await fetch(env.CLIENT_REVALIDATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: env.REVALIDATE_SECRET,
        tags: [...new Set(tags.filter(Boolean))],
        paths: [...new Set(paths.filter(Boolean))],
      }),
      signal: AbortSignal.timeout(5000),
    });
    return { ok: response.ok, status: response.status };
  } catch (error) {
    console.error('[revalidate] no se pudo notificar al frontend:', error.message);
    return { ok: false, reason: 'REQUEST_ERROR' };
  }
}

module.exports = { revalidate };
