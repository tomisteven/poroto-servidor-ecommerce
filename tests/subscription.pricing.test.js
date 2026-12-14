const {
  buildSubscriptionItem,
  calculateSubscriptionTotals,
  calculatePriceChange,
  assertSubscriptionChangeAllowed,
  quoteSubscriptionShipping,
} = require('../src/services/subscriptionPricing.service');

function unitProduct(overrides = {}) {
  return {
    _id: '64b000000000000000000001',
    status: 'activo',
    type: 'unit',
    name: 'Alimento Premium',
    sku: 'TEST-UNIT',
    price: 10000,
    offerPrice: null,
    stock: 5,
    weightKg: 1,
    variantGroup: '',
    ...overrides,
  };
}

function bulkProduct(overrides = {}) {
  return {
    _id: '64b000000000000000000002',
    status: 'activo',
    type: 'bulk',
    name: 'Alimento a granel',
    sku: 'TEST-BULK',
    pricePerKg: 4000,
    stockKg: 20,
    bulkMinKg: 1,
    bulkStepKg: 0.5,
    bulkMinAmount: 4000,
    weightKg: 1,
    ...overrides,
  };
}

describe('cálculo de suscripciones', () => {
  test('calcula un ítem por unidad', () => {
    const item = buildSubscriptionItem(unitProduct(), { quantity: 2 });
    expect(item.modality).toBe('unit');
    expect(item.unitPrice).toBe(10000);
    expect(item.subtotal).toBe(20000);
    expect(item.weightKg).toBe(2);
  });

  test('usa el precio de oferta vigente', () => {
    const item = buildSubscriptionItem(
      unitProduct({ offerPrice: 8500, offerStartsAt: null, offerEndsAt: null }),
      { quantity: 1 }
    );
    expect(item.unitPrice).toBe(8500);
    expect(item.subtotal).toBe(8500);
  });

  test('valida stock por unidad', () => {
    expect(() => buildSubscriptionItem(unitProduct({ stock: 1 }), { quantity: 2 })).toThrow(
      'No hay stock suficiente'
    );
  });

  test('calcula kilos con mínimo y paso', () => {
    const item = buildSubscriptionItem(bulkProduct(), { modality: 'kilo', quantity: 2.2 });
    expect(item.modality).toBe('kilo');
    expect(item.quantity).toBe(2);
    expect(item.subtotal).toBe(8000);
  });

  test('calcula por monto y respeta el mínimo', () => {
    const item = buildSubscriptionItem(bulkProduct(), { modality: 'amount', amount: 10000 });
    expect(item.quantity).toBe(2.5);
    expect(item.amount).toBe(10000);
    expect(item.subtotal).toBe(10000);
    expect(() =>
      buildSubscriptionItem(bulkProduct(), { modality: 'amount', amount: 1000 })
    ).toThrow('monto mínimo');
  });

  test('no aplica el descuento de transferencia en suscripciones', () => {
    const items = [{ subtotal: 10000 }];
    const totals = calculateSubscriptionTotals({
      items,
      plan: { discountPercent: 5 },
      settings: { subscriberDiscountPercent: 5 },
      siteSettings: { payments: { transferDiscountPercent: 10 } },
      paymentMethod: 'transferencia',
      shippingCost: 1000,
    });
    expect(totals.discountPercent).toBe(5);
    expect(totals.discount).toBe(500);
    expect(totals.total).toBe(10500);
  });

  test('no aplica el descuento de transferencia con pago automático', () => {
    const totals = calculateSubscriptionTotals({
      items: [{ subtotal: 10000 }],
      plan: { discountPercent: 5 },
      settings: { subscriberDiscountPercent: 5 },
      siteSettings: { payments: { transferDiscountPercent: 10 } },
      paymentMethod: 'mp_preapproval',
    });
    expect(totals.discountPercent).toBe(5);
    expect(totals.discount).toBe(500);
  });

  test('calcula costo y ganancia cuando el producto tiene costo', () => {
    const item = buildSubscriptionItem(
      unitProduct({ price: 10000, cost: 6000 }),
      { quantity: 2 }
    );
    const totals = calculateSubscriptionTotals({
      items: [item],
      shippingCost: 1500,
      shippingActualCost: 1500,
      plan: { applySubscriberDiscount: false },
      settings: { subscriberDiscountPercent: 0 },
    });
    expect(item.costSubtotal).toBe(12000);
    expect(totals.productCost).toBe(12000);
    expect(totals.total).toBe(21500);
    expect(totals.profit).toBe(8000);
    expect(totals.margin).toBeCloseTo(37.2, 1);
    expect(totals.costComplete).toBe(true);
  });

  test('usa costo estimado si faltan costos de productos', () => {
    const totals = calculateSubscriptionTotals({
      items: [{ subtotal: 20000 }],
      subtotal: 20000,
      shippingCost: 0,
      shippingActualCost: 1500,
      costEstimate: 11000,
      plan: { applySubscriberDiscount: false },
      settings: { subscriberDiscountPercent: 0 },
    });
    expect(totals.productCost).toBe(11000);
    expect(totals.profit).toBe(7500);
    expect(totals.costSource).toBe('estimate');
  });

  test('cobra envío fijo y libera desde el umbral', () => {
    const base = quoteSubscriptionShipping({
      plan: {},
      discountedSubtotal: 20000,
      settings: { shippingFee: 1500, shippingCost: 1200, freeShippingMin: 30000 },
    });
    expect(base.cost).toBe(1500);
    expect(base.actualCost).toBe(1200);

    const freeByThreshold = quoteSubscriptionShipping({
      plan: {},
      discountedSubtotal: 30000,
      settings: { shippingFee: 1500, shippingCost: 1200, freeShippingMin: 30000 },
    });
    expect(freeByThreshold.cost).toBe(0);
    expect(freeByThreshold.freeByThreshold).toBe(true);

    const underThresholdWithFlag = quoteSubscriptionShipping({
      plan: { freeShipping: true },
      discountedSubtotal: 22500,
      settings: { shippingFee: 1500, shippingCost: 1200, freeShippingMin: 30000 },
    });
    expect(underThresholdWithFlag.cost).toBe(1500);
    expect(underThresholdWithFlag.freeShippingApplied).toBe(false);
  });
  test('detecta cambios de precio sobre el umbral', () => {
    expect(calculatePriceChange(10000, 10400, 5).changed).toBe(false);
    expect(calculatePriceChange(10000, 10600, 5).changed).toBe(true);
    expect(calculatePriceChange(10000, 10600, 5).difference).toBe(600);
  });

  test('bloquea cambios después del cierre de 48 horas', () => {
    const subscription = { status: 'active', nextDeliveryDate: '2026-12-31T12:00:00.000Z' };
    const settings = { cutoffHours: 48 };
    expect(() =>
      assertSubscriptionChangeAllowed(subscription, settings, {
        now: new Date('2026-12-30T12:00:00.000Z'),
        force: false,
      })
    ).toThrow('48 horas');
    expect(
      assertSubscriptionChangeAllowed(subscription, settings, {
        now: new Date('2026-12-28T12:00:00.000Z'),
        force: false,
      })
    ).toBe(true);
    expect(
      assertSubscriptionChangeAllowed(subscription, settings, {
        now: new Date('2026-12-30T15:00:00.000Z'),
        force: true,
      })
    ).toBe(true);
  });
});
