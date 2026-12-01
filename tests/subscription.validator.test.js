const {
  subscriptionPlanSchema,
  subscriptionSettingsSchema,
  subscriptionActionSchema,
  customSubscriptionSchema,
} = require('../src/validators/subscription.validator');

describe('validador de planes de suscripción', () => {
  test('acepta un plan válido y ordena frecuencias', () => {
    const result = subscriptionPlanSchema.safeParse({
      name: 'Completo Gato',
      type: 'completo_gato',
      frequencies: [8, 2, 4, 2],
      templateItems: [
        {
          label: 'Alimento para gatos',
          modality: 'any',
          species: 'gato',
        },
      ],
    });

    expect(result.success).toBe(true);
    expect(result.data.frequencies).toEqual([2, 4, 8]);
    expect(result.data.templateItems[0].required).toBe(true);
  });

  test('rechaza un plan sin nombre o sin frecuencias', () => {
    expect(subscriptionPlanSchema.safeParse({ frequencies: [2] }).success).toBe(false);
    expect(subscriptionPlanSchema.safeParse({ name: 'Plan', frequencies: [] }).success).toBe(false);
  });

  test('rechaza un ítem sin nombre', () => {
    const result = subscriptionPlanSchema.safeParse({
      name: 'Plan',
      frequencies: [2],
      templateItems: [{ label: 'A' }],
    });
    expect(result.success).toBe(false);
  });

  test('acepta precio e ítems incluidos textuales', () => {
    const result = subscriptionPlanSchema.safeParse({
      name: 'Plan con precio',
      frequencies: [2],
      price: 45900,
      includedItems: ['Alimento para gatos', 'Piedras sanitarias'],
    });

    expect(result.success).toBe(true);
    expect(result.data.price).toBe(45900);
    expect(result.data.includedItems).toEqual([
      'Alimento para gatos',
      'Piedras sanitarias',
    ]);
  });

  test('usa precio 0 e ítems vacíos por defecto', () => {
    const result = subscriptionPlanSchema.safeParse({
      name: 'Plan sin precio',
      frequencies: [4],
    });

    expect(result.success).toBe(true);
    expect(result.data.price).toBe(0);
    expect(result.data.includedItems).toEqual([]);
  });

  test('rechaza precios negativos', () => {
    const result = subscriptionPlanSchema.safeParse({
      name: 'Plan inválido',
      frequencies: [2],
      price: -100,
    });

    expect(result.success).toBe(false);
  });
});

describe('validador de configuración de suscripciones', () => {
  test('aplica valores por defecto', () => {
    const result = subscriptionSettingsSchema.safeParse({});
    expect(result.success).toBe(true);
    expect(result.data.subscriberDiscountPercent).toBe(5);
    expect(result.data.cutoffHours).toBe(48);
  });

  test('rechaza horarios de cierre fuera de rango', () => {
    const result = subscriptionSettingsSchema.safeParse({ cutoffHours: 500 });
    expect(result.success).toBe(false);
  });
});

describe('validador de acciones de suscripción', () => {
  test('exige una frecuencia al cambiarla', () => {
    const result = subscriptionActionSchema.safeParse({ action: 'updateFrequency' });
    expect(result.success).toBe(false);
  });

  test('exige una fecha al reprogramar', () => {
    const result = subscriptionActionSchema.safeParse({ action: 'reschedule' });
    expect(result.success).toBe(false);
  });

  test('acepta pausar y cancelar', () => {
    expect(subscriptionActionSchema.safeParse({ action: 'pause' }).success).toBe(true);
    expect(
      subscriptionActionSchema.safeParse({ action: 'cancel', reason: 'Mudanza' }).success
    ).toBe(true);
    expect(subscriptionActionSchema.safeParse({ action: 'activate' }).success).toBe(true);
  });
});

describe('validador de suscripción a gusto del cliente', () => {
  const base = {
    contact: {
      firstName: 'Ana',
      lastName: 'Pérez',
      email: 'ana@example.com',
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
    items: [
      {
        productId: '64b000000000000000000001',
        modality: 'unit',
        quantity: 2,
      },
    ],
    termsAccepted: true,
    consentAccepted: true,
  };

  test('acepta una suscripción personalizada completa', () => {
    const result = customSubscriptionSchema.safeParse(base);
    expect(result.success).toBe(true);
    expect(result.data.frequencyWeeks).toBe(4);
    expect(result.data.billingCycle).toBe('monthly');
  });

  test('acepta pago semanal y rechaza una cadencia inválida', () => {
    expect(
      customSubscriptionSchema.safeParse({ ...base, billingCycle: 'weekly' }).success
    ).toBe(true);
    expect(
      customSubscriptionSchema.safeParse({ ...base, billingCycle: 'daily' }).success
    ).toBe(false);
  });

  test('exige teléfono, dirección, productos y aceptaciones', () => {
    expect(
      customSubscriptionSchema.safeParse({
        ...base,
        contact: { ...base.contact, phone: '' },
      }).success
    ).toBe(false);
    expect(
      customSubscriptionSchema.safeParse({
        ...base,
        address: { ...base.address, street: '' },
      }).success
    ).toBe(false);
    expect(customSubscriptionSchema.safeParse({ ...base, items: [] }).success).toBe(false);
    expect(customSubscriptionSchema.safeParse({ ...base, termsAccepted: false }).success).toBe(
      false
    );
    expect(customSubscriptionSchema.safeParse({ ...base, consentAccepted: false }).success).toBe(
      false
    );
  });

  test('valida cantidad o monto según la modalidad', () => {
    expect(
      customSubscriptionSchema.safeParse({
        ...base,
        items: [
          {
            productId: '64b000000000000000000001',
            modality: 'kilo',
            quantity: 0,
          },
        ],
      }).success
    ).toBe(false);
    expect(
      customSubscriptionSchema.safeParse({
        ...base,
        items: [
          {
            productId: '64b000000000000000000001',
            modality: 'amount',
            amount: 5000,
          },
        ],
      }).success
    ).toBe(true);
  });
});

describe('configuración pública de suscripciones', () => {
  const { publicSubscriptionSettings } = require('../src/services/subscriptionSettings.service');

  test('expone solo datos públicos y calcula cupos restantes', () => {
    const publicSettings = publicSubscriptionSettings({
      subscriberDiscountPercent: 5,
      foundersCupo: 20,
      foundersClaimed: 7,
      notificationWebhookUrl: 'https://privado.example.com/hook',
      termsHtml: '<p>Términos</p>',
    });

    expect(publicSettings.foundersRemaining).toBe(13);
    expect(publicSettings.termsHtml).toBe('<p>Términos</p>');
    expect(publicSettings.notificationWebhookUrl).toBeUndefined();
  });
});
