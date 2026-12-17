const path = require('path');
const { spawn } = require('child_process');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.mock('sanitize-html', () => {
  const sanitize = (html) => String(html || '');
  sanitize.simpleTransform = (tagName, attributes) => (name, attribs) => ({
    tagName: name || tagName,
    attribs: { ...attribs, ...attributes },
  });
  return sanitize;
});

process.env.NODE_ENV = 'test';
process.env.CLOUDINARY_CLOUD_NAME = '';
process.env.CLOUDINARY_API_KEY = '';
process.env.CLOUDINARY_API_SECRET = '';
process.env.MERCADOPAGO_ACCESS_TOKEN = '';
process.env.CRON_SECRET = 'e2e-cron-secret';
process.env.MAIL_PROVIDER = 'resend';
process.env.RESEND_API_KEY = '';
process.env.SMTP_HOST = '';
process.env.SMTP_USER = '';
process.env.SMTP_PASS = '';

const env = require('../../src/config/env');

jest.setTimeout(180000);

let mongod;
let app;
let product;
let unitProduct;
let cancelledOrder;

function runSeed(uri) {
  return new Promise((resolve, reject) => {
    const seed = spawn(process.execPath, [path.resolve(__dirname, '../../src/scripts/seed.js')], {
      env: { ...process.env, MONGODB_URI: uri, NODE_ENV: 'test' },
      stdio: ['ignore', 'ignore', 'pipe'],
    });

    let stderr = '';
    seed.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    const timer = setTimeout(() => {
      seed.kill();
      reject(new Error('El seed excedió el tiempo máximo de ejecución.'));
    }, 120000);

    seed.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });

    seed.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`El seed falló con código ${code}: ${stderr}`));
    });
  });
}

