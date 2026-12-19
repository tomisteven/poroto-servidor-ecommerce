const crypto = require('crypto');
const Order = require('../models/Order');
const Product = require('../models/Product');
const SiteSettings = require('../models/SiteSettings');
const AppError = require('../utils/AppError');
const { parsePagination, buildPagination } = require('../utils/pagination');
const { quoteShipping, roundMoney } = require('./shipping.service');
const { validateCoupon, consumeCoupon } = require('./coupon.service');
const {
  isMercadoPagoConfigured,
  hasMercadoPagoBricks,
  getMercadoPagoPublicKey,
  createPreference,
  createCardPayment,
} = require('./payment.service');
const cloudinary = require('./cloudinary.service');
const {
  sendOrderConfirmation,
  sendNewOrderNotification,
  sendPaymentReceived,
  sendPaymentFailed,
  sendAdminPaymentFailedNotification,
  sendStatusChange,
} = require('./email.service');
const {
  PRODUCT_TYPES,
  ORDER_STATUS,
  PAYMENT_STATUS,
  PAYMENT_METHODS,
} = require('../config/constants');
const { formatOptionLabel, parseWeightKg } = require('../utils/productOption');
const { normalizeDni, normalizePhone, normalizeEmail, matchesCustomerIdentity } = require('../utils/identity');

const PAYMENT_LABELS = {
  mercadopago: 'Mercado Pago',
  transferencia: 'Transferencia bancaria',
  efectivo: 'Efectivo al retirar',
  whatsapp: 'WhatsApp',
};

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function activeOffer(product, now = new Date()) {
  if (product.offerPrice == null) return false;
  if (product.offerStartsAt && new Date(product.offerStartsAt) > now) return false;
  if (product.offerEndsAt && new Date(product.offerEndsAt) < now) return false;
  return product.type === PRODUCT_TYPES.UNIT;
}

