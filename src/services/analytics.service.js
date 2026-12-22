const crypto = require('crypto');
const net = require('net');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const PageView = require('../models/PageView');
const AnalyticsSettings = require('../models/AnalyticsSettings');

const TIME_ZONE = 'America/Argentina/Buenos_Aires';
const IGNORED_PATH_PREFIXES = ['/api', '/_next'];
const PRIVATE_PATH_PLACEHOLDERS = [
  [/^\/pedido\/[^/]+$/i, '/pedido/:pedido'],
  [/^\/seguimiento\/[^/]+$/i, '/seguimiento/:pedido'],
  [/^\/admin\/catalogo\/productos\/[a-f0-9]{24}$/i, '/admin/catalogo/productos/:id'],
];
const ASSET_PATH_RE =
  /\.(?:ico|png|jpe?g|gif|webp|avif|svg|css|js|mjs|map|xml|txt|webmanifest|json|woff2?|ttf|eot)$/i;
const BOT_USER_AGENT_RE =
  /(?:bot\b|crawler|spider|crawl|slurp|bingpreview|facebookexternalhit|embedly|quora link preview|pinterest|vkshare|telegrambot|discordbot|applebot|duckduckbot|baiduspider|yandexbot|semrushbot|ahrefsbot|mj12bot|dotbot|petalbot|headlesschrome|puppeteer|playwright|lighthouse|pagespeed|gtmetrix|curl\/|wget\/|python-requests|node-fetch|axios\/|go-http-client|postmanruntime|insomnia)/i;

const SOURCE_RULES = [
  [/^(?:.*\.)?google\.[a-z.]+$/, 'Google'],
  [/^(?:.*\.)?bing\.com$/, 'Bing'],
  [/^(?:.*\.)?duckduckgo\.com$/, 'DuckDuckGo'],
  [/^(?:.*\.)?(?:search\.)?yahoo\.com$/, 'Yahoo'],
  [/^(?:.*\.)?(?:instagram\.com|instagr\.am)$/, 'Instagram'],
  [/^(?:.*\.)?(?:facebook\.com|fb\.com|fb\.me)$/, 'Facebook'],
  [/^(?:.*\.)?(?:whatsapp\.com|wa\.me)$/, 'WhatsApp'],
  [/^(?:.*\.)?(?:twitter\.com|x\.com|t\.co)$/, 'X (Twitter)'],
  [/^(?:.*\.)?tiktok\.com$/, 'TikTok'],
  [/^(?:.*\.)?(?:youtube\.com|youtu\.be)$/, 'YouTube'],
  [/^(?:.*\.)?pinterest\.[a-z.]+$/, 'Pinterest'],
  [/^(?:.*\.)?linkedin\.com$/, 'LinkedIn'],
  [/^(?:.*\.)?threads\.(?:net|com)$/, 'Threads'],
];

const UTM_ALIASES = new Map([
  ['ig', 'Instagram'],
  ['instagram', 'Instagram'],
  ['instagram.com', 'Instagram'],
  ['fb', 'Facebook'],
  ['facebook', 'Facebook'],
  ['meta', 'Facebook'],
  ['google', 'Google'],
  ['google_ads', 'Google Ads'],
  ['wa', 'WhatsApp'],
  ['whatsapp', 'WhatsApp'],
  ['tiktok', 'TikTok'],
  ['email', 'Email'],
  ['newsletter', 'Email'],
  ['correo', 'Email'],
]);

const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function dayKey(date = new Date()) {
  const value = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(value.getTime())) return dayKey(new Date());
  const parts = dayFormatter.formatToParts(value).reduce((result, part) => {
    if (part.type !== 'literal') result[part.type] = part.value;
    return result;
  }, {});
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function clampDays(value) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return 30;
  return Math.min(Math.max(parsed, 1), 365);
}

