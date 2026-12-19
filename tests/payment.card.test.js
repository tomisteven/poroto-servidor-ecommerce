const env = require('../src/config/env');
const {
  createCardPayment,
  hasMercadoPagoBricks,
  getMercadoPagoPublicKey,
} = require('../src/services/payment.service');
const { cardPaymentSchema } = require('../src/validators/order.validator');

const originalEnv = {
  MP_ACCESS_TOKEN: env.MP_ACCESS_TOKEN,
  MP_PUBLIC_KEY: env.MP_PUBLIC_KEY,
};
const originalFetch = global.fetch;

function sampleOrder(overrides = {}) {
  return {
    _id: '507f1f77bcf86cd799439011',
    orderNumber: 'PP-20261219-1234',
    customer: {
      firstName: 'Ana',
      lastName: 'Pérez',
      email: 'ana@example.com',
      dni: '30123456',
      ...(overrides.customer || {}),
    },
    totals: { total: 15000.5, ...(overrides.totals || {}) },
  };
}

describe('pago con tarjeta en la tienda (Checkout API)', () => {
  beforeEach(() => {
    env.MP_ACCESS_TOKEN = 'APP_USR-test-access-token';
    env.MP_PUBLIC_KEY = 'APP_USR-test-public-key';
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ id: 987654, status: 'approved', status_detail: 'accredited' }),
    }));
  });

  afterAll(() => {
    env.MP_ACCESS_TOKEN = originalEnv.MP_ACCESS_TOKEN;
    env.MP_PUBLIC_KEY = originalEnv.MP_PUBLIC_KEY;
    global.fetch = originalFetch;
  });

  test('detecta las credenciales para Bricks solo con access token y public key', () => {
    expect(hasMercadoPagoBricks()).toBe(true);
    expect(getMercadoPagoPublicKey()).toBe('APP_USR-test-public-key');
    env.MP_PUBLIC_KEY = '';
    expect(hasMercadoPagoBricks()).toBe(false);
    env.MP_PUBLIC_KEY = 'APP_USR-test-public-key';
  });

  test('crea el pago con el total del servidor y clave de idempotencia', async () => {
    const result = await createCardPayment({
      order: sampleOrder(),
      notificationUrl: 'https://api.porotopetshop.com.ar/api/payments/mercadopago/webhook',
      paymentData: {
        token: 'tok_1234567890',
        payment_method_id: 'visa',
        issuer_id: '123',
        installments: 3,
        transaction_amount: 1,
        payer: {
          email: 'otro@example.com',
          identification: { type: 'DNI', number: '30123456' },
        },
      },
    });

    expect(result).toEqual({ id: 987654, status: 'approved', status_detail: 'accredited' });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe('https://api.mercadopago.com/v1/payments');
    expect(options.method).toBe('POST');
    expect(options.headers.Authorization).toBe('Bearer APP_USR-test-access-token');
    expect(options.headers['X-Idempotency-Key']).toMatch(/^[a-f0-9]{64}$/);

    const body = JSON.parse(options.body);
    expect(body.transaction_amount).toBe(15000.5);
    expect(body.token).toBe('tok_1234567890');
    expect(body.payment_method_id).toBe('visa');
    expect(body.issuer_id).toBe(123);
    expect(body.installments).toBe(3);
    expect(body.payer.email).toBe('ana@example.com');
    expect(body.payer.first_name).toBe('Ana');
    expect(body.payer.identification).toEqual({ type: 'DNI', number: '30123456' });
    expect(body.external_reference).toBe('PP-20261219-1234');
    expect(body.notification_url).toBe(
      'https://api.porotopetshop.com.ar/api/payments/mercadopago/webhook'
    );
  });

  test('reutiliza la misma idempotency key para el mismo token', async () => {
    const payment = {
      token: 'tok_same_123456',
      payment_method_id: 'master',
      installments: 1,
      payer: { identification: { type: 'DNI', number: '30123456' } },
    };
    await createCardPayment({
      order: sampleOrder(),
      notificationUrl: 'https://api.porotopetshop.com.ar/api/payments/mercadopago/webhook',
      paymentData: payment,
    });
    await createCardPayment({
      order: sampleOrder(),
      notificationUrl: 'https://api.porotopetshop.com.ar/api/payments/mercadopago/webhook',
      paymentData: payment,
    });
    const first = JSON.parse(global.fetch.mock.calls[0][1].body);
    const second = JSON.parse(global.fetch.mock.calls[1][1].body);
    expect(first.token).toBe(second.token);
    expect(global.fetch.mock.calls[0][1].headers['X-Idempotency-Key']).toBe(
      global.fetch.mock.calls[1][1].headers['X-Idempotency-Key']
    );
  });

  test('rechaza pagos sin token o sin DNI antes de llamar a Mercado Pago', async () => {
    await expect(
      createCardPayment({
        order: sampleOrder(),
        paymentData: { payment_method_id: 'visa' },
      })
    ).rejects.toMatchObject({ code: 'CARD_TOKEN_REQUIRED' });

    await expect(
      createCardPayment({
        order: sampleOrder({ customer: { ...sampleOrder().customer, dni: '' } }),
        paymentData: {
          token: 'tok_sin_dni_123',
          payment_method_id: 'visa',
          payer: { identification: { type: 'Otro', number: '' } },
        },
      })
    ).rejects.toMatchObject({ code: 'PAYER_IDENTIFICATION_REQUIRED' });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('el validador acepta el formData del Brick y exige los campos mínimos', () => {
    const valid = cardPaymentSchema.safeParse({
      email: 'ana@example.com',
      payment: {
        token: 'tok_1234567890',
        payment_method_id: 'visa',
        issuer_id: '123',
        installments: '3',
        transaction_amount: 15000.5,
        payer: {
          email: 'ana@example.com',
          identification: { type: 'DNI', number: '30123456' },
        },
        extra_field: 'se conserva',
      },
    });
    expect(valid.success).toBe(true);
    expect(valid.data.payment.installments).toBe(3);
    expect(valid.data.payment.extra_field).toBe('se conserva');

    const invalid = cardPaymentSchema.safeParse({
      payment: { payment_method_id: 'visa', token: '' },
    });
    expect(invalid.success).toBe(false);
  });
});
