const os = require('os');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.mock('../src/services/email.service', () => ({
  sendOrderConfirmation: jest.fn().mockResolvedValue({ sent: true }),
  sendNewOrderNotification: jest.fn().mockResolvedValue({ sent: true }),
  sendPaymentReceived: jest.fn().mockResolvedValue({ sent: true }),
  sendPaymentFailed: jest.fn().mockResolvedValue({ sent: true }),
  sendAdminPaymentFailedNotification: jest.fn().mockResolvedValue({ sent: true }),
  sendStatusChange: jest.fn().mockResolvedValue({ sent: true }),
}));

jest.mock('../src/services/payment.service', () => ({
  isMercadoPagoConfigured: jest.fn(() => true),
  hasMercadoPagoBricks: jest.fn(() => true),
  getMercadoPagoPublicKey: jest.fn(() => 'APP_USR-public-key'),
  createPreference: jest.fn(),
  createCardPayment: jest.fn(),
}));

const emailService = require('../src/services/email.service');
const paymentService = require('../src/services/payment.service');

let mongod;
let Order;
let Product;
let SiteSettings;
let orderService;

function buildOrder(overrides = {}) {
  return new Order({
    orderNumber: overrides.orderNumber || 'PP-20261219-1001',
    customer: {
      firstName: 'Ana',
      lastName: 'Pérez',
      email: 'ana@example.com',
      phone: '1123456789',
    },
    items: [
      {
        product: new mongoose.Types.ObjectId(),
        name: 'Piedras sanitarias',
        type: 'unit',
        quantity: 1,
        subtotal: 1000,
        unitPrice: 1000,
      },
    ],
    status: 'pendiente_pago',
    deliveryMethod: 'pickup',
    paymentMethod: 'mercadopago',
    paymentStatus: 'pendiente',
    totals: { subtotal: 1000, discount: 0, shipping: 0, total: 1000 },
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    ...overrides,
  });
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri('poroto-order-payment'), {
    runtimeAdapters: { os },
  });
  Order = require('../src/models/Order');
  Product = require('../src/models/Product');
  SiteSettings = require('../src/models/SiteSettings');
  orderService = require('../src/services/order.service');
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  jest.clearAllMocks();
  await Order.deleteMany({});
  await Product.deleteMany({});
  await SiteSettings.deleteMany({});
  await SiteSettings.create({
    key: 'site',
    business: { name: 'Poroto Petshop', email: 'porotopetshop@gmail.com' },
  });
});

