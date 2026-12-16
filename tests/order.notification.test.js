const {
  buildNewOrderNotification,
  resolveOrderNotificationRecipient,
} = require('../src/services/email.service');

function sampleOrder(overrides = {}) {
  return {
    orderNumber: 'PP-20261215-1234',
    customer: {
      firstName: 'Ana',
      lastName: 'Pérez',
      email: '',
      phone: '1123456789',
    },
    items: [
      {
        name: 'Royal Canin Adulto 15 kg',
        type: 'unit',
        quantity: 1,
        subtotal: 45000,
      },
      {
        name: 'Piedras sanitarias',
        type: 'bulk',
        kg: 2.5,
        subtotal: 5000,
      },
    ],
    deliveryMethod: 'delivery',
    shipping: {
      cost: 0,
      freeShippingApplied: false,
      zoneLabel: 'A coordinar por WhatsApp',
      address: {
        street: 'Av. Siempre Viva',
        number: '742',
        city: 'CABA',
        province: 'Buenos Aires',
        postalCode: '1405',
      },
    },
    paymentMethod: 'whatsapp',
    totals: { subtotal: 50000, discount: 0, shipping: 0, total: 50000 },
    notes: 'Tocar timbre 2B',
    ...overrides,
  };
}

describe('aviso de nuevo pedido al local', () => {
  test('usa el email configurado para avisos de pedidos', () => {
    const recipient = resolveOrderNotificationRecipient({
      business: {
        email: 'hola@porotopetshop.com',
        orderNotificationEmail: 'porotopetshop@gmail.com',
      },
    });
    expect(recipient).toBe('porotopetshop@gmail.com');
  });

  test('arma las variables del mail con los datos del pedido', () => {
    const settings = {
      business: {
        name: 'Poroto Petshop',
        email: 'hola@porotopetshop.com',
        orderNotificationEmail: 'porotopetshop@gmail.com',
      },
    };
    const { to, variables } = buildNewOrderNotification(
      sampleOrder(),
      settings,
      'https://porotopetshop.com.ar'
    );

    expect(to).toBe('porotopetshop@gmail.com');
    expect(variables.orderNumber).toBe('PP-20261215-1234');
    expect(variables.customerName).toBe('Ana Pérez');
    expect(variables.customerEmail).toBe('No informado');
    expect(variables.customerPhone).toBe('1123456789');
    expect(variables.deliveryAddress).toContain('Av. Siempre Viva 742');
    expect(variables.shippingText).toBe('A coordinar por WhatsApp');
    expect(variables.paymentMethodText).toBe('A coordinar por WhatsApp');
    expect(variables.itemsText).toContain('1 x Royal Canin Adulto 15 kg');
    expect(variables.itemsText).toContain('2,5 kg de Piedras sanitarias');
    expect(variables.notesLine).toBe('Notas del cliente: Tocar timbre 2B');
    expect(variables.adminUrl).toBe('https://porotopetshop.com.ar/admin/pedidos');
  });

  test('indica retiro en el local y envío sin costo', () => {
    const settings = {
      business: { orderNotificationEmail: 'avisos@example.com' },
    };
    const pickup = buildNewOrderNotification(
      sampleOrder({
        deliveryMethod: 'pickup',
        shipping: { cost: 0, freeShippingApplied: true },
      }),
      settings,
      'https://porotopetshop.com.ar'
    ).variables;
    expect(pickup.deliveryAddress).toBe('Retiro en el local');
    expect(pickup.shippingText).toBe('Retiro en el local (sin costo)');
  });
});
