const {
  buildStatusChangeEmail,
  getOrderStatusMeta,
  wrapHtml,
} = require('../src/services/email.service');

function sampleSettings(overrides = {}) {
  return {
    business: {
      name: 'Poroto Petshop',
      email: 'hola@porotopetshop.com',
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
    expect(built.html).toContain('https://porotopetshop.com.ar/pedido/PP-20261219-4821?email=sofia%40example.com');
    expect(built.html).not.toContain('localhost:3000');
    expect(built.text).toContain('Estado: Listo para retirar');
    expect(built.text).toContain('Ver seguimiento: https://porotopetshop.com.ar/pedido/');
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
