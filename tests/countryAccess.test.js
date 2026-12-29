const env = require('../src/config/env');
const countryAccess = require('../src/middlewares/countryAccess');

const { createCountryAccess, isPrivateIp, resolveClientIp } = countryAccess;

const PUBLIC_IP = '181.238.19.88';

function createReq({
  method = 'GET',
  url = '/api/storefront/products',
  headers = {},
  ip = PUBLIC_IP,
} = {}) {
  const normalized = Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value])
  );
  return {
    method,
    url,
    originalUrl: url,
    ip,
    headers: normalized,
    get(name) {
      return normalized[String(name).toLowerCase()];
    },
  };
}

function createRes() {
  const res = {
    statusCode: 200,
    body: null,
    headers: {},
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(payload) {
      res.body = payload;
      return res;
    },
    set(name, value) {
      res.headers[String(name).toLowerCase()] = value;
      return res;
    },
  };
  return res;
}

async function run(middleware, req) {
  const res = createRes();
  const next = jest.fn();
  await middleware(req, res, next);
  return { res, next };
}

describe('restricción geográfica de la API', () => {
  test('permite tráfico desde Argentina', async () => {
    const middleware = createCountryAccess({ lookup: async () => 'AR' });
    const { next } = await run(middleware, createReq());
    expect(next).toHaveBeenCalledTimes(1);
  });

  test('bloquea otros países con 403 sin tocar la base', async () => {
    const middleware = createCountryAccess({ lookup: async () => 'IN' });
    const { res, next } = await run(middleware, createReq());
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject({
      success: false,
      code: 'COUNTRY_NOT_ALLOWED',
    });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  test('no confía en headers de país enviados por el cliente', async () => {
    const middleware = createCountryAccess({ lookup: async () => 'IN' });
    const { res, next } = await run(
      middleware,
      createReq({ headers: { 'x-vercel-ip-country': 'AR', 'cf-ipcountry': 'AR' } })
    );
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });

  test('cachea el país por IP para no consultar en cada request', async () => {
    const lookup = jest.fn(async () => 'AR');
    const middleware = createCountryAccess({ lookup });
    await run(middleware, createReq());
    await run(middleware, createReq());
    await run(middleware, createReq());
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledWith(PUBLIC_IP);
  });

  test('si el lookup falla deja pasar para no frenar compras legítimas y cachea el fallo', async () => {
    const lookup = jest.fn(async () => {
      throw new Error('timeout');
    });
    const middleware = createCountryAccess({ lookup });
    const first = await run(middleware, createReq());
    const second = await run(middleware, createReq());
    expect(first.next).toHaveBeenCalledTimes(1);
    expect(second.next).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  test('permite IPs privadas o locales sin consultar geolocalización', async () => {
    const lookup = jest.fn(async () => 'IN');
    const middleware = createCountryAccess({ lookup });
    for (const ip of [
      '127.0.0.1',
      '::1',
      '::ffff:127.0.0.1',
      '10.0.0.5',
      '192.168.1.10',
      '172.20.1.5',
    ]) {
      const { next } = await run(middleware, createReq({ ip }));
      expect(next).toHaveBeenCalledTimes(1);
    }
    expect(lookup).not.toHaveBeenCalled();
    expect(isPrivateIp('2800:810:4b0:1234::1')).toBe(false);
    expect(resolveClientIp('::ffff:181.238.19.88')).toBe('181.238.19.88');
  });

  test('permite llamadas internas del storefront firmadas con el secreto compartido', async () => {
    const lookup = jest.fn(async () => 'US');
    const middleware = createCountryAccess({ lookup });
    const valid = await run(
      middleware,
      createReq({
        headers: { 'x-poroto-internal': env.REVALIDATE_SECRET },
      })
    );
    expect(valid.next).toHaveBeenCalledTimes(1);

    const invalid = await run(
      middleware,
      createReq({ headers: { 'x-poroto-internal': 'secreto-invalido' } })
    );
    expect(invalid.next).not.toHaveBeenCalled();
    expect(invalid.res.statusCode).toBe(403);
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  test('exime webhook de Mercado Pago, cron, health y redirects', async () => {
    const lookup = jest.fn(async () => 'US');
    const middleware = createCountryAccess({ lookup });
    const urls = [
      '/api/payments/mercadopago/webhook?type=payment',
      '/api/internal/cron/orders',
      '/api/internal/cron/subscriptions',
      '/api/health',
      '/api/storefront/redirects',
    ];
    for (const url of urls) {
      const { next } = await run(middleware, createReq({ url }));
      expect(next).toHaveBeenCalledTimes(1);
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  test('no bloquea preflight OPTIONS', async () => {
    const lookup = jest.fn(async () => 'IN');
    const middleware = createCountryAccess({ lookup });
    const { next } = await run(middleware, createReq({ method: 'OPTIONS' }));
    expect(next).toHaveBeenCalledTimes(1);
    expect(lookup).not.toHaveBeenCalled();
  });

  test('la app Express aplica la restricción antes del resto de los middlewares', async () => {
    const request = require('supertest');
    const app = require('../src/app');
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ country: 'IN' }),
    });
    try {
      const response = await request(app)
        .get('/api/storefront/products')
        .set('X-Forwarded-For', '203.0.113.10');
      expect(response.status).toBe(403);
      expect(response.body.code).toBe('COUNTRY_NOT_ALLOWED');
      expect(fetchSpy).toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  }, 30000);
});