describe('confirmación de pagos de Mercado Pago', () => {
  test('aprueba el pago, marca el pedido como pagado y avisa una sola vez', async () => {
    const order = await buildOrder().save();

    const updated = await orderService.confirmPaymentByOrderNumber(order.orderNumber, {
      id: 555,
      status: 'approved',
      status_detail: 'accredited',
    });

    expect(updated.status).toBe('pagado');
    expect(updated.paymentStatus).toBe('aprobado');
    expect(updated.payment.paymentId).toBe('555');
    expect(updated.statusHistory.some((entry) => entry.status === 'pagado')).toBe(true);
    expect(emailService.sendPaymentReceived).toHaveBeenCalledTimes(1);
    expect(emailService.sendNewOrderNotification).toHaveBeenCalledTimes(1);

    // Webhook o respuesta repetida: no vuelve a enviar correos.
    const repeated = await orderService.confirmPaymentByOrderNumber(order.orderNumber, {
      id: 555,
      status: 'approved',
      status_detail: 'accredited',
    });
    expect(repeated.status).toBe('pagado');
    expect(emailService.sendPaymentReceived).toHaveBeenCalledTimes(1);
    expect(emailService.sendNewOrderNotification).toHaveBeenCalledTimes(1);
  });

  test('un pago en proceso no rechaza el pedido ni envía correos', async () => {
    const order = await buildOrder().save();

    const updated = await orderService.confirmPaymentByOrderNumber(order.orderNumber, {
      id: 777,
      status: 'in_process',
      status_detail: 'pending_contingency',
    });

    expect(updated.status).toBe('pendiente_pago');
    expect(updated.paymentStatus).toBe('pendiente');
    expect(emailService.sendPaymentReceived).not.toHaveBeenCalled();
    expect(emailService.sendNewOrderNotification).not.toHaveBeenCalled();
    expect(emailService.sendPaymentFailed).not.toHaveBeenCalled();
    expect(emailService.sendAdminPaymentFailedNotification).not.toHaveBeenCalled();
  });

  test('un pago rechazado avisa por email pero no se marca como venta ni avisa pedido nuevo', async () => {
    const order = await buildOrder().save();

    const updated = await orderService.confirmPaymentByOrderNumber(order.orderNumber, {
      id: 888,
      status: 'rejected',
      status_detail: 'cc_rejected_insufficient_amount',
    });

    expect(updated.status).toBe('pendiente_pago');
    expect(updated.paymentStatus).toBe('rechazado');
    expect(updated.statusHistory.at(-1).note).toContain('cc_rejected_insufficient_amount');
    expect(emailService.sendPaymentFailed).toHaveBeenCalledTimes(1);
    expect(emailService.sendAdminPaymentFailedNotification).toHaveBeenCalledTimes(1);
    expect(emailService.sendPaymentReceived).not.toHaveBeenCalled();
    expect(emailService.sendNewOrderNotification).not.toHaveBeenCalled();

    // El mismo rechazo repetido (webhook + respuesta del checkout) no vuelve a notificar.
    await orderService.confirmPaymentByOrderNumber(order.orderNumber, {
      id: 888,
      status: 'rejected',
      status_detail: 'cc_rejected_insufficient_amount',
    });
    expect(emailService.sendPaymentFailed).toHaveBeenCalledTimes(1);
    expect(emailService.sendAdminPaymentFailedNotification).toHaveBeenCalledTimes(1);
  });

  test('un reintento aprobado después de un rechazo confirma el pedido', async () => {
    const order = await buildOrder().save();
    await orderService.confirmPaymentByOrderNumber(order.orderNumber, {
      id: 889,
      status: 'rejected',
    });
    const updated = await orderService.confirmPaymentByOrderNumber(order.orderNumber, {
      id: 890,
      status: 'approved',
    });
    expect(updated.status).toBe('pagado');
    expect(updated.paymentStatus).toBe('aprobado');
    expect(emailService.sendPaymentReceived).toHaveBeenCalledTimes(1);
    expect(emailService.sendNewOrderNotification).toHaveBeenCalledTimes(1);
  });
});

describe('pago con tarjeta desde el checkout', () => {
  test('cobra el pedido con Mercado Pago y devuelve el resultado aprobado', async () => {
    const order = await buildOrder({ orderNumber: 'PP-20261219-2002' }).save();
    paymentService.createCardPayment.mockResolvedValue({
      id: 999,
      status: 'approved',
      status_detail: 'accredited',
    });

    const result = await orderService.payOrderWithCard({
      orderNumber: order.orderNumber,
      email: 'ana@example.com',
      paymentData: { token: 'tok_123456789' },
      notificationUrl: 'https://api.porotopetshop.com.ar/api/payments/mercadopago/webhook',
    });

    expect(paymentService.createCardPayment).toHaveBeenCalledTimes(1);
    expect(result.status).toBe('approved');
    expect(result.order.status).toBe('pagado');
    expect(result.order.paymentStatus).toBe('aprobado');
    expect(emailService.sendPaymentReceived).toHaveBeenCalledTimes(1);
    expect(emailService.sendNewOrderNotification).toHaveBeenCalledTimes(1);
  });

  test('en el rechazo del checkout devuelve rechazado, avisa y permite reintentar', async () => {
    const order = await buildOrder({
      orderNumber: 'PP-20261219-2003',
      paymentStatus: 'pendiente',
    }).save();
    paymentService.createCardPayment.mockResolvedValue({
      id: 1000,
      status: 'rejected',
      status_detail: 'cc_rejected_bad_filled_security_code',
    });

    const result = await orderService.payOrderWithCard({
      orderNumber: order.orderNumber,
      email: 'ana@example.com',
      paymentData: { token: 'tok_123456780' },
      notificationUrl: 'https://api.porotopetshop.com.ar/api/payments/mercadopago/webhook',
    });

    expect(result.status).toBe('rejected');
    expect(result.statusDetail).toBe('cc_rejected_bad_filled_security_code');
    expect(result.order.paymentStatus).toBe('rechazado');
    expect(result.order.status).toBe('pendiente_pago');
    expect(emailService.sendPaymentFailed).toHaveBeenCalledTimes(1);
    expect(emailService.sendAdminPaymentFailedNotification).toHaveBeenCalledTimes(1);
    expect(emailService.sendPaymentReceived).not.toHaveBeenCalled();
    expect(emailService.sendNewOrderNotification).not.toHaveBeenCalled();
  });

  test('rechaza pagar un pedido ajeno o vencido antes de llamar a Mercado Pago', async () => {
    const order = await buildOrder({ orderNumber: 'PP-20261219-2004' }).save();

    await expect(
      orderService.payOrderWithCard({
        orderNumber: order.orderNumber,
        email: 'otra@example.com',
        paymentData: { token: 'tok_123456781' },
      })
    ).rejects.toMatchObject({ code: 'ORDER_FORBIDDEN' });

    await Order.updateOne(
      { _id: order._id },
      { $set: { expiresAt: new Date(Date.now() - 1000) } }
    );
    await expect(
      orderService.payOrderWithCard({
        orderNumber: order.orderNumber,
        email: 'ana@example.com',
        paymentData: { token: 'tok_123456782' },
      })
    ).rejects.toMatchObject({ code: 'ORDER_EXPIRED' });
    expect(paymentService.createCardPayment).not.toHaveBeenCalled();
  });
});

