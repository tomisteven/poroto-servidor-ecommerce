const crypto = require('crypto');
const { verifyWebhookSignature } = require('../src/services/payment.service');
const {
  parseSubscriptionReference,
  subscriptionReference,
} = require('../src/services/subscriptionPayment.service');
const {
  daysBetween,
  dunningIntervalDays,
  maxDunningAttempts,
} = require('../src/services/subscriptionScheduler.service');

function signManifest({ dataId, requestId, ts, secret }) {
  const manifest = `id:${String(dataId).toLowerCase()};${
    requestId ? `request-id:${requestId};` : ''
  }ts:${ts};`;
  return crypto.createHmac('sha256', secret).update(manifest).digest('hex');
}

describe('webhooks de Mercado Pago', () => {
  const secret = 'webhook-secret';
  const dataId = '123456';
  const requestId = 'request-1';
  const ts = 1700000000;

  test('acepta una firma válida dentro de la tolerancia', () => {
    const v1 = signManifest({ dataId, requestId, ts, secret });
    expect(
      verifyWebhookSignature({
        signature: `ts=${ts},v1=${v1}`,
        requestId,
        dataId,
        secret,
        toleranceSeconds: 300,
        now: new Date(ts * 1000),
      })
    ).toBe(true);
  });

  test('rechaza una firma vencida o alterada', () => {
    const v1 = signManifest({ dataId, requestId, ts, secret });
    expect(
      verifyWebhookSignature({
        signature: `ts=${ts},v1=${v1}`,
        requestId,
        dataId,
        secret,
        toleranceSeconds: 300,
        now: new Date((ts + 3600) * 1000),
      })
    ).toBe(false);

    expect(
      verifyWebhookSignature({
        signature: `ts=${ts},v1=${'0'.repeat(64)}`,
        requestId,
        dataId,
        secret,
        toleranceSeconds: 300,
        now: new Date(ts * 1000),
      })
    ).toBe(false);
  });

  test('admite notificaciones sin request-id', () => {
    const v1 = signManifest({ dataId, requestId: '', ts, secret });
    expect(
      verifyWebhookSignature({
        signature: `ts=${ts},v1=${v1}`,
        requestId: '',
        dataId,
        secret,
        toleranceSeconds: 0,
      })
    ).toBe(true);
  });

  test('sin secreto configurado no bloquea el webhook', () => {
    expect(
      verifyWebhookSignature({
        signature: '',
        requestId: '',
        dataId: '',
        secret: '',
      })
    ).toBe(true);
  });
});

describe('referencias de pago de suscripción', () => {
  const subscriptionId = '64b000000000000000000001';
  const deliveryId = '64b000000000000000000002';

  test('parsea una referencia con entrega', () => {
    expect(parseSubscriptionReference(`sub:${subscriptionId}:delivery:${deliveryId}`)).toEqual({
      subscriptionId,
      deliveryId,
    });
  });

  test('parsea una referencia sin entrega y genera la referencia', () => {
    expect(parseSubscriptionReference(`sub:${subscriptionId}`)).toEqual({
      subscriptionId,
      deliveryId: null,
    });
    expect(
      subscriptionReference(
        { _id: subscriptionId },
        { _id: deliveryId }
      )
    ).toBe(`sub:${subscriptionId}:delivery:${deliveryId}`);
    expect(parseSubscriptionReference('orden-123')).toBeNull();
  });
});

describe('reglas de dunning', () => {
  test('calcula días entre fechas', () => {
    expect(daysBetween('2026-01-06T12:00:00Z', '2026-01-01T12:00:00Z')).toBe(5);
  });

  test('usa los intervalos configurados y el máximo de intentos', () => {
    const settings = { dunningRetryCount: 3, dunningIntervalsDays: [5, 6, 7] };
    expect(maxDunningAttempts(settings)).toBe(4);
    expect(dunningIntervalDays(settings, 0)).toBe(5);
    expect(dunningIntervalDays(settings, 1)).toBe(6);
    expect(dunningIntervalDays(settings, 5)).toBe(7);
    expect(dunningIntervalDays({}, 0)).toBe(5);
  });
});
