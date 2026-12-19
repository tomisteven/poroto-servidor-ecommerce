const {
  buildStatusChangeEmail,
  buildOrderConfirmationEmail,
  buildPaymentReceivedEmail,
  buildPaymentFailedEmail,
  getOrderStatusMeta,
  wrapHtml,
} = require('../src/services/email.service');

function sampleSettings(overrides = {}) {
  return {
    ...overrides,
    business: {
      name: 'Poroto Petshop',
      email: 'porotopetshop@gmail.com',
      phone: '+54 11 6258-9131',
      whatsapp: '5491162589131',
      address: 'Av. Juan B. Justo 4394',
      city: 'Caballito',
      province: 'CABA',
      postalCode: '1416',
      hours: [{ day: 'Lunes a sábados', open: '10:00', close: '19:00', closed: false }],
      socials: {
        instagram: 'https://instagram.com/porotopetshop',
        facebook: '',
        tiktok: 'https://www.tiktok.com/@poroto.petshop',
        youtube: '',
      },
      ...overrides.business,
    },
  };
}

function sampleTheme(overrides = {}) {
  return {
    colors: { primary: '#fcaf31', secondary: '#f97316' },
    logoLight: {
      url: 'https://res.cloudinary.com/demo/image/upload/v123/poroto-petshop/brand/logo.png',
      alt: 'Logo Poroto Petshop',
    },
    logoHeight: 42,
    ...overrides,
  };
}

function sampleOrder(overrides = {}) {
  return {
    orderNumber: 'PP-20261219-4821',
    status: 'listo_retirar',
    customer: {
      firstName: 'Sofía',
      lastName: 'Gómez',
      email: 'sofia@example.com',
    },
    deliveryMethod: 'pickup',
    paymentMethod: 'mercadopago',
    totals: { total: 22500 },
    ...overrides,
  };
}