const { normalizePhone, normalizeDni } = require('../src/utils/identity');

describe('venta por kilo suelto de productos por unidad', () => {
  const baseCustomer = {
    firstName: 'Ana',
    lastName: 'Pérez',
    email: 'ana@example.com',
    phone: '1123456789',
  };

  test('agrega kg sueltos, descuenta stockKg y lo libera al cancelar', async () => {
    const product = await new Product({
      name: 'Royal Canin Adulto 15 kg',
      slug: 'royal-canin-adulto-15kg-test',
      type: 'unit',
      price: 72000,
      pricePerKg: 9600,
      saleByKg: true,
      stock: 5,
      stockKg: 10,
      weightKg: 15,
      status: 'activo',
    }).save();

    const result = await orderService.createOrder(
      {
        customer: baseCustomer,
        items: [{ productId: product._id.toString(), kg: 1.5 }],
        deliveryMethod: 'pickup',
        shipping: {},
        paymentMethod: 'whatsapp',
      },
      {
        siteUrl: 'https://porotopetshop.com.ar',
        notificationUrl: 'https://api.porotopetshop.com.ar/api/payments/mercadopago/webhook',
      }
    );

    const order = result.order;
    expect(order.items[0].type).toBe('bulk');
    expect(order.items[0].kg).toBe(1.5);
    expect(order.items[0].pricePerKg).toBe(9600);
    expect(order.items[0].subtotal).toBe(14400);
    expect(order.items[0].name).toContain('Por kg');

    const afterOrder = await Product.findById(product._id).lean();
    expect(afterOrder.stockKg).toBe(8.5);
    expect(afterOrder.stock).toBe(5);

    await orderService.cancelOrderForCustomer({
      orderNumber: order.orderNumber,
      email: 'ana@example.com',
    });
    const restored = await Product.findById(product._id).lean();
    expect(restored.stockKg).toBe(10);
    expect(restored.stock).toBe(5);
  });

  test('calcula el precio por kg desde la bolsa si no hay precio propio', async () => {
    const product = await new Product({
      name: 'Bolsa con precio calculado',
      slug: 'bolsa-precio-calculado-test',
      type: 'unit',
      price: 72000,
      saleByKg: true,
      stock: 3,
      stockKg: 5,
      weightKg: 15,
      status: 'activo',
    }).save();

    const result = await orderService.createOrder(
      {
        customer: baseCustomer,
        items: [{ productId: product._id.toString(), kg: 1 }],
        deliveryMethod: 'pickup',
        shipping: {},
        paymentMethod: 'whatsapp',
      },
      { siteUrl: 'https://porotopetshop.com.ar' }
    );

    expect(result.order.items[0].pricePerKg).toBe(4800);
    expect(result.order.items[0].subtotal).toBe(4800);
  });

  test('rechaza kg sueltos si la venta por kg está desactivada', async () => {
    const product = await new Product({
      name: 'Solo por unidad',
      slug: 'solo-por-unidad-test',
      type: 'unit',
      price: 12000,
      saleByKg: false,
      stock: 4,
      stockKg: 10,
      status: 'activo',
    }).save();

    await expect(
      orderService.createOrder(
        {
          customer: baseCustomer,
          items: [{ productId: product._id.toString(), kg: 1 }],
          deliveryMethod: 'pickup',
          shipping: {},
          paymentMethod: 'whatsapp',
        },
        { siteUrl: 'https://porotopetshop.com.ar' }
      )
    ).rejects.toMatchObject({ code: 'KG_SALE_UNAVAILABLE' });
    expect((await Product.findById(product._id).lean()).stockKg).toBe(10);
  });
});