async function generateOrderNumber() {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const date = new Date();
    const stamp = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(
      date.getDate()
    ).padStart(2, '0')}`;
    const suffix = crypto.randomInt(1000, 9999);
    const orderNumber = `PP-${stamp}-${suffix}`;
    const exists = await Order.exists({ orderNumber });
    if (!exists) return orderNumber;
  }
  throw new AppError('No pudimos generar el número de pedido.', 500, 'ORDER_NUMBER_ERROR');
}

function normalizeCustomer(input = {}, { requireEmail = true } = {}) {
  const phone = String(input.phone || '').trim().slice(0, 40);
  const dni = String(input.dni || '').trim().slice(0, 20);
  const customer = {
    firstName: String(input.firstName || '').trim().slice(0, 80),
    lastName: String(input.lastName || '').trim().slice(0, 80),
    email: String(input.email || '').trim().toLowerCase().slice(0, 180),
    phone,
    phoneNormalized: normalizePhone(phone),
    dni,
    dniNormalized: normalizeDni(dni),
  };

  if (!customer.firstName || !customer.lastName) {
    throw new AppError('Ingresá nombre y apellido.', 422, 'CUSTOMER_NAME_REQUIRED');
  }
  if (customer.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) {
    throw new AppError('Ingresá un email válido.', 422, 'CUSTOMER_EMAIL_INVALID');
  }
  if (!customer.email && requireEmail) {
    throw new AppError('Ingresá un email válido.', 422, 'CUSTOMER_EMAIL_INVALID');
  }
  if (!customer.phone) {
    throw new AppError('Ingresá un teléfono de contacto.', 422, 'CUSTOMER_PHONE_REQUIRED');
  }

  return customer;
}

function normalizeAddress(input = {}) {
  const hasCoordinate = (value) =>
    value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
  return {
    label: String(input.label || 'Casa').trim().slice(0, 40),
    recipient: String(input.recipient || '').trim().slice(0, 120),
    phone: String(input.phone || '').trim().slice(0, 40),
    street: String(input.street || '').trim().slice(0, 160),
    number: String(input.number || '').trim().slice(0, 20),
    floor: String(input.floor || '').trim().slice(0, 40),
    city: String(input.city || '').trim().slice(0, 100),
    province: String(input.province || '').trim().slice(0, 100),
    postalCode: String(input.postalCode || '').trim().slice(0, 20),
    references: String(input.references || '').trim().slice(0, 300),
    lat: hasCoordinate(input.lat) ? Number(input.lat) : null,
    lng: hasCoordinate(input.lng) ? Number(input.lng) : null,
    isDefault: Boolean(input.isDefault),
  };
}

function roundKg(value) {
  return Math.round((Number(value) || 0) * 1000) / 1000;
}

// Busca la presentación elegida. La bolsa de 1 kg de los productos
// fraccionados se genera sola y no vive en la base.
function findProductOption(product, optionId) {
  const id = String(optionId || '').trim();
  if (!id) return null;

  if (id === 'auto-1kg' && product.type === PRODUCT_TYPES.BULK) {
    const price = Math.round(Number(product.pricePerKg) || 0);
    if (price <= 0) return null;
    return {
      id,
      label: '1 kg',
      price,
      weightKg: 1,
      sku: '',
      stock: null,
      stockManaged: false,
    };
  }

  const option = (product.options || []).find(
    (item) => String(item._id || item.id || '') === id && item.isActive !== false
  );
  if (!option || !(Number(option.price) > 0)) return null;

  return {
    id,
    label: formatOptionLabel(option.label),
    price: Number(option.price),
    weightKg: parseWeightKg(option.label) || 0,
    sku: option.sku || '',
    stock: option.stock === null || option.stock === undefined ? null : Number(option.stock),
    stockManaged: option.stock !== null && option.stock !== undefined,
  };
}

function insufficientStock(product, extra = {}) {
  return new AppError(
    `No hay stock suficiente de ${product.name}.`,
    409,
    'INSUFFICIENT_STOCK',
    extra
  );
}

async function resolveItems(rawItems = [], settings) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new AppError('Tu carrito está vacío.', 422, 'EMPTY_CART');
  }
  if (rawItems.length > 50) {
    throw new AppError('El carrito tiene demasiados productos.', 422, 'CART_TOO_LARGE');
  }

  const ids = [...new Set(rawItems.map((item) => String(item.productId || item.id || '')))];
  if (ids.some((id) => !/^[a-f0-9]{24}$/i.test(id))) {
    throw new AppError('Hay un producto inválido en el carrito.', 422, 'INVALID_PRODUCT');
  }

  const products = await Product.find({
    _id: { $in: ids },
    status: 'activo',
    subscriptionOnly: { $ne: true },
  }).lean();
  const byId = new Map(products.map((product) => [product._id.toString(), product]));
  const bulkConfig = settings?.bulk || {};
  const now = new Date();

  return rawItems.map((raw) => {
    const product = byId.get(String(raw.productId || raw.id));
    if (!product) {
      throw new AppError('Uno de los productos ya no está disponible.', 409, 'PRODUCT_UNAVAILABLE');
    }

    const requestedOptionId = String(raw.optionId || '').trim();
    if (requestedOptionId) {
      const option = findProductOption(product, requestedOptionId);
      if (!option) {
        throw new AppError(
          `La presentación elegida de ${product.name} ya no está disponible.`,
          409,
          'OPTION_UNAVAILABLE'
        );
      }

      const quantity = Math.max(Math.floor(Number(raw.quantity) || 0), 0);
      if (quantity < 1) {
        throw new AppError(`Indicá la cantidad de ${product.name}.`, 422, 'INVALID_QUANTITY');
      }

      const optionWeightKg = option.weightKg || Number(product.weightKg) || 0;
      const totalWeight = roundKg(optionWeightKg * quantity);
      const stockSource = option.stockManaged
        ? 'option'
        : product.type === PRODUCT_TYPES.BULK
          ? 'kg'
          : 'quantity';

      if (stockSource === 'option' && Number(option.stock) < quantity) {
        throw insufficientStock(product, { available: option.stock, requested: quantity });
      }
      if (stockSource === 'kg' && Number(product.stockKg || 0) < totalWeight) {
        throw insufficientStock(product, { available: product.stockKg, requested: totalWeight });
      }
      if (stockSource === 'quantity' && Number(product.stock || 0) < quantity) {
        throw insufficientStock(product, { available: product.stock, requested: quantity });
      }

      const subtotal = roundMoney(option.price * quantity);
      return {
        product,
        item: {
          product: product._id,
          name: `${product.name} — ${option.label}`,
          sku: option.sku || product.sku || '',
          type: 'unit',
          image:
            product.images?.find((image) => image.isPrimary)?.url || product.images?.[0]?.url || '',
          quantity,
          kg: 0,
          unitPrice: option.price,
          pricePerKg: 0,
          optionId: option.id,
          variantLabel: option.label,
          optionWeightKg,
          optionStockManaged: option.stockManaged,
          stockSource,
          subtotal,
        },
        categoryId: product.category ? String(product.category) : '',
        weightKg: totalWeight,
      };
    }

    if (
      raw.kg !== undefined &&
      raw.kg !== null &&
      product.type !== PRODUCT_TYPES.BULK &&
      !product.saleByKg
    ) {
      throw new AppError(
        `${product.name} ya no se vende por kilo suelto.`,
        409,
        'KG_SALE_UNAVAILABLE'
      );
    }

    const sellsLooseKg =
      product.type === PRODUCT_TYPES.BULK ||
      (Boolean(product.saleByKg) && raw.kg !== undefined && raw.kg !== null);

    if (sellsLooseKg) {
      const effectivePricePerKg =
        product.type === PRODUCT_TYPES.BULK
          ? Number(product.pricePerKg) || 0
          : Number(product.pricePerKg) > 0
            ? Number(product.pricePerKg)
            : Number(product.weightKg) > 0 && Number(product.price) > 0
              ? Math.round(Number(product.price) / Number(product.weightKg))
              : 0;

      if (effectivePricePerKg <= 0) {
        throw new AppError(
          `El producto ${product.name} no tiene precio por kilo disponible.`,
          409,
          'KG_PRICE_UNAVAILABLE'
        );
      }

      const minKg = Number(product.bulkMinKg ?? bulkConfig.minKg ?? 0.5);
      const stepKg = Number(product.bulkStepKg ?? bulkConfig.stepKg ?? 0.5);
      let kg = roundKg(
        product.type === PRODUCT_TYPES.BULK ? raw.kg ?? raw.quantity : raw.kg
      );

      if (!Number.isFinite(kg) || kg <= 0) {
        throw new AppError(`Indicá los kilos de ${product.name}.`, 422, 'INVALID_KG');
      }
      if (kg < minKg) {
        throw new AppError(
          `El mínimo de ${product.name} es ${minKg} kg.`,
          422,
          'BULK_MIN_KG',
          { minKg }
        );
      }
      if (stepKg > 0) {
        kg = Math.round(kg / stepKg) * stepKg;
        kg = roundKg(kg);
      }
      if (kg < minKg) kg = minKg;

      const subtotal = roundMoney(effectivePricePerKg * kg);
      const minAmount = Number(product.bulkMinAmount || 0);
      if (minAmount > 0 && subtotal < minAmount) {
        throw new AppError(
          `La compra mínima de ${product.name} es $${minAmount.toLocaleString('es-AR')}.`,
          422,
          'BULK_MIN_AMOUNT',
          { minAmount }
        );
      }
      if (Number(product.stockKg || 0) < kg) {
        throw new AppError(
          `No hay stock suficiente de ${product.name}.`,
          409,
          'INSUFFICIENT_STOCK',
          { available: Number(product.stockKg || 0), requested: kg }
        );
      }

      return {
        product,
        item: {
          product: product._id,
          name: product.type === PRODUCT_TYPES.BULK ? product.name : `${product.name} — Por kg`,
          sku: product.sku || '',
          type: PRODUCT_TYPES.BULK,
          image: product.images?.find((image) => image.isPrimary)?.url || product.images?.[0]?.url || '',
          quantity: 0,
          kg,
          unitPrice: 0,
          pricePerKg: effectivePricePerKg,
          stockSource: 'kg',
          subtotal,
        },
        categoryId: product.category ? String(product.category) : '',
        weightKg: kg,
      };
    }

    const quantity = Math.max(Math.floor(Number(raw.quantity) || 0), 0);
    if (quantity < 1) {
      throw new AppError(`Indicá la cantidad de ${product.name}.`, 422, 'INVALID_QUANTITY');
    }
    if (product.stock < quantity) {
      throw new AppError(
        `No hay stock suficiente de ${product.name}.`,
        409,
        'INSUFFICIENT_STOCK',
        { available: product.stock, requested: quantity }
      );
    }

    const unitPrice = activeOffer(product, now) ? product.offerPrice : product.price;
    const subtotal = roundMoney(unitPrice * quantity);

    return {
      product,
      item: {
        product: product._id,
        name: product.name,
        sku: product.sku || '',
        type: product.type,
        image: product.images?.find((image) => image.isPrimary)?.url || product.images?.[0]?.url || '',
        quantity,
        kg: 0,
        unitPrice,
        pricePerKg: 0,
        stockSource: 'quantity',
        subtotal,
      },
      categoryId: product.category ? String(product.category) : '',
      weightKg: (Number(product.weightKg) || 0) * quantity,
    };
  });
}

function stockUpdateFor(item) {
  const optionManaged = Boolean(item.optionId) && item.optionStockManaged;
  if (optionManaged) {
    return {
      filter: {
        options: {
          $elemMatch: { _id: item.optionId, stock: { $gte: item.quantity } },
        },
      },
      increment: { 'options.$.stock': -item.quantity },
    };
  }

  const source =
    item.optionId
      ? item.stockSource === 'kg'
        ? 'kg'
        : 'quantity'
      : item.type === PRODUCT_TYPES.BULK
        ? 'kg'
        : 'quantity';

  if (source === 'kg') {
    const weight = roundKg(
      item.optionId ? (Number(item.optionWeightKg) || 0) * (Number(item.quantity) || 0) : item.kg
    );
    return {
      filter: { stockKg: { $gte: weight } },
      increment: { stockKg: -weight },
      weight,
    };
  }

  return {
    filter: { stock: { $gte: item.quantity } },
    increment: { stock: -item.quantity },
  };
}

async function reserveStock(lines) {
  const reserved = [];

  for (const line of lines) {
    const { filter, increment, weight } = stockUpdateFor(line.item);
    const result = await Product.updateOne(
      { _id: line.product._id, status: 'activo', ...filter },
      { $inc: increment }
    );

    if (result.modifiedCount !== 1) {
      await releaseStock(reserved);
      throw new AppError(
        `No hay stock suficiente de ${line.product.name}.`,
        409,
        'INSUFFICIENT_STOCK',
        {
          productId: line.product._id.toString(),
          ...(weight !== undefined ? { requested: weight } : {}),
        }
      );
    }
    reserved.push(line);
  }

  return reserved;
}

async function releaseStock(lines = []) {
  await Promise.all(
    lines.map((line) => {
      const item = line.item || line;
      const optionManaged = Boolean(item.optionId) && item.optionStockManaged;

      if (optionManaged) {
        return Product.updateOne(
          { _id: line.product?._id || line.product, 'options._id': item.optionId },
          { $inc: { 'options.$.stock': Number(item.quantity) || 0 } }
        );
      }

      const source =
        item.optionId
          ? item.stockSource === 'kg'
            ? 'kg'
            : 'quantity'
          : item.type === PRODUCT_TYPES.BULK
            ? 'kg'
            : 'quantity';

      const update =
        source === 'kg'
          ? {
              $inc: {
                stockKg:
                  item.optionId
                    ? roundKg((Number(item.optionWeightKg) || 0) * (Number(item.quantity) || 0))
                    : Number(item.kg) || 0,
              },
            }
          : { $inc: { stock: Number(item.quantity) || 0 } };

      return Product.updateOne({ _id: line.product?._id || line.product }, update);
    })
  );
}

async function releaseOrderStock(order) {
  if (!order.stockReserved) return;
  await releaseStock(order.items);
  order.stockReserved = false;
}

function resolveExpiration(paymentMethod, settings) {
  const now = Date.now();
  if (paymentMethod === 'efectivo') {
    return new Date(now + (Number(settings?.payments?.cashReservationHours) || 24) * 60 * 60 * 1000);
  }
  if (paymentMethod === 'transferencia' || paymentMethod === 'whatsapp') {
    return new Date(now + 48 * 60 * 60 * 1000);
  }
  return new Date(now + 60 * 60 * 1000);
}

async function createOrder(payload = {}, { user = null, siteUrl = '', notificationUrl = '' } = {}) {
  const settings = await SiteSettings.findOne({ key: 'site' }).lean();
  const paymentMethod = PAYMENT_METHODS.includes(payload.paymentMethod)
    ? payload.paymentMethod
    : 'transferencia';
  const mpFlow = payload.mpFlow === 'card' ? 'card' : 'checkout';
  const isWhatsapp = paymentMethod === 'whatsapp';
  const customer = normalizeCustomer(payload.customer, { requireEmail: !isWhatsapp });
  const lines = await resolveItems(payload.items, settings);
  const subtotal = roundMoney(lines.reduce((total, line) => total + line.item.subtotal, 0));
  const weightKg = lines.reduce((total, line) => total + line.weightKg, 0);

  const deliveryMethod = payload.deliveryMethod === 'pickup' ? 'pickup' : 'delivery';
  const address = normalizeAddress(payload.shipping || payload.address || {});

  let shipping;
  let shippingPending = false;
  try {
    shipping = await quoteShipping({
      deliveryMethod,
      ...address,
      subtotal,
      weightKg,
    });
  } catch (error) {
    // En el checkout por WhatsApp el envío puede coordinarse a mano si la zona
    // no se puede cotizar automáticamente; el pedido igual queda registrado.
    if (!isWhatsapp || deliveryMethod !== 'delivery') throw error;
    shippingPending = true;
    shipping = {
      deliveryMethod,
      distanceKm: null,
      cost: 0,
      freeShippingApplied: false,
      zoneLabel: 'A coordinar por WhatsApp',
      estimatedDeliveryText: settings?.shipping?.estimatedDeliveryText || '',
    };
  }

  if (paymentMethod === 'mercadopago' && !isMercadoPagoConfigured()) {
    throw new AppError(
      'Mercado Pago no está disponible en este momento. Elegí transferencia o efectivo.',
      503,
      'PAYMENT_NOT_CONFIGURED'
    );
  }
  if (paymentMethod === 'mercadopago' && mpFlow === 'card' && !hasMercadoPagoBricks()) {
    throw new AppError(
      'El pago con tarjeta en la tienda no está disponible. Probá pagando desde Mercado Pago.',
      503,
      'PAYMENT_NOT_CONFIGURED'
    );
  }
  if (paymentMethod === 'transferencia' && settings?.payments?.transferEnabled === false) {
    throw new AppError('La transferencia no está disponible.', 422, 'TRANSFER_DISABLED');
  }
  if (paymentMethod === 'efectivo' && settings?.payments?.cashEnabled === false) {
    throw new AppError('El pago en efectivo no está disponible.', 422, 'CASH_DISABLED');
  }
  if (
    paymentMethod === 'efectivo' &&
    settings?.payments?.cashOnlyPickup !== false &&
    deliveryMethod !== 'pickup'
  ) {
    throw new AppError(
      'El pago en efectivo sólo está disponible para retiro en el local.',
      422,
      'CASH_ONLY_PICKUP'
    );
  }

  let coupon = null;
  if (payload.couponCode) {
    coupon = await validateCoupon({
      code: payload.couponCode,
      subtotal,
      items: lines.map((line) => ({
        productId: line.product._id.toString(),
        categoryId: line.categoryId,
        subtotal: line.item.subtotal,
      })),
      user: user || { _id: null, email: customer.email },
    });
  }

  const couponDiscount = coupon?.discount || 0;
  const transferPercent =
    paymentMethod === 'transferencia'
      ? Number(settings?.payments?.transferDiscountPercent) || 0
      : 0;
  const transferBase =
    subtotal -
    couponDiscount +
    (settings?.payments?.transferDiscountAppliesToShipping ? shipping.cost : 0);
  const transferDiscount = roundMoney(Math.max(transferBase, 0) * (transferPercent / 100));
  const discount = roundMoney(couponDiscount + transferDiscount);
  const total = roundMoney(Math.max(subtotal - discount + shipping.cost, 0));

  const orderNumber = await generateOrderNumber();
  let reserved = [];

  try {
    reserved = await reserveStock(lines);
  } catch (error) {
    throw error;
  }

  const order = new Order({
    orderNumber,
    user: user?._id || null,
    customer,
    items: lines.map((line) => line.item),
    status: 'pendiente_pago',
    deliveryMethod,
    shipping: {
      address: deliveryMethod === 'delivery' ? address : undefined,
      distanceKm: shipping.distanceKm,
      cost: shipping.cost,
      freeShippingApplied: shipping.freeShippingApplied,
      zoneLabel: shipping.zoneLabel,
    },
    paymentMethod,
    paymentStatus: 'pendiente',
    payment: {
      provider: paymentMethod === 'mercadopago' ? 'mercadopago' : paymentMethod,
      discountPercent: transferPercent,
      discountAmount: transferDiscount,
    },
    coupon: coupon ? { code: coupon.code, discount: couponDiscount } : undefined,
    totals: {
      subtotal,
      discount,
      shipping: shipping.cost,
      total,
    },
    stockReserved: true,
    expiresAt: resolveExpiration(paymentMethod, settings),
    notes: String(payload.notes || '').trim().slice(0, 1000),
    statusHistory: [
      {
        status: 'pendiente_pago',
        note: isWhatsapp
          ? shippingPending
            ? 'Pedido creado desde el checkout por WhatsApp. Envío a coordinar.'
            : 'Pedido creado desde el checkout por WhatsApp.'
          : 'Pedido creado desde la tienda.',
      },
    ],
  });

  try {
    await order.save();
    if (coupon) await consumeCoupon(coupon.code);
  } catch (error) {
    await releaseStock(reserved);
    throw error;
  }

  let paymentResult = null;
  if (paymentMethod === 'mercadopago') {
    if (mpFlow === 'card') {
      // Checkout transparente: el cliente carga la tarjeta en la tienda, sin cuenta de Mercado Pago.
      paymentResult = { mode: 'brick', publicKey: getMercadoPagoPublicKey() };
    } else {
      // Checkout Pro: redirige al sitio de Mercado Pago (cuenta, saldo o tarjetas guardadas).
      try {
        paymentResult = await createPreference({ order, siteUrl, notificationUrl });
        order.payment.preferenceId = paymentResult.preferenceId;
        await order.save();
      } catch (error) {
        await releaseOrderStock(order);
        order.status = 'cancelado';
        order.cancelledAt = new Date();
        order.statusHistory.push({ status: 'cancelado', note: 'No se pudo iniciar el pago.' });
        await order.save();
        throw error;
      }
    }
  }

  // En Vercel las promesas sueltas pueden cancelarse al responder, por eso
  // esperamos los avisos (con timeouts acotados en el transporte SMTP).
  // Los pedidos de Mercado Pago se avisan al local recién cuando el pago queda aprobado.
  if (paymentMethod !== 'mercadopago') {
    await Promise.allSettled([
      sendOrderConfirmation(order),
      sendNewOrderNotification(order, { settings, siteUrl }),
    ]);
  }

  return {
    order: order.toJSON(),
    payment: paymentResult,
    instructions: buildInstructions(order, settings, shipping),
  };
}

function buildInstructions(order, settings, shipping) {
  if (order.paymentMethod === 'whatsapp') {
    return {
      title: 'Pago por WhatsApp',
      text: 'Coordiná el pago y la entrega por WhatsApp. El pedido queda confirmado cuando lo respondemos.',
      amount: order.totals.total,
      shippingText: shipping?.estimatedDeliveryText || '',
    };
  }

  if (order.paymentMethod === 'transferencia') {
    const bank = settings?.payments?.bank || {};
    return {
      title: 'Transferencia bancaria',
      text:
        settings?.payments?.transferInstructions ||
        'Transferí el monto exacto y enviá el comprobante por WhatsApp.',
      bank,
      amount: order.totals.total,
      discountPercent: order.payment.discountPercent,
    };
  }

  if (order.paymentMethod === 'efectivo') {
    return {
      title: 'Efectivo al retirar',
      text: `Reservamos tu pedido por ${
        settings?.payments?.cashReservationHours || 24
      } horas. Abonás al retirar en el local.`,
      amount: order.totals.total,
    };
  }

  return {
    title: 'Mercado Pago',
    text: order.payment?.preferenceId
      ? 'Completá el pago en Mercado Pago para confirmar tu pedido.'
      : 'Ingresá los datos de tu tarjeta para completar el pago.',
    amount: order.totals.total,
    shippingText: shipping?.estimatedDeliveryText || '',
  };
}

function toPublicOrder(order) {
  const json = typeof order?.toJSON === 'function' ? order.toJSON() : { ...(order || {}) };
  delete json.internalNotes;
  delete json.user;
  delete json.__v;
  if (json.payment) {
    delete json.payment.preferenceId;
    delete json.payment.receiptPublicId;
    delete json.payment.confirmedBy;
  }
  if (json.customer) {
    delete json.customer.phoneNormalized;
    delete json.customer.dniNormalized;
  }
  if (Array.isArray(json.statusHistory)) {
    json.statusHistory = json.statusHistory.map((entry) => {
      const clean = { ...entry };
      delete clean.by;
      return clean;
    });
  }
  return json;
}

function matchesPhoneVerification(customer = {}, rawValue = '') {
  const digits = String(rawValue ?? '').replace(/\D/g, '');
  if (!digits) return false;
  const customerPhone = customer.phoneNormalized || normalizePhone(customer.phone);
  const normalizedInput = normalizePhone(rawValue);
  if (customerPhone && normalizedInput && customerPhone === normalizedInput) return true;
  const rawCustomerPhone = String(customer.phone || '').replace(/\D/g, '');
  return Boolean(rawCustomerPhone && rawCustomerPhone === digits);
}

function matchesOrderVerification(customer = {}, rawValue = '') {
  const value = String(rawValue ?? '').trim();
  if (!value) return false;

  if (value.includes('@')) {
    const email = normalizeEmail(value);
    return Boolean(email && normalizeEmail(customer.email) === email);
  }

  if (matchesPhoneVerification(customer, value)) return true;

  const dni = normalizeDni(value);
  const customerDni = customer.dniNormalized || normalizeDni(customer.dni);
  return Boolean(dni && customerDni && dni === customerDni);
}

async function findOrderForCustomer({
  orderNumber,
  email,
  phone,
  dni,
  verification,
  user,
}) {
  const order = await Order.findOne({ orderNumber });
  if (!order) throw new AppError('El pedido no existe.', 404, 'ORDER_NOT_FOUND');

  const verificationCandidates = [verification, email, phone, dni].filter(Boolean);
  const verified = verificationCandidates.some((value) =>
    matchesOrderVerification(order.customer, value)
  );
  const isOwner =
    (user && order.user && String(order.user) === String(user._id)) ||
    (user && matchesCustomerIdentity(order.customer, user)) ||
    verified;

  if (!isOwner) {
    throw new AppError(
      'No pudimos verificar este pedido. Revisá el número de pedido y el email, teléfono o DNI con el que compraste.',
      403,
      'ORDER_FORBIDDEN'
    );
  }

  return order;
}

function toPublicTrackingOrder(order) {
  const full = toPublicOrder(order);
  const address = full.shipping?.address || null;
  return {
    orderNumber: full.orderNumber,
    status: full.status,
    paymentStatus: full.paymentStatus,
    paymentMethod: full.paymentMethod,
    deliveryMethod: full.deliveryMethod,
    items: full.items || [],
    totals: full.totals || {},
    coupon: full.coupon?.code
      ? { code: full.coupon.code, discount: full.coupon.discount || 0 }
      : undefined,
    shipping: {
      cost: full.shipping?.cost ?? 0,
      freeShippingApplied: Boolean(full.shipping?.freeShippingApplied),
      zoneLabel: full.shipping?.zoneLabel || '',
      address: address
        ? {
            city: address.city || '',
            province: address.province || '',
          }
        : undefined,
    },
    payment: {
      approvedAt: full.payment?.approvedAt || null,
      discountPercent: full.payment?.discountPercent || 0,
    },
    customer: {
      firstName: full.customer?.firstName || '',
    },
    statusHistory: full.statusHistory || [],
    createdAt: full.createdAt,
    expiresAt: full.expiresAt || null,
    cancelledAt: full.cancelledAt || null,
    deliveredAt: full.deliveredAt || null,
  };
}

async function getOrderForTracking({ orderNumber, email, phone, dni, verification, user }) {
  const order = await Order.findOne({ orderNumber });
  if (!order) throw new AppError('El pedido no existe.', 404, 'ORDER_NOT_FOUND');

  const verificationCandidates = [verification, email, phone, dni].filter(Boolean);
  const verifiedByCode = verificationCandidates.some((value) =>
    matchesOrderVerification(order.customer, value)
  );
  const isOwner =
    (user && order.user && String(order.user) === String(user._id)) ||
    (user && matchesCustomerIdentity(order.customer, user)) ||
    verifiedByCode;

  if (isOwner) {
    return { order: toPublicOrder(order), verified: true };
  }
  return { order: toPublicTrackingOrder(order), verified: false };
}

async function getOrderForCustomer({ orderNumber, email, phone, dni, verification, user }) {
  const order = await findOrderForCustomer({
    orderNumber,
    email,
    phone,
    dni,
    verification,
    user,
  });
  return toPublicOrder(order);
}

async function cancelOrderForCustomer({
  orderNumber,
  email,
  phone,
  dni,
  verification,
  user,
}) {
  const order = await findOrderForCustomer({
    orderNumber,
    email,
    phone,
    dni,
    verification,
    user,
  });

  if (order.status !== 'pendiente_pago' || order.paymentStatus === 'aprobado') {
    throw new AppError(
      'Solo podés cancelar pedidos pendientes de pago.',
      422,
      'ORDER_NOT_CANCELLABLE'
    );
  }

  await releaseOrderStock(order);
  order.status = 'cancelado';
  order.cancelledAt = new Date();
  order.statusHistory.push({
    status: 'cancelado',
    note: 'Pedido cancelado por el cliente.',
    by: user?._id || null,
  });
  await order.save();

  await sendStatusChange(order);
  return toPublicOrder(order);
}

async function uploadOrderReceipt({
  orderNumber,
  email,
  phone,
  dni,
  verification,
  user,
  file,
}) {
  const order = await findOrderForCustomer({
    orderNumber,
    email,
    phone,
    dni,
    verification,
    user,
  });

  if (['cancelado', 'reembolsado'].includes(order.status)) {
    throw new AppError(
      'Este pedido ya no está abierto para recibir comprobantes.',
      422,
      'ORDER_NOT_OPEN'
    );
  }
  if (order.paymentMethod !== 'transferencia') {
    throw new AppError(
      'Este pedido no se paga por transferencia.',
      422,
      'RECEIPT_NOT_REQUIRED'
    );
  }
  if (order.paymentStatus === 'aprobado') {
    throw new AppError(
      'El pago de este pedido ya fue confirmado.',
      422,
      'ORDER_ALREADY_PAID'
    );
  }
  if (!file) {
    throw new AppError('Seleccioná el comprobante para subir.', 422, 'FILE_REQUIRED');
  }

  const previousPublicId = order.payment.receiptPublicId;
  const result = await cloudinary.uploadBuffer(file.buffer, { folder: 'receipts' });

  order.payment.receiptUrl = result.secure_url;
  order.payment.receiptPublicId = result.public_id;
  order.statusHistory.push({
    status: order.status,
    note: 'Comprobante de transferencia recibido.',
    by: user?._id || null,
  });
  await order.save();

  if (previousPublicId) {
    cloudinary.destroy(previousPublicId).catch(() => {});
  }

  return toPublicOrder(order);
}

async function listCustomerOrders(user, query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 10, maxLimit: 30 });
  const filterOr = [{ user: user._id }];
  const email = normalizeEmail(user.email);
  const phone = normalizePhone(user.phone) || user.phoneNormalized || '';
  const dni = normalizeDni(user.dni) || user.dniNormalized || '';
  if (email) filterOr.push({ 'customer.email': email });
  if (phone) filterOr.push({ 'customer.phoneNormalized': phone });
  if (dni) filterOr.push({ 'customer.dniNormalized': dni });
  const filter = { $or: filterOr };
  const [items, total] = await Promise.all([
    Order.find(filter).sort('-createdAt').skip(skip).limit(limit).lean(),
    Order.countDocuments(filter),
  ]);
  return { items, pagination: buildPagination(total, page, limit) };
}

async function listAdminOrders(query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 20, maxLimit: 100 });
  const filter = {};
  if (query.status && ORDER_STATUS.includes(query.status)) filter.status = query.status;
  if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
  if (query.paymentMethod) filter.paymentMethod = query.paymentMethod;
  if (query.deliveryMethod) filter.deliveryMethod = query.deliveryMethod;

  const search = String(query.search || '').trim();
  if (search) {
    const escaped = escapeRegex(search);
    const searchConditions = [
      { orderNumber: { $regex: escaped, $options: 'i' } },
      { 'customer.email': { $regex: escaped, $options: 'i' } },
      { 'customer.firstName': { $regex: escaped, $options: 'i' } },
      { 'customer.lastName': { $regex: escaped, $options: 'i' } },
      { 'customer.phone': { $regex: escaped, $options: 'i' } },
      { 'customer.dni': { $regex: escaped, $options: 'i' } },
    ];

    const digits = search.replace(/\D/g, '');
    if (digits.length >= 4) {
      const digitsRegex = escapeRegex(digits);
      const normalizedPhone = normalizePhone(search);
      const normalizedDni = normalizeDni(search);
      searchConditions.push(
        { 'customer.phoneNormalized': { $regex: digitsRegex } },
        { 'customer.dniNormalized': { $regex: digitsRegex } }
      );
      if (normalizedPhone) {
        searchConditions.push(
          { 'customer.phoneNormalized': normalizedPhone },
          { 'customer.phoneNormalized': { $regex: escapeRegex(normalizedPhone) } }
        );
      }
      if (normalizedDni) {
        searchConditions.push(
          { 'customer.dniNormalized': normalizedDni },
          { 'customer.dniNormalized': { $regex: escapeRegex(normalizedDni) } }
        );
      }
    }

    filter.$or = searchConditions;
  }

  const [items, total] = await Promise.all([
    Order.find(filter).sort('-createdAt').skip(skip).limit(limit).lean(),
    Order.countDocuments(filter),
  ]);

  return { items, pagination: buildPagination(total, page, limit) };
}

async function getAdminOrder(id) {
  const order = await Order.findById(id).populate('user', 'name email role');
  if (!order) throw new AppError('El pedido no existe.', 404, 'ORDER_NOT_FOUND');
  return order;
}

async function updateOrderStatus(id, { status, note, paymentStatus, internalNotes }, user) {
  const order = await Order.findById(id);
  if (!order) throw new AppError('El pedido no existe.', 404, 'ORDER_NOT_FOUND');

  const previousStatus = order.status;
  const previousPaymentStatus = order.paymentStatus;
  if (status && !ORDER_STATUS.includes(status)) {
    throw new AppError('El estado indicado no es válido.', 422, 'INVALID_STATUS');
  }
  if (paymentStatus && !PAYMENT_STATUS.includes(paymentStatus)) {
    throw new AppError('El estado de pago indicado no es válido.', 422, 'INVALID_PAYMENT_STATUS');
  }

  if (status) {
    order.status = status;
    order.statusHistory.push({
      status,
      note: String(note || '').trim().slice(0, 500),
      by: user?._id || null,
    });
    if (status === 'entregado') order.deliveredAt = new Date();
    if (status === 'cancelado') order.cancelledAt = new Date();
    if (['cancelado', 'reembolsado'].includes(status)) await releaseOrderStock(order);
    if (status === 'pagado' && order.paymentStatus !== 'aprobado') {
      order.paymentStatus = 'aprobado';
      order.payment.approvedAt = new Date();
      order.payment.confirmedBy = user?._id || null;
    }
  }

  if (paymentStatus) {
    order.paymentStatus = paymentStatus;
    if (paymentStatus === 'aprobado') {
      order.payment.approvedAt = new Date();
      order.payment.confirmedBy = user?._id || null;
      if (order.status === 'pendiente_pago') order.status = 'pagado';
    }
    if (paymentStatus === 'reembolsado' && order.status !== 'reembolsado') {
      order.status = 'reembolsado';
      await releaseOrderStock(order);
    }
  }

  if (internalNotes !== undefined) order.internalNotes = String(internalNotes || '').slice(0, 2000);

  await order.save();

  const shouldSendStatus = Boolean(status && status !== previousStatus);
  const shouldSendPayment =
    paymentStatus === 'aprobado' && previousPaymentStatus !== 'aprobado';
  const emailJobs = [];
  if (shouldSendStatus && shouldSendPayment && order.status === 'pagado') {
    // Si el panel marca pago aprobado y estado pagado a la vez, un solo aviso al cliente alcanza.
    emailJobs.push(sendPaymentReceived(order));
  } else {
    if (shouldSendStatus) emailJobs.push(sendStatusChange(order));
    if (shouldSendPayment) emailJobs.push(sendPaymentReceived(order));
  }
  if (shouldSendPayment && order.paymentMethod === 'mercadopago') {
    // El aviso de nuevo pedido al local se envía cuando el pago queda aprobado.
    emailJobs.push(sendNewOrderNotification(order));
  }
  if (emailJobs.length) await Promise.allSettled(emailJobs);

  return order.toJSON();
}

const MP_REJECTED_STATUSES = new Set(['rejected', 'cancelled']);
const MP_PENDING_STATUSES = new Set([
  'pending',
  'in_process',
  'authorized',
  'in_mediation',
]);

async function confirmPaymentByOrderNumber(orderNumber, paymentData = {}) {
  const order = await Order.findOne({ orderNumber });
  if (!order) throw new AppError('El pedido no existe.', 404, 'ORDER_NOT_FOUND');

  const paymentId = String(paymentData.id || paymentData.paymentId || '').trim();
  const mpStatus = String(paymentData.status || '').toLowerCase();

  if (mpStatus === 'approved') {
    const shouldMoveToPaid = order.status === 'pendiente_pago';
    const update = {
      $set: {
        paymentStatus: 'aprobado',
        'payment.paymentId': paymentId,
        'payment.provider': 'mercadopago',
        'payment.approvedAt': new Date(),
        ...(shouldMoveToPaid ? { status: 'pagado' } : {}),
      },
      ...(shouldMoveToPaid
        ? {
            $push: {
              statusHistory: {
                status: 'pagado',
                note: 'Pago aprobado por Mercado Pago.',
                at: new Date(),
              },
            },
          }
        : {}),
    };

    // Transición atómica: si el webhook y la respuesta del checkout llegan juntos,
    // solo uno de los dos confirma el pago y envía los correos.
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, paymentStatus: { $ne: 'aprobado' } },
      update,
      { returnDocument: 'after' }
    );
    if (!updated) {
      const current = await Order.findById(order._id);
      return current ? current.toJSON() : order.toJSON();
    }

    const settings = await SiteSettings.findOne({ key: 'site' }).lean();
    await Promise.allSettled([
      sendPaymentReceived(updated),
      sendNewOrderNotification(updated, { settings }),
    ]);
    return updated.toJSON();
  }

  // Un pago ya aprobado no se degrada por notificaciones viejas o pendientes.
  if (order.paymentStatus === 'aprobado') return order.toJSON();

  if (MP_REJECTED_STATUSES.has(mpStatus)) {
    const rejectionId = paymentId || `rejected-${Date.now()}`;
    const rejectionNote = `Pago rechazado en Mercado Pago (${paymentData.status_detail || paymentData.status || 'rechazado'}).`;
    // Transición atómica: evita avisar dos veces si el webhook y la respuesta del checkout coinciden.
    const rejectedOrder = await Order.findOneAndUpdate(
      {
        _id: order._id,
        paymentStatus: { $ne: 'aprobado' },
        $or: [
          { paymentStatus: { $ne: 'rechazado' } },
          { 'payment.paymentId': { $ne: rejectionId } },
        ],
      },
      {
        $set: {
          paymentStatus: 'rechazado',
          ...(paymentId ? { 'payment.paymentId': paymentId } : {}),
        },
        $push: {
          statusHistory: {
            status: order.status,
            note: rejectionNote,
            at: new Date(),
          },
        },
      },
      { returnDocument: 'after' }
    );
    if (!rejectedOrder) {
      const current = await Order.findById(order._id);
      return current ? current.toJSON() : order.toJSON();
    }

    const settings = await SiteSettings.findOne({ key: 'site' }).lean();
    await Promise.allSettled([
      sendPaymentFailed(rejectedOrder, { paymentData }),
      sendAdminPaymentFailedNotification(rejectedOrder, { settings, paymentData }),
    ]);
    return rejectedOrder.toJSON();
  }

  if (MP_PENDING_STATUSES.has(mpStatus) || !mpStatus) {
    if (paymentId) order.payment.paymentId = paymentId;
    if (order.paymentStatus !== 'pendiente') order.paymentStatus = 'pendiente';
    await order.save();
    return order.toJSON();
  }

  if (mpStatus === 'refunded' || mpStatus === 'charged_back') {
    order.paymentStatus = 'reembolsado';
    if (paymentId) order.payment.paymentId = paymentId;
    if (order.status === 'pendiente_pago') await releaseOrderStock(order);
    if (order.status !== 'reembolsado') {
      order.status = 'reembolsado';
      order.statusHistory.push({
        status: 'reembolsado',
        note: 'Pago reembolsado en Mercado Pago.',
      });
    }
    await order.save();
    return order.toJSON();
  }

  // Otros estados no se marcan como venta ni disparan correos.
  if (paymentId) order.payment.paymentId = paymentId;
  await order.save();
  return order.toJSON();
}

async function payOrderWithCard({
  orderNumber,
  email = '',
  verification = '',
  user = null,
  paymentData = {},
  notificationUrl = '',
}) {
  if (!hasMercadoPagoBricks()) {
    throw new AppError(
      'El pago con tarjeta en la tienda no está disponible en este momento.',
      503,
      'PAYMENT_NOT_CONFIGURED'
    );
  }

  const order = await findOrderForCustomer({ orderNumber, email, verification, user });
  if (order.paymentMethod !== 'mercadopago') {
    throw new AppError(
      'Este pedido no se paga con Mercado Pago.',
      422,
      'ORDER_NOT_MERCADOPAGO'
    );
  }
  if (order.paymentStatus === 'aprobado') {
    return {
      status: 'approved',
      alreadyPaid: true,
      order: toPublicOrder(order),
    };
  }
  if (order.status !== 'pendiente_pago') {
    throw new AppError(
      'El pedido ya no está pendiente de pago.',
      409,
      'ORDER_NOT_PAYABLE'
    );
  }
  if (order.expiresAt && new Date(order.expiresAt).getTime() < Date.now()) {
    throw new AppError(
      'El pedido venció. Volvé a iniciar la compra para reservar el stock nuevamente.',
      409,
      'ORDER_EXPIRED'
    );
  }

  const payment = await createCardPayment({ order, paymentData, notificationUrl });
  const updated = await confirmPaymentByOrderNumber(orderNumber, payment);
  const status = String(payment?.status || '').toLowerCase();
  return {
    status:
      status === 'approved' ? 'approved' : MP_REJECTED_STATUSES.has(status) ? 'rejected' : 'pending',
    statusDetail: payment?.status_detail || '',
    paymentId: payment?.id ? String(payment.id) : '',
    order: toPublicOrder(updated),
  };
}

async function deleteCancelledOrder(id) {
  const order = await Order.findById(id);
  if (!order) throw new AppError('El pedido no existe.', 404, 'ORDER_NOT_FOUND');
  if (order.status !== 'cancelado') {
    throw new AppError(
      'Solo se pueden eliminar pedidos cancelados. Primero cancelá el pedido.',
      409,
      'ORDER_NOT_CANCELLED'
    );
  }

  if (order.stockReserved) await releaseOrderStock(order);
  const result = { id: order._id.toString(), orderNumber: order.orderNumber };
  await order.deleteOne();
  return result;
}

async function expirePendingOrders() {
  const now = new Date();
  const orders = await Order.find({
    status: 'pendiente_pago',
    expiresAt: { $lte: now },
    stockReserved: true,
  });

  for (const order of orders) {
    await releaseOrderStock(order);
    order.status = 'cancelado';
    order.cancelledAt = now;
    order.statusHistory.push({
      status: 'cancelado',
      note: 'El pedido expiró sin pago confirmado.',
    });
    await order.save();
  }

  return orders.length;
}

function paymentLabel(method) {
  return PAYMENT_LABELS[method] || method;
}

module.exports = {
  createOrder,
  getOrderForTracking,
  getOrderForCustomer,
  cancelOrderForCustomer,
  uploadOrderReceipt,
  listCustomerOrders,
  listAdminOrders,
  getAdminOrder,
  updateOrderStatus,
  confirmPaymentByOrderNumber,
  payOrderWithCard,
  deleteCancelledOrder,
  expirePendingOrders,
  releaseOrderStock,
  paymentLabel,
  PAYMENT_LABELS,
};
