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
    expect(message).toContain('Total mensual');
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

  test('en planes mensuales semanales aclara frecuencia y cantidades por semana', () => {
    const message = buildMessage({
      subscription: baseSubscription({ frequencyWeeks: 1, planName: 'Piedras Premium' }),
      items: [
        { name: 'Piedras sanitarias', modality: 'kilo', quantity: 3, subtotal: 4500 },
        { name: 'Maderitas sanitarias', modality: 'unit', quantity: 1, subtotal: 2500 },
        { name: 'Juguete', modality: 'unit', quantity: 1, subtotal: 9500 },
      ],
    });
    expect(message).toContain('Frecuencia: 1 BOX por semana (4 entregas al mes)');
    expect(message).toContain('Incluye en cada BOX semanal (cantidades por semana):');
    expect(message).toContain('Piedras sanitarias — 3 kg');
    expect(message).toContain('Las cantidades indicadas son por semana; el total es mensual.');
  });
});