describe('búsqueda de pedidos en el panel', () => {
  test('encuentra por número de pedido, DNI, email o teléfono', async () => {
    const phone = '011 3475-0981';
    const dni = '30.123.456';
    await buildOrder({
      orderNumber: 'PP-20261219-6001',
      customer: {
        firstName: 'Ana',
        lastName: 'Pérez',
        email: 'ana@example.com',
        phone,
        phoneNormalized: normalizePhone(phone),
        dni,
        dniNormalized: normalizeDni(dni),
      },
      status: 'pagado',
      paymentStatus: 'aprobado',
    }).save();
    await buildOrder({
      orderNumber: 'PP-20261219-6002',
      customer: {
        firstName: 'Bruno',
        lastName: 'Gómez',
        email: 'bruno@example.com',
        phone: '11 5555-4444',
        phoneNormalized: normalizePhone('11 5555-4444'),
        dni: '40.999.888',
        dniNormalized: normalizeDni('40.999.888'),
      },
    }).save();

    const byNumber = await orderService.listAdminOrders({ search: 'pp-20261219-6001' });
    expect(byNumber.items.map((item) => item.orderNumber)).toEqual(['PP-20261219-6001']);

    for (const term of ['30.123.456', '30123456', '30 123 456']) {
      const result = await orderService.listAdminOrders({ search: term });
      expect(result.items.map((item) => item.orderNumber)).toEqual(['PP-20261219-6001']);
    }

    for (const term of ['011 3475-0981', '01134750981', '+54 9 11 3475-0981', '3475-0981']) {
      const result = await orderService.listAdminOrders({ search: term });
      expect(result.items.map((item) => item.orderNumber)).toEqual(['PP-20261219-6001']);
    }

    const byEmail = await orderService.listAdminOrders({ search: 'BRUNO@example.com' });
    expect(byEmail.items.map((item) => item.orderNumber)).toEqual(['PP-20261219-6002']);

    const noMatch = await orderService.listAdminOrders({ search: '99.999.999' });
    expect(noMatch.items).toHaveLength(0);
  });
});