function createTransferOrder(email) {
  return request(app)
    .post('/api/storefront/orders')
    .send({
      customer: {
        firstName: 'Cliente',
        lastName: 'E2E',
        email,
        phone: '1123456789',
      },
      items: [{ productId: unitProduct.id, quantity: 1 }],
      deliveryMethod: 'pickup',
      paymentMethod: 'transferencia',
      notes: 'Pedido de prueba E2E',
    });
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('poroto-e2e');
  process.env.MONGODB_URI = uri;

  await runSeed(uri);
  await mongoose.connect(uri, { runtimeAdapters: { os: require('os') } });
  app = require('../../src/app');

  const response = await request(app).get('/api/storefront/products?limit=50');
  expect(response.status).toBe(200);
  product = response.body.data.items.find((item) => item.slug === 'royal-canin-adulto-15-kg');
  expect(product).toBeTruthy();

  const detail = await request(app).get(`/api/storefront/products/${product.slug}`);
  expect(detail.status).toBe(200);
  unitProduct = detail.body.data.product;
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe('Sistema E2E', () => {
  test('health y storefront público responden', async () => {
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.data.status).toBe('ok');

    const home = await request(app).get('/api/storefront/home');
    expect(home.status).toBe(200);
    const subscriptionSection = (home.body.data.sections || []).find(
      (section) => section.type === 'subscriptionPlans'
    );
    expect(subscriptionSection).toBeTruthy();
    expect(subscriptionSection.data.plans.length).toBeGreaterThan(0);

    const subscriptions = await request(app).get('/api/storefront/subscriptions');
    expect(subscriptions.status).toBe(200);
    expect(subscriptions.body.data.plans.length).toBeGreaterThan(0);

    const hero = await request(app).get('/api/storefront/banners').query({ position: 'hero' });
    expect(hero.status).toBe(200);
    expect(hero.body.data.items).toHaveLength(1);
    expect(hero.body.data.items[0].template).toBe('onda');
    expect(hero.body.data.items[0].titleHighlight).toBeTruthy();
    expect(hero.body.data.items[0].highlights.length).toBe(3);
    expect(
      (home.body.data.sections || []).some((section) => section.type === 'faqs')
    ).toBe(false);

    const categories = await request(app).get('/api/storefront/categories');
    expect(categories.status).toBe(200);
    expect(categories.body.data.items.length).toBeGreaterThan(0);

    const quote = await request(app)
      .post('/api/storefront/shipping/quote')
      .send({ deliveryMethod: 'pickup', subtotal: unitProduct.price, weightKg: unitProduct.weightKg });
    expect(quote.status).toBe(200);
    expect(quote.body.data.cost).toBe(0);
  });

  test('protege y ejecuta los cron internos', async () => {
    const unauthorized = await request(app).get('/api/internal/cron/orders');
    expect(unauthorized.status).toBe(401);

    const orders = await request(app)
      .get('/api/internal/cron/orders')
      .set('Authorization', 'Bearer e2e-cron-secret');
    expect(orders.status).toBe(200);
    expect(orders.body.data.expired).toBeGreaterThanOrEqual(0);

    const subscriptions = await request(app)
      .get('/api/internal/cron/subscriptions')
      .set('Authorization', 'Bearer e2e-cron-secret');
    expect(subscriptions.status).toBe(200);
    expect(subscriptions.body.data.summary).toBeTruthy();
  });

  test('crea una suscripción a gusto del cliente con 25% de descuento', async () => {
    const customPlanResponse = await request(app).get('/api/storefront/subscriptions/custom');
    expect(customPlanResponse.status).toBe(200);
    const customPlan = customPlanResponse.body.data.plan;
    expect(customPlan.isCustom).toBe(true);
    expect(customPlan.discountPercent).toBe(25);

    const catalogResponse = await request(app).get('/api/storefront/subscriptions/catalog');
    expect(catalogResponse.status).toBe(200);
    const categoryPriority = {
      'piedras-sanitarias': 1,
      'alimento-para-gatos': 2,
      'alimentos-para-gatos': 2,
      'alimento-para-perros': 3,
      'alimentos-para-perros': 3,
      snack: 4,
    };
    const catalogRanks = catalogResponse.body.data.items.map(
      (item) => categoryPriority[item.category?.slug] || 99
    );
    expect(catalogRanks).toEqual([...catalogRanks].sort((a, b) => a - b));
    const product = catalogResponse.body.data.items.find(
      (item) => item.inStock && item.type === 'unit' && item.stock >= 2
    );
    expect(product).toBeTruthy();
    const kgProduct = catalogResponse.body.data.items.find(
      (item) =>
        item.type === 'unit' &&
        item.saleByKg &&
        Number(item.stockKg) >= 1 &&
        Number(item.pricePerKg) > 0
    );
    expect(kgProduct).toBeTruthy();

    const subscriptionItems = [
      {
        productId: product.id,
        modality: 'unit',
        quantity: 2,
      },
      {
        productId: kgProduct.id,
        modality: 'kilo',
        quantity: 1.5,
      },
    ];

    const created = await request(app)
      .post('/api/storefront/subscriptions/custom')
      .send({
        contact: {
          firstName: 'Cliente',
          lastName: 'A Gusto',
          email: 'a-gusto@example.com',
          phone: '1123456789',
        },
        address: {
          street: 'Av. Siempre Viva',
          number: '742',
          city: 'CABA',
          province: 'Buenos Aires',
          postalCode: '1000',
        },
        frequencyWeeks: 4,
        billingCycle: 'monthly',
        items: subscriptionItems,
        notes: 'Suscripción de prueba E2E',
        termsAccepted: true,
        consentAccepted: true,
      });

    expect(created.status).toBe(201);
    expect(created.body.data.subscription.planName).toBe(customPlan.name);
    expect(created.body.data.subscription.subscriptionNumber).toMatch(/^SUS-\d{8}-\d{4}$/);
    expect(created.body.data.subscription.contact.phone).toBe('1123456789');
    expect(
      created.body.data.quote.items.some((item) => item.modality === 'kilo')
    ).toBe(true);
    expect(created.body.data.subscription.billingPlan.cycle).toBe('monthly');
    expect(created.body.data.subscription.billingPlan.monthlyAmount).toBeGreaterThan(0);
    expect(created.body.data.subscription.billingPlan.regularMonthlyAmount).toBeGreaterThan(
      created.body.data.subscription.billingPlan.monthlyAmount
    );
    expect(created.body.data.subscription.billingPlan.weeksInMonth).toBeGreaterThan(0);

    const totals = created.body.data.quote.totals;
    expect(totals.discountPercent).toBe(25);
    expect(totals.discount).toBe(Math.round(totals.subtotal * 0.25));
    expect(totals.total).toBe(totals.subtotal - totals.discount + totals.shipping);

    const agent = request.agent(app);
    const login = await agent.post('/api/auth/login').send({
      email: env.ADMIN_EMAIL,
      password: env.ADMIN_PASSWORD,
    });
    expect(login.status).toBe(200);

    const adminList = await agent.get(
      `/api/admin/subscriptions?plan=${customPlan.id}&limit=100`
    );
    expect(adminList.status).toBe(200);
    const listedSubscription = adminList.body.data.items.find(
      (item) => item.contact?.phone === '1123456789' || item.user?.phone === '1123456789'
    );
    expect(listedSubscription).toBeTruthy();
    expect(listedSubscription.subscriptionNumber).toBe(
      created.body.data.subscription.subscriptionNumber
    );

    const searchByNumber = await agent.get('/api/admin/subscriptions').query({
      search: created.body.data.subscription.subscriptionNumber,
    });
    expect(searchByNumber.status).toBe(200);
    expect(
      searchByNumber.body.data.items.some(
        (item) => item.subscriptionNumber === created.body.data.subscription.subscriptionNumber
      )
    ).toBe(true);
  });

  test('registro, perfil y dirección de cliente', async () => {
    const agent = request.agent(app);
    const email = `cliente-${Date.now()}@example.com`;

    const register = await agent
      .post('/api/auth/register')
      .send({ name: 'Cliente E2E', email, password: 'Cliente1234!' });
    expect(register.status).toBe(201);

    const profile = await agent.get('/api/account/profile');
    expect(profile.status).toBe(200);
    expect(profile.body.data.user.email).toBe(email);

    const address = await agent.post('/api/account/addresses').send({
      label: 'Casa',
      recipient: 'Cliente E2E',
      phone: '1123456789',
      street: 'Av. Siempre Viva',
      number: '742',
      city: 'CABA',
      province: 'Buenos Aires',
      postalCode: '1000',
    });
    expect(address.status).toBe(201);
    expect(address.body.data.items).toHaveLength(1);

    const updated = await agent
      .patch('/api/account/profile')
      .send({ name: 'Cliente Actualizado', phone: '1198765432' });
    expect(updated.status).toBe(200);
    expect(updated.body.data.user.name).toBe('Cliente Actualizado');
  });

  test('ingresa con DNI o teléfono y ve suscripciones y pedidos vinculados', async () => {
    const phone = '11 5555-4444';
    const dni = '39.123.456';

    const createdSub = await request(app)
      .post('/api/storefront/subscriptions/custom')
      .send({
        contact: {
          firstName: 'Cliente',
          lastName: 'Suscripto',
          email: '',
          phone,
          dni,
        },
        address: {
          street: 'Av. Rivadavia',
          number: '1234',
          city: 'CABA',
          province: 'Buenos Aires',
          postalCode: '1405',
        },
        frequencyWeeks: 4,
        billingCycle: 'monthly',
        items: [{ productId: unitProduct.id, modality: 'unit', quantity: 1 }],
        notes: 'Suscripción para vincular a la cuenta',
        termsAccepted: true,
        consentAccepted: true,
      });
    expect(createdSub.status).toBe(201);

    const createdOrder = await request(app)
      .post('/api/storefront/orders')
      .send({
        customer: {
          firstName: 'Cliente',
          lastName: 'Suscripto',
          email: '',
          phone,
          dni,
        },
        items: [{ productId: unitProduct.id, quantity: 1 }],
        deliveryMethod: 'pickup',
        paymentMethod: 'whatsapp',
      });
    expect(createdOrder.status).toBe(201);

    const agent = request.agent(app);
    const register = await agent.post('/api/auth/register').send({
      name: 'Cliente Suscripto',
      dni,
      phone,
      password: 'Cliente1234!',
    });
    expect(register.status).toBe(201);
    expect(register.body.data.user.email).toBeUndefined();

    const subscriptions = await agent.get('/api/account/subscriptions');
    expect(subscriptions.status).toBe(200);
    const mine = subscriptions.body.data.items.find(
      (item) => item.subscriptionNumber === createdSub.body.data.subscription.subscriptionNumber
    );
    expect(mine).toBeTruthy();
    expect(mine.planName).toBeTruthy();
    expect(mine.items.length).toBeGreaterThan(0);
    expect(mine.billingPlan.monthlyAmount).toBeGreaterThan(0);
    expect(mine.totals.productCost).toBeUndefined();

    const orders = await agent.get('/api/account/orders');
    expect(orders.status).toBe(200);
    expect(
      orders.body.data.items.some(
        (order) => order.orderNumber === createdOrder.body.data.order.orderNumber
      )
    ).toBe(true);
    const guestOrderDetail = await agent.get(
      `/api/storefront/orders/${createdOrder.body.data.order.orderNumber}`
    );
    expect(guestOrderDetail.status).toBe(200);

    await agent.post('/api/auth/logout');
    const loginDni = await agent.post('/api/auth/login').send({
      identifier: '39.123.456',
      password: 'Cliente1234!',
    });
    expect(loginDni.status).toBe(200);

    const phoneAgent = request.agent(app);
    const loginPhone = await phoneAgent.post('/api/auth/login').send({
      identifier: '+54 9 11 5555-4444',
      password: 'Cliente1234!',
    });
    expect(loginPhone.status).toBe(200);
    const subsAfterLogin = await phoneAgent.get('/api/account/subscriptions');
    expect(subsAfterLogin.status).toBe(200);
    expect(subsAfterLogin.body.data.items.length).toBeGreaterThanOrEqual(1);

    const duplicate = await request(app).post('/api/auth/register').send({
      name: 'Otra Persona',
      phone: '1155554444',
      password: 'Cliente1234!',
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.code).toBe('PHONE_IN_USE');

    const email = `suscripto-${Date.now()}@example.com`;
    const updated = await phoneAgent.patch('/api/account/profile').send({
      name: 'Cliente Suscripto',
      email,
      phone,
      dni,
    });
    expect(updated.status).toBe(200);
    expect(updated.body.data.user.email).toBe(email);
  });

  test('checkout, reserva de stock y cancelación del cliente', async () => {
    const before = await request(app).get(`/api/storefront/products/${product.slug}`);
    const initialStock = before.body.data.product.stock;

    const email = `cancelacion-${Date.now()}@example.com`;
    const created = await createTransferOrder(email);
    expect(created.status).toBe(201);
    expect(created.body.data.order.status).toBe('pendiente_pago');
    expect(created.body.data.order.paymentStatus).toBe('pendiente');

    cancelledOrder = created.body.data.order;
    const orderNumber = cancelledOrder.orderNumber;

    const afterOrder = await request(app).get(`/api/storefront/products/${product.slug}`);
    expect(afterOrder.body.data.product.stock).toBe(initialStock - 1);

    const lookup = await request(app)
      .get(`/api/storefront/orders/${orderNumber}`)
      .query({ email });
    expect(lookup.status).toBe(200);
    expect(lookup.body.data.order.orderNumber).toBe(orderNumber);

    const forbidden = await request(app)
      .post(`/api/storefront/orders/${orderNumber}/cancel`)
      .send({ email: 'otro@example.com' });
    expect(forbidden.status).toBe(403);

    const cancelled = await request(app)
      .post(`/api/storefront/orders/${orderNumber}/cancel`)
      .send({ email });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.order.status).toBe('cancelado');

    const afterCancel = await request(app).get(`/api/storefront/products/${product.slug}`);
    expect(afterCancel.body.data.product.stock).toBe(initialStock);

    const secondCancel = await request(app)
      .post(`/api/storefront/orders/${orderNumber}/cancel`)
      .send({ email });
    expect(secondCancel.status).toBe(422);
    expect(secondCancel.body.code).toBe('ORDER_NOT_CANCELLABLE');
  });

  test('comprobante y gestión administrativa del pedido', async () => {
    const email = `admin-${Date.now()}@example.com`;
    const created = await createTransferOrder(email);
    expect(created.status).toBe(201);
    const order = created.body.data.order;

    const receipt = await request(app)
      .post(`/api/storefront/orders/${order.orderNumber}/receipt`)
      .field('email', email)
      .attach('file', Buffer.from('fake-image'), { filename: 'comprobante.png', contentType: 'image/png' });
    expect(receipt.status).toBe(503);
    expect(receipt.body.code).toBe('MEDIA_NOT_CONFIGURED');

    const agent = request.agent(app);
    const login = await agent
      .post('/api/auth/login')
      .send({ email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
    expect(login.status).toBe(200);

    const catalog = await agent.get('/api/admin/catalog/summary');
    expect(catalog.status).toBe(200);
    expect(catalog.body.data.products.total).toBeGreaterThan(0);

    const content = await agent.get('/api/admin/content/summary');
    expect(content.status).toBe(200);
    expect(content.body.data.orders).toBeGreaterThanOrEqual(2);

    const recent = await agent.get('/api/admin/orders?limit=5');
    expect(recent.status).toBe(200);
    expect(recent.body.data.items.length).toBeGreaterThanOrEqual(2);

    const updated = await agent
      .patch(`/api/admin/orders/${order.id}`)
      .send({ status: 'en_preparacion', note: 'Preparando el pedido E2E.' });
    expect(updated.status).toBe(200);
    expect(updated.body.data.order.status).toBe('en_preparacion');

    const detail = await agent.get(`/api/admin/orders/${order.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.order.statusHistory.length).toBeGreaterThan(1);
  });

  test('ordena productos por lista desde el admin', async () => {
    const agent = request.agent(app);
    const login = await agent
      .post('/api/auth/login')
      .send({ email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
    expect(login.status).toBe(200);

    const initial = await agent.get('/api/admin/catalog/ordering?list=catalog');
    expect(initial.status).toBe(200);
    const catalogItems = initial.body.data.items;
    expect(catalogItems.length).toBeGreaterThan(1);

    const reorderedIds = [
      catalogItems[1].id,
      catalogItems[0].id,
      ...catalogItems.slice(2).map((item) => item.id),
    ];
    const save = await agent.patch('/api/admin/catalog/ordering').send({
      list: 'catalog',
      ids: reorderedIds,
    });
    expect(save.status).toBe(200);
    expect(save.body.data.updated).toBe(reorderedIds.length);

    const updated = await agent.get('/api/admin/catalog/ordering?list=catalog');
    expect(updated.status).toBe(200);
    expect(updated.body.data.items[0].id).toBe(catalogItems[1].id);
    expect(updated.body.data.items[1].id).toBe(catalogItems[0].id);

    const featured = await agent.get('/api/admin/catalog/ordering?list=featured');
    expect(featured.status).toBe(200);
    expect(Array.isArray(featured.body.data.items)).toBe(true);

    if (featured.body.data.items.length) {
      const target = featured.body.data.items[0];
      const removed = await agent.delete(
        `/api/admin/catalog/ordering/featured/${target.id}`
      );
      expect(removed.status).toBe(200);
      expect(removed.body.data.name).toBe(target.name);

      const featuredAfter = await agent.get('/api/admin/catalog/ordering?list=featured');
      expect(
        featuredAfter.body.data.items.some((item) => item.id === target.id)
      ).toBe(false);
    }

    const notRemovable = await agent.delete(
      `/api/admin/catalog/ordering/catalog/${catalogItems[0].id}`
    );
    expect(notRemovable.status).toBe(422);
    expect(notRemovable.body.code).toBe('ORDERING_REMOVE_NOT_SUPPORTED');

    const stockProduct = catalogItems[0];
    const stockBefore =
      stockProduct.type === 'bulk' ? stockProduct.stockKg : stockProduct.stock;
    const stockField = stockProduct.type === 'bulk' ? 'stockKg' : 'stock';
    const stockUpdate = await agent
      .patch(`/api/admin/products/${stockProduct.id}/stock`)
      .send({ [stockField]: stockBefore + 5 });
    expect(stockUpdate.status).toBe(200);
    expect(stockUpdate.body.data.product[stockField]).toBe(stockBefore + 5);

    const invalid = await agent.get('/api/admin/catalog/ordering?list=invalida');
    expect(invalid.status).toBe(422);
    expect(invalid.body.code).toBe('INVALID_ORDERING_LIST');
  });

  test('registra un pedido por WhatsApp sin email y aparece en el admin', async () => {
    const created = await request(app)
      .post('/api/storefront/orders')
      .send({
        customer: {
          firstName: 'Cliente',
          lastName: 'WhatsApp',
          email: '',
          phone: '1198765432',
        },
        items: [{ productId: unitProduct.id, quantity: 1 }],
        deliveryMethod: 'pickup',
        paymentMethod: 'whatsapp',
        notes: 'Pedido de prueba por WhatsApp',
      });
    expect(created.status).toBe(201);
    expect(created.body.data.order.paymentMethod).toBe('whatsapp');
    expect(created.body.data.order.status).toBe('pendiente_pago');
    expect(created.body.data.order.customer.email).toBe('');
    expect(created.body.data.order.customer.phone).toBe('1198765432');
    expect(created.body.data.order.expiresAt).toBeTruthy();

    const agent = request.agent(app);
    const login = await agent
      .post('/api/auth/login')
      .send({ email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
    expect(login.status).toBe(200);

    const list = await agent.get('/api/admin/orders').query({ search: created.body.data.order.orderNumber });
    expect(list.status).toBe(200);
    expect(list.body.data.items).toHaveLength(1);
    expect(list.body.data.items[0].paymentMethod).toBe('whatsapp');
    expect(list.body.data.items[0].notes).toBe('Pedido de prueba por WhatsApp');

    const missingEmail = await request(app)
      .post('/api/storefront/orders')
      .send({
        customer: {
          firstName: 'Cliente',
          lastName: 'Transferencia',
          email: '',
          phone: '1198765432',
        },
        items: [{ productId: unitProduct.id, quantity: 1 }],
        deliveryMethod: 'pickup',
        paymentMethod: 'transferencia',
      });
    expect(missingEmail.status).toBe(422);
    expect(missingEmail.body.code).toBe('CUSTOMER_EMAIL_INVALID');
  });
});
