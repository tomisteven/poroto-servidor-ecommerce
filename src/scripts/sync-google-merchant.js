/**
 * Sincroniza los productos activos de Poroto Petshop con Google Merchant Center
 * usando la Merchant API (productInputs.insert).
 *
 * Uso:
 *   node src/scripts/sync-google-merchant.js --dry-run
 *       Previsualiza qué se subiría (no necesita credenciales).
 *   node src/scripts/sync-google-merchant.js --apply
 *       Autentica con la service account y sube/actualiza todos los productos.
 *   node src/scripts/sync-google-merchant.js --apply --limit=5 --concurrency=2
 *   node src/scripts/sync-google-merchant.js --apply --slug=old-prince-premium-adulto-para-gato
 *   node src/scripts/sync-google-merchant.js --register-developer --email=tu@email.com
 *       Registro único del proyecto de Google Cloud en Merchant Center.
 *
 * Variables de entorno necesarias para --apply / --register-developer:
 *   GOOGLE_MERCHANT_ACCOUNT_ID
 *   GOOGLE_APPLICATION_CREDENTIALS (ruta al JSON de la service account)
 *     o bien GOOGLE_SERVICE_ACCOUNT_EMAIL + GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY
 *   GOOGLE_MERCHANT_DATA_SOURCE_ID (opcional: si falta, se busca o crea uno)
 *
 * La service account debe estar agregada como usuario Admin en Merchant Center
 * y el proyecto de Google Cloud registrado con --register-developer.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const env = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const Product = require('../models/Product');
const Brand = require('../models/Brand');
const Category = require('../models/Category');

const API_BASE = 'https://merchantapi.googleapis.com';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/content';

const GOOGLE_CATEGORY_BY_SLUG = {
  'alimentos-para-gatos': 'Animals & Pet Supplies > Pet Supplies > Cat Supplies > Cat Food',
  'alimentos-para-perros': 'Animals & Pet Supplies > Pet Supplies > Dog Supplies > Dog Food',
};

const args = process.argv.slice(2);
const hasFlag = (name) => args.includes(name);
const argValue = (name, fallback = '') => {
  const withEq = args.find((arg) => arg.startsWith(`${name}=`));
  if (withEq) return withEq.slice(name.length + 1);
  const index = args.indexOf(name);
  if (index >= 0 && args[index + 1] && !args[index + 1].startsWith('--')) return args[index + 1];
  return fallback;
};

const DRY_RUN = hasFlag('--dry-run') || !hasFlag('--apply');
const LIMIT = Math.max(0, Number(argValue('--limit', '0')) || 0);
const CONCURRENCY = Math.min(10, Math.max(1, Number(argValue('--concurrency', '4')) || 4));
const ONLY_SLUG = argValue('--slug', '').trim();
const REGISTER_DEVELOPER = hasFlag('--register-developer');
const DEVELOPER_EMAIL = argValue('--email', env.GOOGLE_MERCHANT_DEVELOPER_EMAIL || '').trim();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function trimText(value, maxLength) {
  const text = String(value || '').trim();
  if (!maxLength || text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1).trim()}…`;
}

function decodeEntities(value) {
  const entities = {
    '&nbsp;': ' ',
    '&amp;': '&',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&lt;': '<',
    '&gt;': '>',
    '&aacute;': 'á',
    '&eacute;': 'é',
    '&iacute;': 'í',
    '&oacute;': 'ó',
    '&uacute;': 'ú',
    '&ntilde;': 'ñ',
    '&Aacute;': 'Á',
    '&Eacute;': 'É',
    '&Iacute;': 'Í',
    '&Oacute;': 'Ó',
    '&Uacute;': 'Ú',
    '&Ntilde;': 'Ñ',
    '&uuml;': 'ü',
  };
  return String(value || '').replace(/&[a-z#0-9]+;/gi, (match) => {
    const key = match.toLowerCase();
    if (entities[key]) return entities[key];
    const numeric = match.match(/^&#(\d+);$/);
    if (numeric) {
      try {
        return String.fromCodePoint(Number(numeric[1]));
      } catch (_) {
        return match;
      }
    }
    return match;
  });
}

function htmlToPlainText(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr|blockquote)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function money(amount, currencyCode) {
  return {
    amountMicros: String(Math.round(Number(amount) * 1000000)),
    currencyCode,
  };
}

// Merchant API acepta como máximo 50 caracteres en offerId (atributo [id]).
// Si el slug es más largo, lo acortamos con un hash estable para que el mismo
// producto conserve siempre el mismo offerId entre sincronizaciones.
const MAX_OFFER_ID_LENGTH = 50;
function offerIdForSlug(slug) {
  const value = String(slug || '').trim();
  if (value.length <= MAX_OFFER_ID_LENGTH) return value;
  const hash = crypto.createHash('sha1').update(value).digest('hex').slice(0, 8);
  return `${value.slice(0, MAX_OFFER_ID_LENGTH - hash.length - 1)}-${hash}`;
}

function merchantImageUrl(url) {
  const value = String(url || '').trim();
  if (!value) return '';
  try {
    const parsed = new URL(value);
    // Cloudinary entrega JPG si se cambia la extensión; es el formato más seguro para Merchant.
    if (parsed.hostname === 'res.cloudinary.com' && /\.(avif|webp|heic)$/i.test(parsed.pathname)) {
      parsed.pathname = parsed.pathname.replace(/\.(avif|webp|heic)$/i, '.jpg');
      return parsed.toString();
    }
    return value;
  } catch (_) {
    return value;
  }
}

function sortedImages(product) {
  return (product.images || [])
    .map((image, index) => ({ ...image, _index: index, url: merchantImageUrl(image?.url) }))
    .filter((image) => image && String(image.url || '').trim())
    .sort((a, b) => {
      const orderDiff = Number(a.order ?? a._index) - Number(b.order ?? b._index);
      if (orderDiff !== 0) return orderDiff;
      return Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary));
    });
}

function resolvePriceAndStock(product, now = new Date()) {
  const activeOptions = (product.options || []).filter(
    (option) => option && option.isActive !== false && Number(option.price) > 0
  );

  if (activeOptions.length > 0) {
    const price = Math.min(...activeOptions.map((option) => Math.round(Number(option.price))));
    const inStock = activeOptions.some((option) =>
      option.stock === null || option.stock === undefined
        ? Number(product.stock) > 0
        : Number(option.stock) > 0
    );
    return { price, inStock };
  }

  const basePrice =
    product.type === 'bulk' ? Number(product.pricePerKg) || 0 : Number(product.price) || 0;
  let price = basePrice;
  if (product.type === 'unit' && product.offerPrice !== null && product.offerPrice !== undefined) {
    const startsOk = !product.offerStartsAt || new Date(product.offerStartsAt) <= now;
    const endsOk = !product.offerEndsAt || new Date(product.offerEndsAt) >= now;
    const offer = Number(product.offerPrice) || 0;
    if (startsOk && endsOk && offer > 0 && offer < basePrice) price = offer;
  }
  const stock = product.type === 'bulk' ? Number(product.stockKg) || 0 : Number(product.stock) || 0;
  return { price: Math.round(price), inStock: stock > 0 };
}

function buildProductInput(product, { now = new Date() } = {}) {
  const title = trimText(product.name, 150);
  if (!title) return { skipped: 'sin nombre' };

  const images = sortedImages(product);
  const imageLink = images.find((image) => image.isPrimary)?.url || images[0]?.url || '';
  if (!imageLink) return { skipped: 'sin imagen' };

  const { price, inStock } = resolvePriceAndStock(product, now);
  if (!(price > 0)) return { skipped: 'sin precio' };

  const category =
    product.category && product.category.name ? product.category : null;
  const categorySlug = category?.slug || '';
  const brandName =
    product.brand && product.brand.name ? String(product.brand.name).trim() : '';

  const longDescription = htmlToPlainText(product.description);
  const shortDescription = htmlToPlainText(product.shortDescription);
  const description =
    trimText(
      longDescription ||
        shortDescription ||
        `${title}. ${category?.name || 'Producto'} disponible en Poroto Petshop.`,
      5000
    ) || title;

  const attributes = {
    title,
    description,
    link: `${env.GOOGLE_MERCHANT_SITE_URL.replace(/\/+$/, '')}/producto/${product.slug}`,
    imageLink,
    availability: inStock ? 'IN_STOCK' : 'OUT_OF_STOCK',
    price: money(price, env.GOOGLE_MERCHANT_CURRENCY),
    condition: 'NEW',
    identifierExists: false,
  };

  const additionalImages = images
    .filter((image) => image.url !== imageLink)
    .map((image) => image.url)
    .filter(Boolean)
    .slice(0, 10);
  if (additionalImages.length) attributes.additionalImageLinks = additionalImages;
  if (brandName) attributes.brand = brandName;
  if (category?.name) attributes.productTypes = [category.name];
  if (GOOGLE_CATEGORY_BY_SLUG[categorySlug]) {
    attributes.googleProductCategory = GOOGLE_CATEGORY_BY_SLUG[categorySlug];
  }

  return {
    offerId: offerIdForSlug(product.slug),
    contentLanguage: env.GOOGLE_MERCHANT_CONTENT_LANGUAGE,
    feedLabel: env.GOOGLE_MERCHANT_FEED_LABEL,
    productAttributes: attributes,
    media: {
      imageCount: images.length,
      optionCount: (product.options || []).filter((o) => o && o.isActive !== false).length,
    },
  };
}

function loadServiceAccount() {
  let email = String(env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim();
  let privateKey = String(env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || '').trim();
  const credentialsPath = String(env.GOOGLE_APPLICATION_CREDENTIALS || '').trim();

  if ((!email || !privateKey) && credentialsPath) {
    const resolved = path.isAbsolute(credentialsPath)
      ? credentialsPath
      : path.resolve(__dirname, '../..', credentialsPath);
    const file = JSON.parse(fs.readFileSync(resolved, 'utf8'));
    email = email || file.client_email || '';
    privateKey = privateKey || file.private_key || '';
  }

  if (!email || !privateKey) {
    throw new Error(
      'Faltan credenciales de Google. Configurá GOOGLE_APPLICATION_CREDENTIALS (ruta al JSON de la service account) o GOOGLE_SERVICE_ACCOUNT_EMAIL + GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY.'
    );
  }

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
  const signature = signer.sign(privateKey, 'base64url');
  return `${unsigned}.${signature}`;
}

async function getAccessToken() {
  const { email, privateKey } = loadServiceAccount();
  let assertion;
  try {
    assertion = buildSignedJwt(email, privateKey);
  } catch (error) {
    throw new Error(
      'La clave privada de la service account no es válida. Revisá GOOGLE_APPLICATION_CREDENTIALS o GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY.'
    );
  }

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(
      `No se pudo autenticar con Google (${res.status}): ${data.error_description || data.error || 'sin detalle'}`
    );
  }
  return data.access_token;
}

async function apiRequest(url, { method = 'GET', token, body, retries = 2 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(30000),
      });
    } catch (error) {
      lastError = new Error(`Error de red: ${error.message}`);
      if (attempt < retries) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      throw lastError;
    }

    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch (_) {
      json = null;
    }
    if (res.ok) return json;

    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      await sleep(1500 * (attempt + 1));
      continue;
    }

    const message = json?.error?.message || text.slice(0, 300) || res.statusText;
    const error = new Error(`HTTP ${res.status}: ${message}`);
    error.status = res.status;
    error.details = json;
    throw error;
  }
  throw lastError || new Error('Error desconocido en la llamada a la API');
}

function requireAccountId() {
  const accountId = String(env.GOOGLE_MERCHANT_ACCOUNT_ID || '').trim();
  if (!/^\d+$/.test(accountId)) {
    throw new Error(
      'Falta GOOGLE_MERCHANT_ACCOUNT_ID (el ID numérico de tu cuenta de Merchant Center).'
    );
  }
  return accountId;
}

async function resolveDataSourceName(token, accountId) {
  const configured = String(env.GOOGLE_MERCHANT_DATA_SOURCE_ID || '').trim();
  if (configured) {
    if (configured.startsWith('accounts/')) return configured;
    return `accounts/${accountId}/dataSources/${configured}`;
  }

  const dataSources = [];
  let pageToken = '';
  do {
    const query = new URLSearchParams({ pageSize: '100' });
    if (pageToken) query.set('pageToken', pageToken);
    const page = await apiRequest(
      `${API_BASE}/datasources/v1/accounts/${accountId}/dataSources?${query.toString()}`,
      { token }
    );
    dataSources.push(...(page?.dataSources || []));
    pageToken = page?.nextPageToken || '';
  } while (pageToken);

  const existing = dataSources.find(
    (item) => item.primaryProductDataSource && item.input === 'API'
  );
  if (existing?.name) return existing.name;

  const created = await apiRequest(
    `${API_BASE}/datasources/v1/accounts/${accountId}/dataSources`,
    {
      method: 'POST',
      token,
      body: {
        displayName: 'Poroto Petshop API',
        primaryProductDataSource: {
          contentLanguage: env.GOOGLE_MERCHANT_CONTENT_LANGUAGE,
          feedLabel: env.GOOGLE_MERCHANT_FEED_LABEL,
          countries: ['AR'],
        },
      },
    }
  );
  if (!created?.name) throw new Error('La API no devolvió el nombre del data source creado.');
  return created.name;
}

async function registerDeveloper() {
  const accountId = requireAccountId();
  if (!DEVELOPER_EMAIL) {
    throw new Error('Indicá el email del contacto técnico con --email=tu@email.com.');
  }
  const token = await getAccessToken();
  const result = await apiRequest(
    `${API_BASE}/accounts/v1/accounts/${accountId}/developerRegistration:registerGcp`,
    {
      method: 'POST',
      token,
      body: { developerEmail: DEVELOPER_EMAIL },
    }
  );
  console.log('Proyecto registrado como developer en Merchant Center:');
  console.log(JSON.stringify(result, null, 2));
  console.log(
    'Esperá ~5 minutos antes de usar --apply. Si el email no era usuario de Merchant Center, va a recibir una invitación para aceptar.'
  );
}

async function preview(connectDb = true, showExample = true) {
  if (connectDb) await connectDB();
  const filter = { status: 'activo', subscriptionOnly: { $ne: true } };
  if (ONLY_SLUG) filter.slug = ONLY_SLUG;

  const products = await Product.find(filter)
    .populate('brand', 'name')
    .populate('category', 'name slug')
    .sort({ name: 1 })
    .lean();

  const now = new Date();
  const payloads = [];
  const skipped = [];
  for (const product of products) {
    const built = buildProductInput(product, { now });
    if (built.skipped) {
      skipped.push({ name: product.name, slug: product.slug, reason: built.skipped });
    } else {
      const { media, ...payload } = built;
      payloads.push({ product, payload, media });
    }
  }

  const limited = LIMIT > 0 ? payloads.slice(0, LIMIT) : payloads;
  console.log(`Productos activos (no solo suscripción): ${products.length}`);
  console.log(`Listos para subir: ${limited.length}${LIMIT && payloads.length > LIMIT ? ` (de ${payloads.length}, por --limit)` : ''}`);
  console.log(`Omitidos: ${skipped.length}`);
  const reasons = new Map();
  skipped.forEach((item) => {
    if (!reasons.has(item.reason)) reasons.set(item.reason, []);
    reasons.get(item.reason).push(item.name);
  });
  for (const [reason, names] of reasons.entries()) {
    console.log(`  - ${reason} (${names.length}): ${names.slice(0, 15).join(' | ')}${names.length > 15 ? ' | …' : ''}`);
  }
  const withOptions = payloads.filter((item) => item.media.optionCount > 0).length;
  console.log(`Con presentaciones/variantes (se envía una oferta con el precio mínimo activo): ${withOptions}`);
  if (showExample) {
    console.log('\nEjemplo de payload (primer producto):');
    if (limited[0]) {
      console.log(JSON.stringify(limited[0].payload, null, 2));
    }
  }
  if (connectDb) await disconnectDB();
  return limited;
}

async function uploadAll() {
  const accountId = requireAccountId();
  const token = await getAccessToken();
  console.log('Autenticación con Google OK.');

  const dataSourceName = await resolveDataSourceName(token, accountId);
  console.log('Data source:', dataSourceName);

  const items = await preview(false, false);
  if (!items.length) {
    console.log('No hay productos para subir.');
    await disconnectDB();
    return;
  }

  let cursor = 0;
  let ok = 0;
  const failures = [];
  const startedAt = Date.now();

  const worker = async () => {
    while (cursor < items.length) {
      const current = items[cursor];
      cursor += 1;
      const url = `${API_BASE}/products/v1/accounts/${accountId}/productInputs:insert?dataSource=${encodeURIComponent(
        dataSourceName
      )}`;
      try {
        await apiRequest(url, { method: 'POST', token, body: current.payload });
        ok += 1;
        if (ok % 20 === 0 || ok + failures.length === items.length) {
          console.log(`Subidos ${ok}/${items.length}...`);
        }
      } catch (error) {
        failures.push({
          offerId: current.payload.offerId,
          name: current.product.name,
          status: error.status,
          message: error.message,
        });
        console.error(`ERROR ${current.payload.offerId}: ${error.message}`);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, () => worker()));

  console.log(`\nResultado: ${ok} OK, ${failures.length} con error (${Math.round((Date.now() - startedAt) / 1000)}s).`);
  if (failures.length) {
    console.log('Primeros errores:');
    failures.slice(0, 10).forEach((failure) => console.log(`- ${failure.offerId}: ${failure.message}`));
    if (failures.some((f) => f.status === 401)) {
      console.log(
        '\nSi el error es 401/UNAUTHENTICATED: verificá que la service account esté agregada como Admin en Merchant Center y que el proyecto esté registrado (--register-developer --email=tu@email.com; esperar ~5 minutos).'
      );
    }
  }
  await disconnectDB();
  if (failures.length) process.exitCode = 1;
}

async function main() {
  if (REGISTER_DEVELOPER) {
    await registerDeveloper();
    return;
  }
  if (DRY_RUN) {
    await preview(true);
    return;
  }
  await connectDB();
  await uploadAll();
}

main().catch(async (error) => {
  console.error('ERROR:', error.message);
  try {
    await disconnectDB();
  } catch (_) {
    // noop
  }
  process.exit(1);
});