describe('seguimiento público de pedidos', () => {
  test('verifica con email, teléfono o DNI y no expone notas internas', async () => {
    const order = await buildOrder({
      orderNumber: 'PP-20261219-4001',
      internalNotes: 'nota interna que no debe salir',
      payment: { preferenceId: 'pref-123', receiptPublicId: 'receipt-secret' },
    }).save();
    await Order.updateOne(
      { _id: order._id },
      {
        $set: {
          'customer.dni': '30123456',
          'customer.dniNormalized': '30123456',
          'customer.phone': '11 2345-6789',
          'customer.phoneNormalized': '1123456789',
        },
      }
    );

    const byEmail = await orderService.getOrderForCustomer({
      orderNumber: order.orderNumber,
      verification: 'ANA@example.com',
    });
    expect(byEmail.orderNumber).toBe('PP-20261219-4001');
    expect(byEmail.internalNotes).toBeUndefined();
    expect(byEmail.payment.preferenceId).toBeUndefined();
    expect(byEmail.payment.receiptPublicId).toBeUndefined();

    const byPhone = await orderService.getOrderForCustomer({
      orderNumber: order.orderNumber,
      verification: '11 2345-6789',
    });
    expect(byPhone.orderNumber).toBe('PP-20261219-4001');

    const byDni = await orderService.getOrderForCustomer({
      orderNumber: order.orderNumber,
      verification: '30.123.456',
    });
    expect(byDni.orderNumber).toBe('PP-20261219-4001');

    await expect(
      orderService.getOrderForCustomer({
        orderNumber: order.orderNumber,
        verification: 'otra@example.com',
      })
    ).rejects.toMatchObject({ code: 'ORDER_FORBIDDEN' });

    await expect(
      orderService.getOrderForCustomer({
        orderNumber: order.orderNumber,
        verification: '',
      })
    ).rejects.toMatchObject({ code: 'ORDER_FORBIDDEN' });
  });

  test('el seguimiento público por número de pedido muestra solo datos no sensibles', async () => {
    const order = await buildOrder({
      orderNumber: 'PP-20261219-4002',
      notes: 'Nota privada del cliente',
      deliveryMethod: 'delivery',
      shipping: {
        cost: 2500,
        zoneLabel: 'Caballito',
        address: {
          street: 'Av. Siempre Viva',
          number: '742',
          floor: '2B',
          city: 'CABA',
          province: 'Buenos Aires',
          postalCode: '1405',
          references: 'Timbre rojo',
        },
      },
      payment: { receiptUrl: 'https://res.cloudinary.com/demo/receipt.pdf' },
    }).save();

    const publicView = await orderService.getOrderForTracking({
      orderNumber: order.orderNumber,
    });
    expect(publicView.verified).toBe(false);
    expect(publicView.order.orderNumber).toBe('PP-20261219-4002');
    expect(publicView.order.status).toBe('pendiente_pago');
    expect(publicView.order.items).toHaveLength(1);
    expect(publicView.order.totals.total).toBe(1000);
    expect(publicView.order.customer).toEqual({ firstName: 'Ana' });
    expect(publicView.order.customer.email).toBeUndefined();
    expect(publicView.order.customer.phone).toBeUndefined();
    expect(publicView.order.shipping.address.street).toBeUndefined();
    expect(publicView.order.shipping.address.references).toBeUndefined();
    expect(publicView.order.shipping.address.city).toBe('CABA');
    expect(publicView.order.notes).toBeUndefined();
    expect(publicView.order.payment.receiptUrl).toBeUndefined();

    const wrongVerification = await orderService.getOrderForTracking({
      orderNumber: order.orderNumber,
      email: 'otra@example.com',
    });
    expect(wrongVerification.verified).toBe(false);
    expect(wrongVerification.order.customer.email).toBeUndefined();

    const verified = await orderService.getOrderForTracking({
      orderNumber: order.orderNumber,
      email: 'ana@example.com',
    });
    expect(verified.verified).toBe(true);
    expect(verified.order.customer.email).toBe('ana@example.com');
    expect(verified.order.customer.phone).toBe('1123456789');
    expect(verified.order.shipping.address.street).toBe('Av. Siempre Viva');
    expect(verified.order.payment.receiptUrl).toBe('https://res.cloudinary.com/demo/receipt.pdf');

    await expect(
      orderService.getOrderForTracking({ orderNumber: 'PP-00000000-0000' })
    ).rejects.toMatchObject({ code: 'ORDER_NOT_FOUND' });
  });
});

describe('eliminación de pedidos cancelados', () => {
  test('elimina un pedido cancelado y no permite borrar pedidos activos o pagados', async () => {
    const cancelled = await buildOrder({
      orderNumber: 'PP-20261219-3001',
      status: 'cancelado',
      stockReserved: false,
    }).save();
    const active = await buildOrder({
      orderNumber: 'PP-20261219-3002',
      status: 'pagado',
      paymentStatus: 'aprobado',
      stockReserved: false,
    }).save();

    await expect(orderService.deleteCancelledOrder(active._id)).rejects.toMatchObject({
      code: 'ORDER_NOT_CANCELLED',
    });
    expect(await Order.countDocuments({})).toBe(2);

    const removed = await orderService.deleteCancelledOrder(cancelled._id);
    expect(removed.orderNumber).toBe('PP-20261219-3001');
    expect(await Order.countDocuments({})).toBe(1);

    await expect(orderService.deleteCancelledOrder(cancelled._id)).rejects.toMatchObject({
      code: 'ORDER_NOT_FOUND',
    });
  });
});
