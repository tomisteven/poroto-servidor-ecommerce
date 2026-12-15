process.env.NODE_ENV = 'test';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const {
  User,
  Product,
  SubscriptionPlan,
  Subscription,
  SubscriptionDelivery,
  SubscriptionSettings,
  WebhookEvent,
  SchedulerLock,
} = require('../src/models');
const { runSubscriptionScheduler } = require('../src/services/subscriptionScheduler.service');
const { markDeliveryPaid } = require('../src/services/subscriptionPayment.service');
const {
  claimWebhookEvent,
  completeWebhookEvent,
} = require('../src/services/webhookEvent.service');
const { addDays } = require('../src/services/subscriptionDelivery.service');

jest.setTimeout(120000);

let mongod;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri('poroto-subscriptions-test'), {
    runtimeAdapters: { os: require('os') },
  });
  await Promise.all([
    User.init(),
    Product.init(),
    SubscriptionPlan.init(),
    Subscription.init(),
    SubscriptionDelivery.init(),
    SubscriptionSettings.init(),
    WebhookEvent.init(),
    SchedulerLock.init(),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

async function createFixture({ suffix = 'a', paymentMethod = 'transferencia', planPrice = 0 } = {}) {
  const user = await User.create({
    name: `Cliente ${suffix}`,
    email: `suscripcion-${suffix}-${Date.now()}@example.com`,
    password: 'Test1234!',
    role: 'customer',
    phone: '1123456789',
  });
  const plan = await SubscriptionPlan.create({
    name: `Plan ${suffix}`,
    slug: `plan-${suffix}-${Date.now()}`,
    type: 'esencial',
    frequencies: [4],
    deliveryFrequencyWeeks: 4,
    price: planPrice,
    discountPercent: 0,
  });
  const product = await Product.create({
    name: `Alimento ${suffix}`,
    slug: `alimento-${suffix}-${Date.now()}`,
    type: 'unit',
    price: 10000,
    stock: 10,
    weightKg: 1,
    status: 'activo',
  });
  const now = new Date('2026-12-01T12:00:00.000Z');
  const subscription = await Subscription.create({
    user: user._id,
    plan: plan._id,
    planName: plan.name,
    items: [
      {
        product: product._id,
        modality: 'unit',
        quantity: 2,
        name: product.name,
        sku: product.sku || '',
        unitPrice: 10000,
        subtotal: 20000,
        snapshotAt: now,
      },
    ],
    frequencyWeeks: 4,
    status: 'active',
    nextBillingDate: addDays(now, 2),
    nextDeliveryDate: addDays(now, 3),
    paymentMethod,
    discountApplied: 0,
    totals: {
      subtotal: planPrice > 0 ? planPrice : 20000,
      discount: 0,
      shipping: 0,
      total: planPrice > 0 ? planPrice : 20000,
      calculatedAt: now,
    },
  });

  return { user, plan, product, subscription, now };
}

describe('scheduler y cobros de suscripciones', () => {
  test('crea el ciclo, no reserva stock hasta el pago y avanza la suscripción', async () => {
    await SubscriptionSettings.create({
      key: 'subscriptions',
      subscriberDiscountPercent: 0,
      billingLeadDays: 4,
      priceChangeThresholdPercent: 5,
      dunningRetryCount: 3,
      dunningIntervalsDays: [5, 6, 7],
      shippingFee: 0,
      shippingCost: 0,
      freeShippingMin: 0,
    });

    const { product, subscription, now } = await createFixture({ suffix: 'scheduler' });
    const summary = await runSubscriptionScheduler({ now });

    expect(summary.skipped).toBeUndefined();
    expect(summary.cycles.created).toBe(1);

    const delivery = await SubscriptionDelivery.findOne({ subscription: subscription._id });
    expect(delivery).toBeTruthy();
    expect(delivery.paymentStatus).toBe('pending');
    expect(delivery.total).toBe(20000);
    expect(delivery.stockReserved).toBe(false);

    const beforePayment = await Product.findById(product._id).lean();
    expect(beforePayment.stock).toBe(10);

    const paid = await markDeliveryPaid(delivery._id, {
      amount: delivery.total,
      provider: 'manual',
    });

    expect(paid.alreadyPaid).toBe(false);
    const afterPayment = await Product.findById(product._id).lean();
    expect(afterPayment.stock).toBe(8);

    const updatedSubscription = await Subscription.findById(subscription._id).lean();
    expect(updatedSubscription.status).toBe('active');
    expect(updatedSubscription.lastBillingAt).toBeTruthy();
    expect(new Date(updatedSubscription.nextBillingDate).getTime()).toBeGreaterThan(
      now.getTime() + 20 * 24 * 60 * 60 * 1000
    );

    const paidDelivery = await SubscriptionDelivery.findById(delivery._id).lean();
    expect(paidDelivery.paymentStatus).toBe('paid');
    expect(paidDelivery.stockReserved).toBe(true);
    expect(paidDelivery.cycleAdvanced).toBe(true);

    const datesBeforeRetry = {
      nextBillingDate: updatedSubscription.nextBillingDate,
      nextDeliveryDate: updatedSubscription.nextDeliveryDate,
    };
    const second = await markDeliveryPaid(delivery._id, { amount: delivery.total });
    expect(second.alreadyPaid).toBe(true);

    const afterRetry = await Subscription.findById(subscription._id).lean();
    expect(new Date(afterRetry.nextBillingDate).getTime()).toBe(
      new Date(datesBeforeRetry.nextBillingDate).getTime()
    );
    expect(new Date(afterRetry.nextDeliveryDate).getTime()).toBe(
      new Date(datesBeforeRetry.nextDeliveryDate).getTime()
    );
    const stockAfterRetry = await Product.findById(product._id).lean();
    expect(stockAfterRetry.stock).toBe(8);
  });

  test('usa el precio fijo del plan cuando está cargado', async () => {
    const { subscription, now } = await createFixture({
      suffix: 'fixed-price',
      planPrice: 25000,
    });

    const summary = await runSubscriptionScheduler({ now });
    expect(summary.cycles.created).toBe(1);

    const delivery = await SubscriptionDelivery.findOne({ subscription: subscription._id }).lean();
    expect(delivery.total).toBe(25000);
    expect(delivery.subtotal).toBe(25000);
    expect(delivery.discount).toBe(0);
  });

  test('en plan mensual con entrega semanal divide el total mensual en 4 entregas', async () => {
    await SubscriptionSettings.updateOne(
      { key: 'subscriptions' },
      {
        $setOnInsert: {
          subscriberDiscountPercent: 0,
          billingLeadDays: 4,
          priceChangeThresholdPercent: 5,
          dunningRetryCount: 3,
          dunningIntervalsDays: [5, 6, 7],
          shippingFee: 0,
          shippingCost: 0,
          freeShippingMin: 0,
        },
      },
      { upsert: true }
    );
    const plan = await SubscriptionPlan.create({
      name: 'Plan semanal',
      slug: `plan-semanal-${Date.now()}`,
      type: 'piedras',
      frequencies: [1],
      billingPeriod: 'monthly',
      deliveryFrequencyWeeks: 1,
      price: 22500,
      discountPercent: 0,
    });
    const weekly = await createFixture({ suffix: 'weekly-monthly', planPrice: 22500 });
    await Subscription.updateOne(
      { _id: weekly.subscription._id },
      {
        $set: {
          plan: plan._id,
          planName: plan.name,
          frequencyWeeks: 1,
          billingPeriod: 'monthly',
        },
      }
    );
    await SubscriptionPlan.deleteOne({ _id: weekly.plan._id });

    const summary = await runSubscriptionScheduler({ now: weekly.now });
    expect(summary.cycles.created).toBeGreaterThanOrEqual(1);

    const delivery = await SubscriptionDelivery.findOne({ subscription: weekly.subscription._id }).lean();
    expect(delivery).toBeTruthy();
    expect(delivery.subtotal).toBe(5625);
    expect(delivery.total).toBe(5625);

    await markDeliveryPaid(delivery._id, {
      amount: delivery.total,
      provider: 'manual',
      paidAt: weekly.now,
    });
    const updated = await Subscription.findById(weekly.subscription._id).lean();
    const nextBilling = new Date(updated.nextBillingDate).getTime();
    expect(nextBilling).toBeGreaterThan(weekly.now.getTime() + 5 * 24 * 60 * 60 * 1000);
    expect(nextBilling).toBeLessThan(weekly.now.getTime() + 12 * 24 * 60 * 60 * 1000);
  });

  test('pasa a past_due una transferencia vencida y deja el ciclo sin cobrar', async () => {
    const { subscription, now } = await createFixture({
      suffix: 'dunning',
      paymentMethod: 'transferencia',
    });
    await Subscription.updateOne(
      { _id: subscription._id },
      {
        $set: {
          nextBillingDate: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000),
          nextDeliveryDate: new Date(now.getTime() - 9 * 24 * 60 * 60 * 1000),
        },
      }
    );

    const summary = await runSubscriptionScheduler({ now });
    expect(summary.dunning.pastDue).toBeGreaterThanOrEqual(1);

    const updated = await Subscription.findById(subscription._id).lean();
    expect(updated.status).toBe('past_due');
    const delivery = await SubscriptionDelivery.findOne({ subscription: subscription._id }).lean();
    expect(delivery.paymentStatus).toBe('pending');
  });

  test('el webhook repetido no se procesa dos veces', async () => {
    const key = {
      provider: 'mercadopago',
      topic: 'payment',
      notificationId: `notification-${Date.now()}`,
      resourceId: '999999',
      action: 'payment.updated',
    };

    const first = await claimWebhookEvent(key);
    expect(first.claimed).toBe(true);
    await completeWebhookEvent(first.event);

    const second = await claimWebhookEvent(key);
    expect(second.claimed).toBe(false);
    expect(second.duplicate).toBe(true);
  });

  test('el lock evita ejecuciones simultáneas del scheduler', async () => {
    const results = await Promise.all([
      runSubscriptionScheduler({ now: new Date('2026-12-01T12:00:00.000Z') }),
      runSubscriptionScheduler({ now: new Date('2026-12-01T12:00:00.000Z') }),
    ]);

    const skipped = results.filter((result) => result.skipped);
    expect(skipped).toHaveLength(1);
    expect(skipped[0].reason).toBe('LOCKED');
  });
});
