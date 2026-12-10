process.env.NODE_ENV = 'test';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const {
  Product,
  Subscription,
  SubscriptionPlan,
  SubscriptionSettings,
} = require('../src/models');
const { quoteSubscription } = require('../src/services/subscriptionPricing.service');
const { publicPlan } = require('../src/services/subscriptionPlan.service');
const {
  createPlanSubscription,
} = require('../src/services/planSubscription.service');
const { getSubscriptionSettings } = require('../src/services/subscriptionSettings.service');

jest.setTimeout(120000);

let mongod;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri('poroto-plan-test'));
  await Promise.all([
    Product.init(),
    Subscription.init(),
    SubscriptionPlan.init(),
    SubscriptionSettings.init(),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([
    Product.deleteMany({}),
    Subscription.deleteMany({}),
    SubscriptionPlan.deleteMany({}),
    SubscriptionSettings.deleteMany({}),
  ]);
});

async function createFixture() {
  await SubscriptionSettings.create({
    key: 'subscriptions',
    customDiscountPercent: 25,
    shippingFee: 1500,
    shippingCost: 1500,
    freeShippingMin: 30000,
    frequencies: [4],
    deliveryDays: ['Lunes', 'Viernes'],
    comingSoon: false,
  });

  const piedras = await Product.create({
    name: 'Piedras Test',
    slug: 'piedras-test',
    type: 'unit',
    price: 6000,
    cost: 3000,
    stock: 20,
    weightKg: 4,
    status: 'activo',
  });
  const food = await Product.create({
    name: 'Comida Test',
    slug: 'comida-test',
    type: 'unit',
    price: 40000,
    cost: 20000,
    stock: 100,
    stockKg: 100,
    weightKg: 15,
    saleByKg: true,
    status: 'activo',
  });
  const snack = await Product.create({
    name: 'Snack Test',
    slug: 'snack-test',
    type: 'unit',
    price: 3000,
    cost: 1000,
    stock: 100,
    status: 'activo',
  });

  const plan = await SubscriptionPlan.create({
    name: 'Plan Test',
    slug: 'plan-test',
    type: 'piedras_comida',
    level: 'basico',
    priceMode: 'fixed',
    price: 0,
    priceVariants: [
      { key: 'food', label: 'Comida Test', product: food._id, price: 40000, foodWeightKg: 0.5 },
    ],
    templateItems: [
      {
        slot: 'piedras',
        label: 'Piedras',
        product: piedras._id,
        modality: 'unit',
        quantity: 2,
        required: true,
        cadence: 'every_delivery',
        role: 'base',
      },
    ],
    frequencies: [4],
    billingPeriod: 'monthly',
    deliveryFrequencyWeeks: 4,
    allowExtras: true,
    applySubscriberDiscount: false,
    isActive: true,
  });

  return { plan, piedras, food, snack };
}

describe('serialización pública de planes', () => {
  test('mantiene la categoría al serializar un plan ya público', () => {
    const categoryId = new mongoose.Types.ObjectId();
    const plan = {
      _id: new mongoose.Types.ObjectId(),
      name: 'Piedras Premium',
      slug: 'piedras-premium',
      category: {
        _id: categoryId,
        name: 'Piedras sanitarias',
        slug: 'piedras',
        description: 'Reposición del arenero.',
        order: 1,
      },
      templateItems: [],
      priceVariants: [],
      isActive: true,
    };

    const once = publicPlan(plan);
    const twice = publicPlan(once);

    expect(once.category).toMatchObject({
      id: categoryId.toString(),
      name: 'Piedras sanitarias',
      description: 'Reposición del arenero.',
      order: 1,
    });
    expect(twice.category).toMatchObject({
      id: categoryId.toString(),
      name: 'Piedras sanitarias',
      description: 'Reposición del arenero.',
      order: 1,
    });
  });
});

describe('planes predeterminados y costos', () => {
  test('cotiza variante de alimento + extras y calcula costo/ganancia', async () => {
    const { plan, snack } = await createFixture();
    const settings = await getSubscriptionSettings();
    const quote = await quoteSubscription({
      plan,
      variantKey: 'food',
      extras: [{ productId: snack._id, modality: 'unit', quantity: 2 }],
      settings,
      validateStock: false,
    });

    expect(quote.priceVariant.key).toBe('food');
    expect(quote.totals.subtotal).toBe(46000);
    expect(quote.totals.shipping).toBe(0);
    expect(quote.totals.total).toBe(46000);
    expect(quote.totals.productCost).toBeGreaterThan(0);
    expect(quote.totals.profit).toBe(46000 - quote.totals.productCost - 1500);
    expect(quote.totals.margin).toBeGreaterThan(0);
    expect(quote.totals.costComplete).toBe(true);
    expect(quote.items.some((item) => item.name === 'Snack Test')).toBe(true);
  });

  test('crea la suscripción con snapshot, día de entrega y totales', async () => {
    const { plan } = await createFixture();
    const data = await createPlanSubscription({
      slug: plan.slug,
      contact: {
        firstName: 'Cliente',
        lastName: 'Plan',
        email: 'plan-test@example.com',
        phone: '1123456789',
      },
      address: {
        street: 'Calle Test',
        number: '123',
        city: 'Caballito',
        province: 'CABA',
        postalCode: '1424',
      },
      frequencyWeeks: 4,
      billingCycle: 'monthly',
      variantKey: 'food',
      preferredDeliveryDay: 'Lunes',
      termsAccepted: true,
      consentAccepted: true,
      paymentMethod: 'transferencia',
    });

    expect(data.subscription.status).toBe('pending');
    expect(data.subscription.totals.total).toBe(40000);
    expect(data.subscription.nextDeliveryDate).toBeTruthy();
    expect(new Date(data.subscription.nextDeliveryDate).getDay()).toBe(1);

    const stored = await Subscription.findOne({ 'contact.email': 'plan-test@example.com' }).lean();
    expect(stored.planSnapshot).toBeTruthy();
    expect(stored.planSnapshot.priceVariants[0].key).toBe('food');
    expect(stored.totals.productCost).toBeGreaterThan(0);
    expect(stored.totals.profit).toBeGreaterThan(0);
    expect(stored.deliveriesCount).toBe(0);
    expect(stored.billingPlan.monthlyAmount).toBe(40000);
  });
});
