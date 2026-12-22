const os = require('os');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const marketingService = require('../src/services/marketing.service');
const emailService = require('../src/services/email.service');

let mongod;
let MarketingContact;
let Order;
let User;
let Subscription;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri('poroto-marketing'), {
    runtimeAdapters: { os },
  });
  MarketingContact = require('../src/models/MarketingContact');
  Order = require('../src/models/Order');
  User = require('../src/models/User');
  Subscription = require('../src/models/Subscription');
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  jest.restoreAllMocks();
  await Promise.all([
    MarketingContact.deleteMany({}),
    Order.deleteMany({}),
    User.deleteMany({}),
    Subscription.deleteMany({}),
  ]);
});

async function createOrder(overrides = {}) {
  return Order.create({
    orderNumber: overrides.orderNumber || `PP-${Math.random().toString(16).slice(2, 8)}`,
    customer: {
      firstName: 'Ana',
      lastName: 'Pérez',
      email: 'buyer@example.com',
      phone: '1123456789',
    },
    deliveryMethod: 'pickup',
    paymentMethod: 'efectivo',
    status: 'pagado',
    paymentStatus: 'aprobado',
    totals: { subtotal: 15000, discount: 0, shipping: 0, total: 15000 },
    ...overrides,
  });
}

describe('marketing y promociones por email', () => {
  test('arma la base de contactos con compradores, cuentas, suscripciones y newsletter', async () => {
    await createOrder({ orderNumber: 'PP-1', paymentStatus: 'aprobado' });
    await createOrder({
      orderNumber: 'PP-2',
      paymentStatus: 'pendiente',
      totals: { subtotal: 5000, discount: 0, shipping: 0, total: 5000 },
    });
    await mongoose.connection.db.collection('users').insertOne({
      name: 'Cliente Registrado',
      email: 'cliente@example.com',
      phone: '1144445555',
      role: 'customer',
      createdAt: new Date(),
    });
    await mongoose.connection.db.collection('subscriptions').insertOne({
      contact: { email: 'suscripto@example.com', firstName: 'Sofía', lastName: 'Gómez' },
      status: 'active',
      createdAt: new Date(),
    });
    await marketingService.subscribeFromNewsletter('newsletter@example.com');
    await marketingService.setContactStatus('baja@example.com', 'unsubscribed');

    const { items, summary } = await marketingService.listContacts();
    const byEmail = new Map(items.map((item) => [item.email, item]));

    expect(summary.total).toBe(5);
    expect(summary.buyers).toBe(1);
    expect(summary.subscribed).toBe(1);
    expect(summary.unsubscribed).toBe(1);

    const buyer = byEmail.get('buyer@example.com');
    expect(buyer).toMatchObject({
      name: 'Ana Pérez',
      orders: 2,
      paidOrders: 1,
      totalSpent: 15000,
      isBuyer: true,
      marketingStatus: 'none',
    });
    expect(byEmail.get('cliente@example.com').hasAccount).toBe(true);
    expect(byEmail.get('suscripto@example.com').subscriptionCount).toBe(1);
    expect(byEmail.get('newsletter@example.com').marketingStatus).toBe('subscribed');
    expect(byEmail.get('baja@example.com').marketingStatus).toBe('unsubscribed');

    await marketingService.setContactStatus('buyer@example.com', 'subscribed');
    expect((await marketingService.listContacts()).summary.subscribed).toBe(2);
    await marketingService.setContactStatus('buyer@example.com', 'none');
    expect((await marketingService.listContacts()).summary.subscribed).toBe(1);
  });

  test('firma y valida el link de baja, y respeta la baja', async () => {
    const email = 'cliente@example.com';
    const token = marketingService.unsubscribeToken(email);

    expect(marketingService.verifyUnsubscribeToken(email, token)).toBe(true);
    expect(marketingService.verifyUnsubscribeToken(email, `${token}x`)).toBe(false);
    expect(marketingService.verifyUnsubscribeToken('otro@example.com', token)).toBe(false);
    expect(marketingService.buildUnsubscribeUrl(email)).toContain('/baja?email=');

    await expect(
      marketingService.unsubscribeByToken(email, 'token-invalido-1234567890')
    ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_UNSUBSCRIBE_TOKEN' });

    const first = await marketingService.unsubscribeByToken(email, token);
    expect(first).toEqual({ email, alreadyUnsubscribed: false });
    const second = await marketingService.unsubscribeByToken(email, token);
    expect(second).toEqual({ email, alreadyUnsubscribed: true });
    expect((await MarketingContact.findOne({ email }).lean()).status).toBe('unsubscribed');

    await marketingService.subscribeFromNewsletter(email);
    expect((await MarketingContact.findOne({ email }).lean()).status).toBe('subscribed');
  });

  test('envía campañas por lotes solo a destinatarios habilitados y con baja incluida', async () => {
    const sendMail = jest
      .spyOn(emailService, 'sendMail')
      .mockResolvedValue({ sent: true, result: { id: 'mock' } });

    await marketingService.subscribeFromNewsletter('sub@example.com');
    await createOrder({
      orderNumber: 'PP-BUYER',
      customer: {
        firstName: 'Bruno',
        lastName: 'Díaz',
        email: 'buyer@example.com',
        phone: '1155556666',
      },
    });
    await marketingService.setContactStatus('blocked@example.com', 'unsubscribed');
    await createOrder({
      orderNumber: 'PP-BLOCKED',
      customer: {
        firstName: 'Bloqueado',
        lastName: 'Test',
        email: 'blocked@example.com',
        phone: '1155557777',
      },
    });

    const campaign = {
      subject: 'Promo de la semana',
      heading: 'Ofertas para tu mascota',
      body: 'Tenés descuentos especiales en el Club Poroto.\nPasá por la tienda.',
      flyer: {
        url: 'https://res.cloudinary.com/demo/image/upload/flyer.jpg',
        alt: 'Flyer de promociones',
      },
      ctaLabel: 'Ver ofertas',
      ctaUrl: '/ofertas',
    };

    await expect(
      marketingService.sendCampaignBatch({
        campaign,
        audience: 'buyers',
        emails: ['buyer@example.com'],
        acknowledgeConsent: false,
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'CONSENT_REQUIRED' });

    const buyersResult = await marketingService.sendCampaignBatch({
      campaign,
      audience: 'buyers',
      emails: ['buyer@example.com', 'sub@example.com', 'blocked@example.com', 'nadie@example.com'],
      acknowledgeConsent: true,
    });
    expect(buyersResult).toMatchObject({ sent: 1, failed: 0, skipped: 3 });
    expect(sendMail).toHaveBeenCalledTimes(1);
    const buyerCall = sendMail.mock.calls[0][0];
    expect(buyerCall.to).toBe('buyer@example.com');
    expect(buyerCall.subject).toBe('Promo de la semana');
    expect(buyerCall.html).toContain(campaign.flyer.url);
    expect(buyerCall.html).toContain('Darme de baja');
    expect(buyerCall.html).toContain('/baja?email=buyer%40example.com&amp;token=');
    expect(buyerCall.html).toMatch(/href="https?:\/\/[^"]+\/ofertas"/);
    expect(buyerCall.text).toContain('Darte de baja:');

    sendMail.mockClear();
    const subscribersResult = await marketingService.sendCampaignBatch({
      campaign,
      audience: 'subscribed',
      emails: ['sub@example.com', 'buyer@example.com'],
    });
    expect(subscribersResult).toMatchObject({ sent: 1, failed: 0, skipped: 1 });
    expect(sendMail.mock.calls[0][0].to).toBe('sub@example.com');

    sendMail.mockClear();
    const testResult = await marketingService.sendTestCampaign({
      campaign,
      testEmail: 'duena@example.com',
    });
    expect(testResult).toMatchObject({ to: 'duena@example.com', sent: true });
    expect(sendMail.mock.calls[0][0].subject).toBe('[Prueba] Promo de la semana');

    await expect(
      marketingService.sendTestCampaign({
        campaign: { ...campaign, ctaUrl: 'javascript:alert(1)' },
        testEmail: 'duena@example.com',
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'INVALID_CTA_URL' });
  });
});