function addDays(day, offset) {
  const base = Date.parse(`${day}T00:00:00Z`);
  return new Date(base + offset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function buildDayKeys(days, now = new Date()) {
  const today = dayKey(now);
  return Array.from({ length: days }, (_, index) => addDays(today, index - (days - 1)));
}

function normalizeTrackedPath(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const withoutQuery = raw.split(/[?#]/)[0];
  if (!withoutQuery.startsWith('/')) return '';

  let path = withoutQuery.replace(/\/{2,}/g, '/');
  if (path.length > 1) path = path.replace(/\/+$/, '');
  if (!path || path.length > 300) return '';
  if (/[\u0000-\u001f\u007f\s]/.test(path)) return '';

  const lower = path.toLowerCase();
  if (
    IGNORED_PATH_PREFIXES.some(
      (prefix) => lower === prefix || lower.startsWith(`${prefix}/`)
    )
  ) {
    return '';
  }
  // No se cuentan endpoints de API ni assets: el panel de estadísticas es de
  // la navegación web (todas las páginas, incluidas privadas y el panel).
  // Los identificadores sensibles se reemplazan por marcadores antes de guardar.
  for (const [pattern, replacement] of PRIVATE_PATH_PLACEHOLDERS) {
    if (pattern.test(path)) return replacement;
  }
  if (ASSET_PATH_RE.test(lower)) return '';
  return path;
}

function parseHostnames(value) {
  return String(value || '')
    .split(',')
    .map((item) => {
      const raw = item.trim();
      if (!raw) return '';
      try {
        return new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
      } catch (error) {
        return '';
      }
    })
    .filter(Boolean);
}

function getOwnHostnames() {
  return new Set([
    ...parseHostnames(env.CLIENT_URL),
    'porotopetshop.com.ar',
    'api.porotopetshop.com.ar',
  ]);
}

function parseReferrerHost(raw) {
  try {
    const url = new URL(String(raw || '').trim().slice(0, 1000));
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.hostname.toLowerCase().replace(/^www\./, '').slice(0, 120);
  } catch (error) {
    return '';
  }
}

function normalizeUtmSource(raw) {
  const value = String(raw || '').trim().toLowerCase().slice(0, 80);
  if (!value) return '';
  const cleaned = value
    .replace(/[^a-z0-9 _.-]/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const compact = cleaned.replace(/\s+/g, '_');
  if (UTM_ALIASES.has(cleaned)) return UTM_ALIASES.get(cleaned);
  if (UTM_ALIASES.has(compact)) return UTM_ALIASES.get(compact);
  const label = cleaned.replace(/\b\w/g, (char) => char.toUpperCase());
  return label.slice(0, 60);
}

function resolveTrafficSource(rawReferrer, utmSource) {
  const referrerHost = parseReferrerHost(rawReferrer);
  const utm = normalizeUtmSource(utmSource);
  if (utm) return { source: utm, referrerHost };
  if (!referrerHost) return { source: 'Directo', referrerHost: '' };
  if (getOwnHostnames().has(referrerHost)) return { source: 'Interno', referrerHost };
  for (const [pattern, label] of SOURCE_RULES) {
    if (pattern.test(referrerHost)) return { source: label, referrerHost };
  }
  return { source: referrerHost.slice(0, 80), referrerHost };
}

function classifySource(rawReferrer, utmSource) {
  return resolveTrafficSource(rawReferrer, utmSource).source;
}

function isBotUserAgent(userAgent) {
  const ua = String(userAgent || '').trim();
  if (!ua) return true;
  return BOT_USER_AGENT_RE.test(ua);
}

function detectDevice(userAgent) {
  const ua = String(userAgent || '');
  if (/ipad|tablet|playbook|silk|android(?!.*mobile)/i.test(ua)) return 'tablet';
  if (/mobile|iphone|ipod|android|windows phone|blackberry|opera mini/i.test(ua)) {
    return 'mobile';
  }
  if (!ua) return 'other';
  return 'desktop';
}

function cleanHeaderText(value, maxLength = 100) {
  let text = String(value ?? '').trim();
  if (!text) return '';
  try {
    text = decodeURIComponent(text);
  } catch (error) {
    // Si viene mal codificado, lo usamos tal cual.
  }
  return text
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, maxLength);
}

function normalizeIp(value) {
  let raw = String(value || '').trim();
  if (!raw) return '';
  if (raw.startsWith('::ffff:')) raw = raw.slice(7);
  raw = raw.split('%')[0];
  const family = net.isIP(raw);
  if (!family) return '';
  return family === 4 ? raw : raw.toLowerCase();
}

function ipv4ToInt(ip) {
  return ip
    .split('.')
    .reduce((total, part) => ((total << 8) | Number(part)) >>> 0, 0);
}

function normalizeIpRule(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;

  if (raw.includes('/')) {
    const parts = raw.split('/');
    if (parts.length !== 2) return null;
    const base = normalizeIp(parts[0]);
    const prefix = Number(parts[1]);
    if (!base || net.isIP(base) !== 4) return null;
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
    return {
      raw: `${base}/${prefix}`,
      ip: base,
      family: 4,
      prefix,
      value: ipv4ToInt(base),
    };
  }

  const ip = normalizeIp(raw);
  if (!ip) return null;
  const family = net.isIP(ip);
  return {
    raw: ip,
    ip,
    family,
    prefix: family === 4 ? 32 : 128,
    value: family === 4 ? ipv4ToInt(ip) : null,
  };
}

function ipMatchesRule(ipValue, ruleValue) {
  const ip = normalizeIp(ipValue);
  const rule =
    typeof ruleValue === 'string' ? normalizeIpRule(ruleValue) : ruleValue;
  if (!ip || !rule) return false;

  const family = net.isIP(ip);
  if (family !== rule.family) return false;

  if (family === 4) {
    const mask =
      rule.prefix === 0 ? 0 : (0xffffffff << (32 - rule.prefix)) >>> 0;
    return (ipv4ToInt(ip) & mask) === (rule.value & mask);
  }
  return ip === rule.ip;
}

function getEnvExcludedRules() {
  return String(env.ANALYTICS_EXCLUDED_IPS || '')
    .split(',')
    .map((item) => normalizeIpRule(item))
    .filter(Boolean);
}

async function getStoredExcludedIps() {
  const document = await AnalyticsSettings.findOne({ key: 'analytics' })
    .select('excludedIps')
    .lean();
  return Array.isArray(document?.excludedIps) ? document.excludedIps : [];
}

async function listExcludedIps() {
  const envRules = String(env.ANALYTICS_EXCLUDED_IPS || '')
    .split(',')
    .map((item) => normalizeIpRule(item)?.raw)
    .filter(Boolean);
  const storedRules = (await getStoredExcludedIps())
    .map((item) => normalizeIpRule(item)?.raw)
    .filter(Boolean);

  const seen = new Set();
  const items = [];
  for (const [ip, source] of [
    ...envRules.map((item) => [item, 'env']),
    ...storedRules.map((item) => [item, 'list']),
  ]) {
    if (!ip || seen.has(ip)) continue;
    seen.add(ip);
    items.push({ ip, source });
  }
  return items;
}

async function isExcludedIp(ipValue) {
  const ip = normalizeIp(ipValue);
  if (!ip) return false;
  const storedRules = (await getStoredExcludedIps())
    .map((item) => normalizeIpRule(item))
    .filter(Boolean);
  return [...getEnvExcludedRules(), ...storedRules].some((rule) =>
    ipMatchesRule(ip, rule)
  );
}

async function getExclusionSettings(ipValue) {
  const currentIp = normalizeIp(ipValue);
  const [currentIpExcluded, excludedIps] = await Promise.all([
    currentIp ? isExcludedIp(currentIp) : Promise.resolve(false),
    listExcludedIps(),
  ]);
  return { currentIp, currentIpExcluded, excludedIps };
}

async function addExcludedIp(rawValue) {
  const rule = normalizeIpRule(rawValue);
  if (!rule) {
    throw new AppError(
      'Ingresá una IP o rango IPv4 válido (por ejemplo 200.1.2.3 o 200.1.2.0/24).',
      422,
      'INVALID_EXCLUDED_IP'
    );
  }
  await AnalyticsSettings.findOneAndUpdate(
    { key: 'analytics' },
    {
      $addToSet: { excludedIps: rule.raw },
      $setOnInsert: { key: 'analytics' },
    },
    { upsert: true, setDefaultsOnInsert: true }
  );
  return rule.raw;
}

async function removeExcludedIp(rawValue) {
  const rule = normalizeIpRule(rawValue);
  if (!rule) {
    throw new AppError('La IP o rango no es válido.', 422, 'INVALID_EXCLUDED_IP');
  }
  await AnalyticsSettings.updateOne(
    { key: 'analytics' },
    { $pull: { excludedIps: rule.raw } }
  );
  return rule.raw;
}

function buildVisitorId(ip, userAgent) {
  const salt = String(env.ANALYTICS_HASH_SALT || env.JWT_ACCESS_SECRET || 'poroto-analytics');
  const normalizedIp = normalizeIp(ip) || String(ip || '');
  return crypto
    .createHmac('sha256', salt)
    .update(`${normalizedIp}|${String(userAgent || '')}`)
    .digest('hex')
    .slice(0, 32);
}

async function recordVisit({
  path,
  referrer = '',
  utmSource = '',
  userAgent = '',
  ip = '',
  country = '',
  city = '',
  now = new Date(),
} = {}) {
  const safePath = normalizeTrackedPath(path);
  if (!safePath) return { recorded: false, reason: 'ignored_path' };
  if (isBotUserAgent(userAgent)) return { recorded: false, reason: 'bot' };
  if (await isExcludedIp(ip)) return { recorded: false, reason: 'excluded_ip' };

  const { source, referrerHost } = resolveTrafficSource(referrer, utmSource);
  const document = await PageView.create({
    path: safePath,
    source,
    referrerHost,
    device: detectDevice(userAgent),
    country: cleanHeaderText(country, 8).toUpperCase(),
    city: cleanHeaderText(city, 100),
    visitorId: buildVisitorId(ip, userAgent),
    day: dayKey(now),
  });

  return { recorded: true, id: String(document._id) };
}

async function getSummary({ days = 30, now = new Date() } = {}) {
  const safeDays = clampDays(days);
  const dayKeys = buildDayKeys(safeDays, now);
  const from = dayKeys[0];
  const to = dayKeys[dayKeys.length - 1];
  const match = { day: { $gte: from, $lte: to } };

  const [dailyRows, visitorIds, topPageRows, sourceRows, deviceRows, locationRows] =
    await Promise.all([
      PageView.aggregate([
        { $match: match },
        {
          $group: {
            _id: '$day',
            pageViews: { $sum: 1 },
            visitorSet: { $addToSet: '$visitorId' },
          },
        },
        { $project: { pageViews: 1, visitors: { $size: '$visitorSet' } } },
      ]),
      PageView.distinct('visitorId', match),
      PageView.aggregate([
        { $match: match },
        {
          $group: {
            _id: '$path',
            pageViews: { $sum: 1 },
            visitorSet: { $addToSet: '$visitorId' },
          },
        },
        { $project: { pageViews: 1, visitors: { $size: '$visitorSet' } } },
        { $sort: { pageViews: -1, _id: 1 } },
        { $limit: 12 },
      ]),
      PageView.aggregate([
        { $match: match },
        { $group: { _id: '$source', pageViews: { $sum: 1 } } },
        { $sort: { pageViews: -1, _id: 1 } },
        { $limit: 10 },
      ]),
      PageView.aggregate([
        { $match: match },
        { $group: { _id: '$device', pageViews: { $sum: 1 } } },
        { $sort: { pageViews: -1, _id: 1 } },
      ]),
      PageView.aggregate([
        {
          $match: {
            ...match,
            $or: [{ country: { $nin: ['', null] } }, { city: { $nin: ['', null] } }],
          },
        },
        {
          $group: {
            _id: { country: '$country', city: '$city' },
            pageViews: { $sum: 1 },
          },
        },
        { $sort: { pageViews: -1 } },
        { $limit: 10 },
      ]),
    ]);

  const dailyMap = new Map(dailyRows.map((row) => [row._id, row]));
  const daily = dayKeys.map((date) => {
    const row = dailyMap.get(date);
    return {
      date,
      pageViews: row?.pageViews || 0,
      visitors: row?.visitors || 0,
    };
  });

  const current = dailyMap.get(to) || { pageViews: 0, visitors: 0 };
  const totalPageViews = daily.reduce((total, day) => total + day.pageViews, 0);
  const totalVisitors = visitorIds.length;

  return {
    days: safeDays,
    from,
    to,
    totals: {
      pageViews: totalPageViews,
      visitors: totalVisitors,
      avgDaily: safeDays ? Math.round((totalPageViews / safeDays) * 10) / 10 : 0,
      pagesPerVisitor: totalVisitors
        ? Math.round((totalPageViews / totalVisitors) * 10) / 10
        : 0,
      todayPageViews: current.pageViews,
      todayVisitors: current.visitors,
    },
    daily,
    topPages: topPageRows.map((row) => ({
      path: row._id,
      pageViews: row.pageViews,
      visitors: row.visitors,
    })),
    sources: sourceRows.map((row) => ({
      source: row._id || 'Directo',
      pageViews: row.pageViews,
    })),
    devices: deviceRows.map((row) => ({
      device: row._id || 'other',
      pageViews: row.pageViews,
    })),
    locations: locationRows.map((row) => ({
      country: row._id?.country || '',
      city: row._id?.city || '',
      pageViews: row.pageViews,
    })),
  };
}

module.exports = {
  TIME_ZONE,
  dayKey,
  clampDays,
  buildDayKeys,
  normalizeTrackedPath,
  normalizeUtmSource,
  classifySource,
  resolveTrafficSource,
  normalizeIp,
  normalizeIpRule,
  ipMatchesRule,
  listExcludedIps,
  isExcludedIp,
  getExclusionSettings,
  addExcludedIp,
  removeExcludedIp,
  isBotUserAgent,
  detectDevice,
  buildVisitorId,
  recordVisit,
  getSummary,
};
