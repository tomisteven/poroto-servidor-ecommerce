const os = require('os');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const analyticsService = require('../src/services/analytics.service');

let mongod;
let PageView;
let AnalyticsSettings;

const MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri('poroto-analytics'), {
    runtimeAdapters: { os },
  });
  PageView = require('../src/models/PageView');
  AnalyticsSettings = require('../src/models/AnalyticsSettings');
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await PageView.deleteMany({});
  await AnalyticsSettings.deleteMany({});
});

describe('estadísticas de visitas', () => {
  test('registra todas las páginas, normaliza rutas privadas y descarta API y estáticos', () => {
    const { normalizeTrackedPath } = analyticsService;

    expect(normalizeTrackedPath('/productos?category=perro#top')).toBe('/productos');
    expect(normalizeTrackedPath('/producto/comida-para-perro/')).toBe(
      '/producto/comida-para-perro'
    );
    expect(normalizeTrackedPath('//productos//bolsas')).toBe('/productos/bolsas');
    expect(normalizeTrackedPath('/')).toBe('/');

    expect(normalizeTrackedPath('/admin')).toBe('/admin');
    expect(normalizeTrackedPath('/admin/pedidos?page=2')).toBe('/admin/pedidos');
    expect(normalizeTrackedPath('/admin/catalogo/productos/6ae8a53dc9a340eb994c69a7')).toBe(
      '/admin/catalogo/productos/:id'
    );
    expect(normalizeTrackedPath('/checkout?paso=2')).toBe('/checkout');
    expect(normalizeTrackedPath('/carrito')).toBe('/carrito');
    expect(normalizeTrackedPath('/cuenta/restablecer?token=abc')).toBe(
      '/cuenta/restablecer'
    );
    expect(normalizeTrackedPath('/pedido/PP-20261221-123456?email=alguien@example.com')).toBe(
      '/pedido/:pedido'
    );
    expect(normalizeTrackedPath('/seguimiento/PP-20261221-123456')).toBe(
      '/seguimiento/:pedido'
    );
    expect(normalizeTrackedPath('/seguimiento')).toBe('/seguimiento');

    for (const path of [
      '/api',
      '/api/storefront/home',
      '/_next/static/chunks/app.js',
      '/favicon.ico',
      '/sitemap.xml',
      'https://evil.example/productos',
      '',
    ]) {
      expect(normalizeTrackedPath(path)).toBe('');
    }
  });

  test('clasifica orígenes de tráfico y respeta UTM', () => {
    const { classifySource, resolveTrafficSource } = analyticsService;

    expect(classifySource('', '')).toBe('Directo');
    expect(classifySource('https://www.google.com/search?q=poroto', '')).toBe('Google');
    expect(classifySource('https://www.google.com.ar/', '')).toBe('Google');
    expect(classifySource('https://www.instagram.com/stories/poroto', '')).toBe('Instagram');
    expect(classifySource('https://porotopetshop.com.ar/productos', '')).toBe('Interno');
    expect(classifySource('https://example.com/blog', '')).toBe('example.com');
    expect(classifySource('', 'ig')).toBe('Instagram');
    expect(classifySource('https://example.com', 'instagram_story')).toBe('Instagram Story');

    expect(resolveTrafficSource('https://www.bing.com/search?q=x', '')).toMatchObject({
      source: 'Bing',
      referrerHost: 'bing.com',
    });
  });

  test('detecta bots, dispositivos y usa zona horaria argentina', () => {
    const { isBotUserAgent, detectDevice, dayKey, buildDayKeys } = analyticsService;

    expect(
      isBotUserAgent(
        'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
      )
    ).toBe(true);
    expect(isBotUserAgent('Mozilla/5.0 (compatible; bingbot/2.0)')).toBe(true);
    expect(isBotUserAgent('curl/8.0')).toBe(true);
    expect(isBotUserAgent('')).toBe(true);
    expect(isBotUserAgent(MOBILE_UA)).toBe(false);
    expect(isBotUserAgent(DESKTOP_UA)).toBe(false);

    expect(detectDevice(MOBILE_UA)).toBe('mobile');
    expect(
      detectDevice('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148')
    ).toBe('tablet');
    expect(detectDevice(DESKTOP_UA)).toBe('desktop');

    expect(dayKey(new Date('2026-12-22T01:00:00Z'))).toBe('2026-12-21');
    expect(dayKey(new Date('2026-12-22T03:00:00Z'))).toBe('2026-12-22');
    expect(buildDayKeys(3, new Date('2026-12-21T15:00:00Z'))).toEqual([
      '2026-12-19',
      '2026-12-20',
      '2026-12-21',
    ]);
  });

  test('registra visitas, anonimiza la IP y resume métricas por período', async () => {
    const { recordVisit, getSummary } = analyticsService;
    const now = new Date('2026-12-21T15:00:00Z');

    const first = await recordVisit({
      path: '/productos?q=perro',
      referrer: 'https://www.google.com/search?q=poroto',
      userAgent: MOBILE_UA,
      ip: '1.2.3.4',
      country: 'AR',
      city: 'Buenos%20Aires',
      now,
    });
    expect(first.recorded).toBe(true);

    await recordVisit({
      path: '/producto/comida-para-perro',
      referrer: 'https://porotopetshop.com.ar/productos',
      userAgent: MOBILE_UA,
      ip: '1.2.3.4',
      country: 'AR',
      city: 'Buenos Aires',
      now,
    });

    await recordVisit({
      path: '/',
      referrer: '',
      utmSource: 'instagram',
      userAgent: DESKTOP_UA,
      ip: '5.6.7.8',
      country: 'AR',
      city: 'C%C3%B3rdoba',
      now,
    });

    const bot = await recordVisit({
      path: '/productos',
      userAgent: 'Googlebot/2.1',
      ip: '6.6.6.6',
      now,
    });
    expect(bot.recorded).toBe(false);

    const apiAttempt = await recordVisit({
      path: '/api/storefront/home',
      userAgent: DESKTOP_UA,
      ip: '5.6.7.8',
      now,
    });
    expect(apiAttempt.recorded).toBe(false);

    const checkout = await recordVisit({
      path: '/checkout',
      referrer: 'https://porotopetshop.com.ar/carrito',
      userAgent: MOBILE_UA,
      ip: '1.2.3.4',
      now,
    });
    expect(checkout.recorded).toBe(true);

    const order = await recordVisit({
      path: '/pedido/PP-20261221-123456',
      referrer: 'https://porotopetshop.com.ar/checkout',
      userAgent: MOBILE_UA,
      ip: '1.2.3.4',
      now,
    });
    expect(order.recorded).toBe(true);

    const docs = await PageView.find({}).lean();
    expect(docs).toHaveLength(5);
    expect(JSON.stringify(docs)).not.toContain('1.2.3.4');
    expect(JSON.stringify(docs)).not.toContain('5.6.7.8');
    expect(JSON.stringify(docs)).not.toContain('PP-20261221-123456');
    expect(docs.find((doc) => doc.path === '/productos').source).toBe('Google');
    expect(docs.find((doc) => doc.path === '/producto/comida-para-perro').source).toBe(
      'Interno'
    );
    expect(docs.find((doc) => doc.path === '/').source).toBe('Instagram');
    expect(docs.find((doc) => doc.path === '/').city).toBe('Córdoba');
    expect(docs.find((doc) => doc.path === '/productos').city).toBe('Buenos Aires');
    expect(docs.find((doc) => doc.path === '/pedido/:pedido')).toBeTruthy();
    expect(docs.find((doc) => doc.path === '/checkout').source).toBe('Interno');

    const summary = await getSummary({ days: 7, now });
    expect(summary.daily).toHaveLength(7);
    expect(summary.totals.pageViews).toBe(5);
    expect(summary.totals.visitors).toBe(2);
    expect(summary.totals.todayPageViews).toBe(5);
    expect(summary.totals.todayVisitors).toBe(2);
    expect(summary.topPages).toHaveLength(5);
    expect(summary.sources).toEqual(
      expect.arrayContaining([
        { source: 'Google', pageViews: 1 },
        { source: 'Interno', pageViews: 3 },
        { source: 'Instagram', pageViews: 1 },
      ])
    );
    expect(summary.devices).toEqual(
      expect.arrayContaining([
        { device: 'mobile', pageViews: 4 },
        { device: 'desktop', pageViews: 1 },
      ])
    );
    expect(summary.locations).toEqual(
      expect.arrayContaining([
        { country: 'AR', city: 'Buenos Aires', pageViews: 2 },
        { country: 'AR', city: 'Córdoba', pageViews: 1 },
      ])
    );

    await recordVisit({
      path: '/blog',
      referrer: 'https://example.com/nota',
      userAgent: DESKTOP_UA,
      ip: '9.9.9.9',
      now: new Date('2026-12-20T15:00:00Z'),
    });

    const updated = await getSummary({ days: 7, now });
    expect(updated.totals.pageViews).toBe(6);
    expect(updated.totals.visitors).toBe(3);
    expect(updated.daily.find((day) => day.date === '2026-12-20')).toMatchObject({
      pageViews: 1,
      visitors: 1,
    });
    expect(updated.daily.find((day) => day.date === '2026-12-21')).toMatchObject({
      pageViews: 5,
      visitors: 2,
    });
    expect(updated.totals.avgDaily).toBe(0.9);
  });

  test('excluye del conteo IPs y rangos IPv4 configurados desde el panel', async () => {
    const {
      normalizeIp,
      normalizeIpRule,
      ipMatchesRule,
      addExcludedIp,
      removeExcludedIp,
      listExcludedIps,
      getExclusionSettings,
      recordVisit,
    } = analyticsService;
    const now = new Date('2026-12-21T15:00:00Z');

    expect(normalizeIp('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(normalizeIp('2001:DB8::1')).toBe('2001:db8::1');
    expect(normalizeIp('no-es-ip')).toBe('');
    expect(normalizeIpRule('203.0.113.0/24')).toMatchObject({
      raw: '203.0.113.0/24',
      family: 4,
      prefix: 24,
    });
    expect(ipMatchesRule('203.0.113.200', '203.0.113.0/24')).toBe(true);
    expect(ipMatchesRule('203.0.114.1', '203.0.113.0/24')).toBe(false);
    expect(
      ipMatchesRule('::ffff:203.0.113.200', normalizeIpRule('203.0.113.0/24'))
    ).toBe(true);
    expect(ipMatchesRule('2001:db8::1', '2001:db8::1')).toBe(true);

    await expect(addExcludedIp('no-es-ip')).rejects.toMatchObject({ statusCode: 422 });

    expect(await addExcludedIp('203.0.113.0/24')).toBe('203.0.113.0/24');
    expect(await listExcludedIps()).toEqual(
      expect.arrayContaining([{ ip: '203.0.113.0/24', source: 'list' }])
    );

    const blocked = await recordVisit({
      path: '/productos',
      userAgent: MOBILE_UA,
      ip: '203.0.113.55',
      now,
    });
    expect(blocked).toMatchObject({ recorded: false, reason: 'excluded_ip' });
    expect(await PageView.countDocuments({})).toBe(0);
    expect((await getExclusionSettings('203.0.113.55')).currentIpExcluded).toBe(true);

    const allowed = await recordVisit({
      path: '/productos',
      userAgent: MOBILE_UA,
      ip: '198.51.100.20',
      now,
    });
    expect(allowed.recorded).toBe(true);

    await removeExcludedIp('203.0.113.0/24');
    expect((await getExclusionSettings('203.0.113.55')).currentIpExcluded).toBe(false);
    await PageView.deleteMany({});
    const afterRemoval = await recordVisit({
      path: '/productos',
      userAgent: MOBILE_UA,
      ip: '203.0.113.55',
      now,
    });
    expect(afterRemoval.recorded).toBe(true);
  });
});
