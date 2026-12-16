const { orderSchema } = require('../src/validators/order.validator');

function baseOrder(overrides = {}) {
  return {
    customer: {
      firstName: 'Ana',
      lastName: 'Pérez',
      email: '',
      phone: '1123456789',
    },
    items: [{ productId: '64b7f0c2a1b2c3d4e5f60718', quantity: 1 }],
    deliveryMethod: 'pickup',
    shipping: {},
    paymentMethod: 'whatsapp',
    couponCode: '',
    notes: '',
    ...overrides,
  };
}

describe('validador de pedidos', () => {
  test('acepta pedido por WhatsApp sin email', () => {
    const result = orderSchema.safeParse(baseOrder());
    expect(result.success).toBe(true);
    expect(result.data.paymentMethod).toBe('whatsapp');
    expect(result.data.customer.email).toBe('');
  });

  test('acepta pedido por WhatsApp con email válido', () => {
    const result = orderSchema.safeParse(
      baseOrder({
        customer: {
          firstName: 'Ana',
          lastName: 'Pérez',
          email: '  ANA@EXAMPLE.COM ',
          phone: '1123456789',
        },
      })
    );
    expect(result.success).toBe(true);
    expect(result.data.customer.email).toBe('ana@example.com');
  });

  test('rechaza email inválido aunque sea pedido por WhatsApp', () => {
    const result = orderSchema.safeParse(
      baseOrder({
        customer: {
          firstName: 'Ana',
          lastName: 'Pérez',
          email: 'no-es-email',
          phone: '1123456789',
        },
      })
    );
    expect(result.success).toBe(false);
  });

  test('acepta el método de pago whatsapp', () => {
    const result = orderSchema.safeParse(baseOrder({ paymentMethod: 'whatsapp' }));
    expect(result.success).toBe(true);
  });

  test('rechaza un método de pago desconocido', () => {
    const result = orderSchema.safeParse(baseOrder({ paymentMethod: 'otro' }));
    expect(result.success).toBe(false);
  });
});
