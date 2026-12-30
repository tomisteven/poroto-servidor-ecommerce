#!/usr/bin/env node
/**
 * Informe liviano de Google Search Console (Search Analytics API).
 *
 * Uso:
 *   node src/scripts/gsc-report.js --days=28
 *   node src/scripts/gsc-report.js --days=28 --out=./gsc-report.json
 *
 * Variables de entorno:
 *   GSC_SITE_URL=sc-domain:porotopetshop.com.ar
 *   GOOGLE_APPLICATION_CREDENTIALS=/ruta/al/service-account.json
 *   (o GOOGLE_SERVICE_ACCOUNT_EMAIL + GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY)
 *
 * La service account debe tener acceso de lectura en la propiedad de
 * Search Console y la API "Google Search Console API" debe estar habilitada
 * en el proyecto de Google Cloud.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API_BASE = 'https://www.googleapis.com/webmasters/v3';
const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const DEFAULT_SITE = 'sc-domain:porotopetshop.com.ar';

function argValue(name, fallback = '') {
  const prefix = `--${name}=`;
  const arg = process.argv.slice(2).find((item) => item.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : fallback;
}

const DAYS = Math.min(Math.max(Number(argValue('days', '28')) || 28, 1), 180);
const LAG_DAYS = Math.min(Math.max(Number(argValue('lag', '3')) || 0, 0), 14);
const ROWS = Math.min(Math.max(Number(argValue('rows', '50')) || 50, 5), 200);
const SITE_URL = String(argValue('site', process.env.GSC_SITE_URL || DEFAULT_SITE)).trim();
const OUT_FILE = String(argValue('out', '')).trim();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function dateKey(date) {
  return date.toISOString().slice(0, 10);
}

function formatNumber(value, digits = 2) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.round(number * 10 ** digits) / 10 ** digits;
}

function loadServiceAccount() {
  let email = String(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim();
  let privateKey = String(process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || '').trim();
  const credentialsPath = String(process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim();

  if ((!email || !privateKey) && credentialsPath) {
    const resolved = path.isAbsolute(credentialsPath)
      ? credentialsPath
      : path.resolve(__dirname, '../..', credentialsPath);
    if (!fs.existsSync(resolved)) {
      throw new Error(
        'No se encontró el archivo de credenciales indicado en GOOGLE_APPLICATION_CREDENTIALS.'
      );
    }
    const file = JSON.parse(fs.readFileSync(resolved, 'utf8'));
    email = email || file.client_email || '';
    privateKey = privateKey || file.private_key || '';
  }

  if (!email || !privateKey) return null;
  return { email, privateKey: privateKey.replace(/\\n/g, '\n') };
}

function buildSignedJwt(email, privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iss: email,
      scope: SCOPE,
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    })
  ).toString('base64url');
  const unsigned = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  return `${unsigned}.${signer.sign(privateKey, 'base64url')}`;
}

async function getAccessToken(credentials) {
  let assertion;
  try {
    assertion = buildSignedJwt(credentials.email, credentials.privateKey);
  } catch (error) {
    throw new Error('La clave privada de la service account de Google no es válida.');
  }
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    throw new Error(
      `No se pudo autenticar con Google (${response.status}): ${
        data.error_description || data.error || 'sin detalle'
      }`
    );
  }
  return data.access_token;
}

async function apiRequest(url, { method = 'GET', token, body, retries = 2 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    let response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(25000),
      });
    } catch (error) {
      lastError = new Error(`Error de red con Google: ${error.message}`);
      if (attempt < retries) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      throw lastError;
    }

    const text = await response.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch (error) {
      json = null;
    }
    if (response.ok) return json;

    const message = json?.error?.message || text.slice(0, 400) || response.statusText;
    const error = new Error(`HTTP ${response.status}: ${message}`);
    error.status = response.status;
    if ((response.status === 429 || response.status >= 500) && attempt < retries) {
      await sleep(1200 * (attempt + 1));
      continue;
    }
    throw error;
  }
  throw lastError;
}

function mapRow(row) {
  const [first, second] = row.keys || [];
  return {
    ...(first !== undefined ? { key: first } : {}),
    ...(second !== undefined ? { page: second } : {}),
    clicks: Math.round(Number(row.clicks) || 0),
    impressions: Math.round(Number(row.impressions) || 0),
    ctr: formatNumber((Number(row.ctr) || 0) * 100, 2),
    position: formatNumber(row.position, 1),
  };
}

function metricSummary(row) {
  if (!row) return { clicks: 0, impressions: 0, ctr: 0, position: 0 };
  return {
    clicks: Math.round(Number(row.clicks) || 0),
    impressions: Math.round(Number(row.impressions) || 0),
    ctr: formatNumber((Number(row.ctr) || 0) * 100, 2),
    position: formatNumber(row.position, 1),
  };
}

async function queryAnalytics(token, body) {
  const url = `${API_BASE}/sites/${encodeURIComponent(SITE_URL)}/searchAnalytics/query`;
  const data = await apiRequest(url, { method: 'POST', token, body });
  return Array.isArray(data?.rows) ? data.rows : [];
}

(async () => {
  const credentials = loadServiceAccount();
  if (!credentials) {
    console.log(
      JSON.stringify(
        {
          ok: false,
          configured: false,
          siteUrl: SITE_URL,
          message:
            'Search Console API no configurada: faltan credenciales de service account en server/.env.',
        },
        null,
        2
      )
    );
    return;
  }

  const end = new Date();
  end.setUTCHours(0, 0, 0, 0);
  end.setUTCDate(end.getUTCDate() - LAG_DAYS);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - (DAYS - 1));
  const prevEnd = new Date(start);
  prevEnd.setUTCDate(prevEnd.getUTCDate() - 1);
  const prevStart = new Date(prevEnd);
  prevStart.setUTCDate(prevStart.getUTCDate() - (DAYS - 1));

  const period = { startDate: dateKey(start), endDate: dateKey(end) };
  const previousPeriod = { startDate: dateKey(prevStart), endDate: dateKey(prevEnd) };

  const token = await getAccessToken(credentials);

  let sitemaps = null;
  let sitemapsError = '';
  try {
    const data = await apiRequest(
      `${API_BASE}/sites/${encodeURIComponent(SITE_URL)}/sitemaps`,
      { token }
    );
    sitemaps = (data?.sitemap || []).map((item) => ({
      path: item.path,
      lastDownloaded: item.lastDownloaded || null,
      errors: Number(item.errors) || 0,
      warnings: Number(item.warnings) || 0,
      isPending: Boolean(item.isPending),
      isSitemapsIndex: Boolean(item.isSitemapsIndex),
    }));
  } catch (error) {
    sitemapsError = error.message;
  }

  const [totalsRows, previousTotalsRows, topQueryRows, topPageRows, queryPageRows] =
    await Promise.all([
      queryAnalytics(token, { ...period }),
      queryAnalytics(token, { ...previousPeriod }),
      queryAnalytics(token, { ...period, dimensions: ['query'], rowLimit: ROWS }),
      queryAnalytics(token, { ...period, dimensions: ['page'], rowLimit: ROWS }),
      queryAnalytics(token, {
        ...period,
        dimensions: ['query', 'page'],
        rowLimit: Math.min(ROWS * 2, 500),
      }),
    ]);

  const topQueries = topQueryRows.map(mapRow);
  const topPages = topPageRows.map(mapRow).map((row) => {
    try {
      const url = new URL(row.key);
      return { ...row, key: `${url.pathname}${url.search}`, fullUrl: url.toString() };
    } catch (error) {
      return row;
    }
  });
  const queryPages = queryPageRows.map(mapRow);

  const opportunities = {
    lowCtrQueries: topQueries
      .filter((item) => item.impressions >= 20 && item.ctr < 4 && item.position <= 15)
      .slice(0, 12),
    nearTopQueries: topQueries
      .filter((item) => item.position > 3 && item.position <= 20 && item.impressions >= 10)
      .slice(0, 12),
  };

  const output = {
    ok: true,
    configured: true,
    siteUrl: SITE_URL,
    generatedAt: new Date().toISOString(),
    period,
    previousPeriod,
    totals: metricSummary(totalsRows[0]),
    previousTotals: metricSummary(previousTotalsRows[0]),
    topQueries,
    topPages,
    queryPages,
    opportunities,
    sitemaps,
    ...(sitemapsError ? { sitemapsError } : {}),
    notes:
      'ctr está en porcentaje (0-100) y position es la posición media de Search Console. Datos con demora habitual de 2-3 días.',
  };

  const text = JSON.stringify(output, null, 2);
  if (OUT_FILE) fs.writeFileSync(path.resolve(OUT_FILE), `${text}\n`, 'utf8');
  console.log(text);
})().catch((error) => {
  console.log(
    JSON.stringify(
      {
        ok: false,
        configured: true,
        siteUrl: SITE_URL,
        error: error.message || 'Error desconocido consultando Search Console.',
        ...(error.status ? { status: error.status } : {}),
        hint:
          'Verificá que la API "Google Search Console API" esté habilitada en el proyecto de Google Cloud y que la service account esté agregada como usuario en la propiedad de Search Console.',
      },
      null,
      2
    )
  );
  process.exitCode = 1;
});
