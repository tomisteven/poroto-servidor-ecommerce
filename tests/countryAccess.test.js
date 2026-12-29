const request = require('supertest');
const env = require('../src/config/env');
const countryAccess = require('../src/middlewares/countryAccess');
const app = require('../src/app');

function createReq({ method = 'GET', url = '/api/storefront/products', headers = {} } = {}) {
  const normalized = Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value])
  );
  return {
    method,
    url,
    originalUrl: url,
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

function run(req) {
  const res = createRes();
  const next = jest.fn();
  countryAccess(req, res, next);
  return { res, next };
}

describe('restricción geográfica de la API', () => {
  test('permite tráfico desde Argentina', () => {
    const { res, next } = run(createReq({ headers: { 'x-vercel-ip-country': 'AR' } }));
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
  });

  test('acepta el código de país en minúsculas', () => {
    const { next } = run(createReq({ headers: { 'x-vercel-ip-country': 'ar' } }));
    expect(next).toHaveBeenCalledTimes(1);
  });

  test('bloquea otros países con 403 y sin tocar la base', () => {
    const { res, next } = run(createReq({ headers: { 'x-vercel-ip-country': 'IN' } }));
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject({
      success: false,
      code: 'COUNTRY_NOT_ALLOWED',
    });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  test('deja pasar cuando no hay header de país (desarrollo local o red interna)', () => {
    const { next } = run(createReq());
    expect(next).toHaveBeenCalledTimes(1);
  });

  test('permite llamadas internas del storefront firmadas con el secreto compartido', () => {
    const valid = run(
      createReq({
        headers: {
          'x-vercel-ip-country': 'US',
          'x-poroto-internal': env.REVALIDATE_SECRET,
        },
      })
    );
    expect(valid.next).toHaveBeenCalledTimes(1);

    const invalid = run(
      createReq({
        headers: {
          'x-vercel-ip-country': 'US',
          'x-poroto-internal': 'secreto-invalido',
        },
      })
    );
    expect(invalid.next).not.toHaveBeenCalled();
    expect(invalid.res.statusCode).toBe(403);
  });

  test('exime webhook de Mercado Pago, cron, health y redirects', () => {
    const urls = [
      '/api/payments/mercadopago/webhook?type=payment',
      '/api/internal/cron/orders',
      '/api/internal/cron/subscriptions',
      '/api/health',
      '/api/storefront/redirects',
    ];
    for (const url of urls) {
      const { next } = run(createReq({ url, headers: { 'x-vercel-ip-country': 'US' } }));
      expect(next).toHaveBeenCalledTimes(1);
    }
  });

  test('no bloquea preflight OPTIONS', () => {
    const { next } = run(
      createReq({ method: 'OPTIONS', headers: { 'x-vercel-ip-country': 'IN' } })
    );
    expect(next).toHaveBeenCalledTimes(1);
  });

  test('la app Express aplica la restricción antes del resto de los middlewares', async () => {
    const response = await request(app)
      .get('/api/storefront/products')
      .set('x-vercel-ip-country', 'IN');
    expect(response.status).toBe(403);
    expect(response.body.code).toBe('COUNTRY_NOT_ALLOWED');
  }, 30000);
});