describe('emails transaccionales con marca', () => {
  test('el cambio de estado usa un estado legible y datos del pedido', () => {
    const built = buildStatusChangeEmail({
      order: sampleOrder(),
      settings: sampleSettings(),
      theme: sampleTheme(),
      template: {
        subject: 'Tu pedido {{orderNumber}} está {{status}}',
        body: 'Actualizamos el estado de tu pedido {{orderNumber}}: {{status}}.',
      },
      siteUrl: 'https://porotopetshop.com.ar',
    });

    expect(built.subject).toBe('Tu pedido PP-20261219-4821 está listo para retirar');
    expect(built.html).toContain('Tu pedido te espera en el local');
    expect(built.html).toContain('Listo para retirar');
    expect(built.html).toContain('Retiro en el local');
    expect(built.html).toContain('Mercado Pago');
    expect(built.html).toContain('22.500');
    expect(built.html).toContain('w_400,c_limit,q_auto:good');
    expect(built.html).toContain('https://instagram.com/porotopetshop');
    expect(built.html).toContain('https://www.tiktok.com/@poroto.petshop');
    expect(built.html).toContain('https://wa.me/5491162589131');
    expect(built.html).toContain('Av. Juan B. Justo 4394');
    expect(built.html).toContain('https://porotopetshop.com.ar/seguimiento/PP-20261219-4821?email=sofia%40example.com');
    expect(built.html).not.toContain('localhost:3000');
    expect(built.text).toContain('Estado: Listo para retirar');
    expect(built.text).toContain('Seguí tu pedido en tiempo real: https://porotopetshop.com.ar/seguimiento/');
    expect(built.html).toContain('Seguir mi pedido');
  });

  test('el correo de pedido confirmado incluye productos, entrega, pago y link de seguimiento', () => {
    const built = buildOrderConfirmationEmail({
      order: sampleOrder({
        status: 'pendiente_pago',
        paymentMethod: 'transferencia',
        paymentStatus: 'pendiente',
        deliveryMethod: 'delivery',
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
        totals: { subtotal: 50000, discount: 0, shipping: 2500, total: 52500 },
        shipping: {
          cost: 2500,
          address: {
            street: 'Av. Siempre Viva',
            number: '742',
            city: 'CABA',
            province: 'Buenos Aires',
            postalCode: '1405',
            references: 'Timbre 2B',
          },
        },
      }),
      settings: sampleSettings({
        payments: {
          bank: { alias: 'poroto.petshop', cbu: '0000003100012345678901', accountHolder: 'Poroto Petshop' },
          transferInstructions: 'Transferí el monto exacto y enviá el comprobante.',
        },
        shipping: { estimatedDeliveryText: 'Entrega en 24 a 48 hs hábiles' },
      }),
      theme: sampleTheme(),
      template: {
        subject: 'Recibimos tu pedido {{orderNumber}}',
        body: 'Hola {{customerName}}, recibimos tu pedido por {{total}}. Te avisamos cuando esté listo.',
      },
      siteUrl: 'https://porotopetshop.com.ar',
    });

    expect(built.subject).toBe('Recibimos tu pedido PP-20261219-4821');
    expect(built.html).toContain('Recibimos tu pedido');
    expect(built.html).toContain('Royal Canin Adulto 15 kg');
    expect(built.html).toContain('2,5 kg de Piedras sanitarias');
    expect(built.html).toContain('52.500');
    expect(built.html).toContain('Av. Siempre Viva 742');
    expect(built.html).toContain('Timbre 2B');
    expect(built.html).toContain('poroto.petshop');
    expect(built.html).toContain('Transferencia bancaria');
    expect(built.html).toContain('Seguí tu pedido en tiempo real');
    expect(built.html).toContain('https://porotopetshop.com.ar/seguimiento/PP-20261219-4821?email=sofia%40example.com');
    expect(built.html).toContain('Seguir mi pedido');
    expect(built.text).toContain('• 1 × Royal Canin Adulto 15 kg —');
    expect(built.text).toContain('Alias: poroto.petshop');
    expect(built.text).toContain('Seguí tu pedido en tiempo real: https://porotopetshop.com.ar/seguimiento/');
  });

  test('el pago confirmado y el pago rechazado también incluyen seguimiento y detalle', () => {
    const paid = buildPaymentReceivedEmail({
      order: sampleOrder({ status: 'pagado', paymentStatus: 'aprobado' }),
      settings: sampleSettings(),
      theme: sampleTheme(),
      siteUrl: 'https://porotopetshop.com.ar',
    });
    expect(paid.subject).toBe('Pago confirmado del pedido PP-20261219-4821');
    expect(paid.html).toContain('¡Recibimos tu pago!');
    expect(paid.html).toContain('Estado del pago:</strong> Aprobado');
    expect(paid.html).toContain('https://porotopetshop.com.ar/seguimiento/PP-20261219-4821?email=sofia%40example.com');
    expect(paid.html).toContain('sin tener que ingresar ningún dato');

    const failed = buildPaymentFailedEmail({
      order: sampleOrder({ status: 'pendiente_pago', paymentStatus: 'rechazado' }),
      settings: sampleSettings(),
      theme: sampleTheme(),
      paymentData: { status_detail: 'cc_rejected_insufficient_amount' },
      siteUrl: 'https://porotopetshop.com.ar',
    });
    expect(failed.subject).toBe('No pudimos procesar el pago de tu pedido PP-20261219-4821');
    expect(failed.html).toContain('No pudimos procesar tu pago');
    expect(failed.html).toContain('Fondos insuficientes');
    expect(failed.html).toContain('Ver mi pedido');
    expect(failed.html).toContain('https://porotopetshop.com.ar/seguimiento/PP-20261219-4821?email=sofia%40example.com');
  });

  test('escapa HTML en los datos del cliente y del pedido', () => {
    const built = buildStatusChangeEmail({
      order: sampleOrder({
        customer: {
          firstName: '<script>alert(1)</script>',
          lastName: 'Gómez',
          email: 'sofia@example.com',
        },
      }),
      settings: sampleSettings(),
      theme: sampleTheme(),
      template: {
        subject: 'Pedido {{orderNumber}}',
        body: 'Hola {{customerName}}, tu pedido está {{status}}.',
      },
      siteUrl: 'https://porotopetshop.com.ar',
    });

    expect(built.html).not.toContain('<script>alert(1)</script>');
    expect(built.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  test('sin plantilla usa asuntos y textos de respaldo legibles', () => {
    const built = buildStatusChangeEmail({
      order: sampleOrder({ status: 'en_preparacion' }),
      settings: sampleSettings(),
      theme: sampleTheme(),
      template: null,
      siteUrl: 'https://porotopetshop.com.ar',
    });

    expect(built.subject).toBe('Tu pedido PP-20261219-4821 está en preparación');
    expect(built.html).toContain('Estamos preparando tu pedido');
  });

  test('humaniza estados desconocidos', () => {
    const meta = getOrderStatusMeta('en_camino_al_local');
    expect(meta.label).toBe('En camino al local');
    expect(meta.labelLower).toBe('en camino al local');
  });

  test('wrapHtml sin logo usa el nombre y sin redes no muestra botones', () => {
    const html = wrapHtml('<p>Contenido</p>', sampleSettings({ business: { socials: {} } }), null, {
      siteUrl: 'https://porotopetshop.com.ar',
    });

    expect(html).toContain('Poroto Petshop');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('Instagram');
    expect(html).not.toContain('Ver seguimiento');
    expect(html).toContain('https://porotopetshop.com.ar');
  });

  test('wrapHtml ignora colores inválidos en el tema', () => {
    const html = wrapHtml(
      '<p>Contenido</p>',
      sampleSettings(),
      sampleTheme({ colors: { primary: 'red;background:url(javascript:alert(1))' } }),
      { siteUrl: 'https://porotopetshop.com.ar' }
    );

    expect(html).not.toContain('javascript:alert');
    expect(html).toContain('#fcaf31');
  });
});
