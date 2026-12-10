const { buildMessage } = require('../src/services/subscriptionWhatsApp.service');

function baseSubscription(overrides = {}) {
  return {
    _id: 'sub-test',
    planName: 'Piedras + Comida Básico',
    planSnapshot: { priceMode: 'fixed' },
    frequencyWeeks: 4,
    preferredDeliveryDay: 'Lunes',
    contact: {
      firstName: 'Ana',
      lastName: 'Pérez',
      phone: '1123456789',
      email: 'ana@example.com',
    },
    address: {
      street: 'Calle Test',
      number: '123',
      city: 'Caballito',
      province: 'CABA',
      postalCode: '1424',
    },
    totals: { subtotal: 30000, discount: 0, shipping: 0, total: 30000 },
    notes: '',
    ...overrides,
  };
}

describe('mensaje de WhatsApp para suscripciones', () => {
  test('en planes fijos no muestra precios por producto', () => {
    const message = buildMessage({
      subscription: baseSubscription(),
      items: [
        { name: 'Piedras sanitarias', modality: 'unit', quantity: 2, subtotal: 12000 },
      ],
    });
    expect(message).toContain('Piedras sanitarias — 2 u.');
    expect(message).not.toContain('Piedras sanitarias — 2 u. — $');
    expect(message).toContain('Total del ciclo');
  });

  test('en personalizadas muestra el subtotal de cada producto', () => {
    const message = buildMessage({
      subscription: baseSubscription({ planSnapshot: null }),
      items: [
        { name: 'Piedras sanitarias', modality: 'unit', quantity: 2, subtotal: 12000 },
      ],
    });
    expect(message).toContain('Piedras sanitarias — 2 u. — $');
  });
});
