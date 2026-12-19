const slugify = require('slugify');
const env = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const {
  User,
  Category,
  Brand,
  Tag,
  Product,
  Banner,
  HomeSection,
  Page,
  Post,
  Faq,
  Menu,
  Coupon,
  SiteSettings,
  ThemeSettings,
  Redirect,
  SubscriptionPlan,
  SubscriptionSettings,
} = require('../models');

async function ensure(Model, filter, data) {
  const existing = await Model.findOne(filter);
  if (existing) return { document: existing, created: false };
  const document = await Model.create(data);
  return { document, created: true };
}

async function seed() {
  await connectDB();
  console.log('[seed] base conectada');

  // -------------------------------------------------------------------------
  // Usuario administrador
  // -------------------------------------------------------------------------
  let admin = await User.findOne({ email: env.ADMIN_EMAIL });
  if (!admin) {
    admin = await User.create({
      name: env.ADMIN_NAME,
      email: env.ADMIN_EMAIL,
      password: env.ADMIN_PASSWORD,
      role: 'admin',
    });
    console.log(`[seed] admin creado: ${env.ADMIN_EMAIL}`);
  } else {
    console.log(`[seed] admin existente: ${env.ADMIN_EMAIL}`);
  }

  // -------------------------------------------------------------------------
  // Configuración de la tienda
  // -------------------------------------------------------------------------
  const siteResult = await ensure(
    SiteSettings,
    { key: 'site' },
    {
      key: 'site',
      business: {
        name: 'Poroto Petshop',
        legalName: '',
        cuit: '',
        email: 'porotopetshop@gmail.com',
        orderNotificationEmail: '',
        phone: '+54 11 6258-9131',
        whatsapp: '5491162589131',
        address: 'Av. Juan B. Justo 4394',
        city: 'Caballito',
        province: 'CABA',
        postalCode: '1416',
        lat: -34.6074099,
        lng: -58.4625095,
        hours: [
          { day: 'Lunes a sábados', open: '10:00', close: '19:00', closed: false },
          { day: 'Domingos', open: '', close: '', closed: true },
        ],
        socials: {
          instagram: 'https://instagram.com/porotopetshop',
          facebook: '',
          tiktok: 'https://www.tiktok.com/@poroto.petshop',
          youtube: '',
        },
      },
      shipping: {
        pickupEnabled: true,
        deliveryEnabled: true,
        originLat: -34.6074099,
        originLng: -58.4625095,
        freeRadiusKm: 5,
        maxDistanceKm: 15,
        baseFee: 1500,
        pricePerKm: 450,
        useTiers: false,
        tiers: [
          { fromKm: 0, toKm: 5, price: 0 },
          { fromKm: 5.01, toKm: 10, price: 2500 },
          { fromKm: 10.01, toKm: 15, price: 4000 },
        ],
        weightSurchargePerKg: 0,
        freeShippingMin: 200000,
        zones: [],
        outOfCoverageMessage:
          'No llegamos a esa zona. Podés retirar en el local o consultarnos por WhatsApp.',
        estimatedDeliveryText: 'Entrega en 24 a 72 horas hábiles.',
      },
      payments: {
        mercadopagoEnabled: true,
        transferEnabled: true,
        cashEnabled: true,
        transferDiscountPercent: 5,
        transferDiscountAppliesToShipping: false,
        cashReservationHours: 24,
        cashOnlyPickup: true,
        bank: {
          bankName: '',
          accountHolder: '',
          cbu: '',
          alias: '',
          cuit: '',
        },
        transferInstructions:
          'Transferí el monto exacto y enviá el comprobante por WhatsApp para confirmar tu pedido.',
      },
      checkout: {
        mode: 'online',
        whatsappMessage: 'Hola, quiero confirmar este pedido desde la web:',
      },
      bulk: {
        allowByWeight: true,
        allowByAmount: true,
        minKg: 0.5,
        stepKg: 0.5,
        minAmount: 1000,
        stepAmount: 100,
        roundingGrams: 100,
      },
      seo: {
        defaultTitle: 'Poroto Petshop | Alimento y accesorios en Caballito, CABA',
        titleTemplate: '%s | Poroto Petshop',
        defaultDescription:
          'Petshop en Caballito, CABA. Alimento para perros y gatos por kilo o en bolsa cerrada, piedras sanitarias, accesorios y suscripciones con envío a domicilio.',
        ga4Id: '',
        searchConsoleVerification: '',
        metaPixelId: '',
        robotsExtra: '',
        sitemapExcludedPaths: ['/admin', '/carrito', '/checkout', '/cuenta', '/buscar', '/pedido'],
      },
      emails: [
        {
          key: 'order_confirmation',
          subject: 'Recibimos tu pedido {{orderNumber}}',
          body: 'Hola {{customerName}}, recibimos tu pedido por {{total}}. Te avisamos cuando esté listo.',
          isActive: true,
        },
        {
          key: 'payment_received',
          subject: 'Pago confirmado del pedido {{orderNumber}}',
          body: 'Confirmamos el pago de tu pedido {{orderNumber}} por {{total}}.',
          isActive: true,
        },
        {
          key: 'status_change',
          subject: 'Tu pedido {{orderNumber}} está {{status}}',
          body: 'Actualizamos el estado de tu pedido {{orderNumber}}: {{status}}.',
          isActive: true,
        },
        {
          key: 'pickup_reminder',
          subject: 'Tu pedido te espera en el local',
          body: 'Podés retirar tu pedido {{orderNumber}} hasta el {{expiresAt}}.',
          isActive: true,
        },
        {
          key: 'admin_new_order',
          subject: 'NUEVO PEDIDO N° {{orderNumber}} — {{total}}',
          body: `Nuevo pedido {{orderNumber}} por {{total}}.

Cliente: {{customerName}}
Teléfono: {{customerPhone}}
Email: {{customerEmail}}

Entrega: {{deliveryMethodText}}
Dirección: {{deliveryAddress}}
Pago: {{paymentMethodText}}
Envío: {{shippingText}}

Productos:
{{itemsText}}

Subtotal: {{subtotal}}
Descuento: {{discount}}
Total: {{total}}
{{notesLine}}

Revisalo en el panel: {{adminUrl}}`,
          isActive: true,
        },
        {
          key: 'admin_new_subscription',
          subject: 'NUEVA SUSCRIPCIÓN N° {{subscriptionNumber}} — {{planName}}',
          body: `Nueva suscripción {{subscriptionNumber}} — {{planName}}.

Cliente: {{customerName}}
Teléfono: {{customerPhone}}
Email: {{customerEmail}}

Plan: {{planName}}
Frecuencia: {{frequencyText}}
Pago: {{paymentMethodText}}
Total estimado: {{total}}
Próximo cobro: {{nextBillingDate}}
Próxima entrega: {{nextDeliveryDate}}
Dirección: {{deliveryAddress}}

Productos de cada entrega:
{{itemsText}}
{{notesLine}}

Revisala en el panel: {{adminUrl}}`,
          isActive: true,
        },
      ],
      maintenance: { enabled: false, message: 'Estamos actualizando la tienda.' },
      whatsapp: {
        enabled: true,
        number: '5491162589131',
        message: 'Hola, quiero hacer una consulta sobre un producto.',
      },
      globalTexts: {
        freeShipping: 'Envío gratis en tu zona',
        transferDiscount: '5% OFF pagando por transferencia',
        whatsappCheckout: 'Pedidos por WhatsApp · Coordinamos pago y entrega',
        addToCart: 'Agregar al carrito',
        outOfStock: 'Sin stock',
      },
      announcements: [
        { text: 'Envíos sin cargo en la zona', link: '', duration: 4, isActive: true },
        { text: 'Retiro en local sin costo', link: '', duration: 4, isActive: true },
        { text: 'Venta por kilo o en bolsa cerrada', link: '/productos', duration: 4, isActive: true },
      ],
    }
  );

  const themeResult = await ensure(
    ThemeSettings,
    { key: 'theme' },
    {
      key: 'theme',
      colors: {
        primary: '#fcaf31',
        primaryContrast: '#1f2937',
        secondary: '#f97316',
        accent: '#0ea5e9',
        background: '#ffffff',
        surface: '#f8fafc',
        text: '#1f2937',
        muted: '#6b7280',
        border: '#e5e7eb',
        success: '#166534',
        error: '#dc2626',
      },
      fonts: { heading: 'Nunito', body: 'Nunito' },
      radius: { base: '0.75rem', button: '9999px', card: '1rem' },
      buttons: { style: 'solid', uppercase: false, shadow: true },
      cards: { style: 'elevated', shadow: true },
      animations: { enabled: true, intensity: 'media' },
      publishedAt: new Date(),
    }
  );

  // -------------------------------------------------------------------------
  // Categorías y marcas
  // -------------------------------------------------------------------------
  const foodResult = await ensure(
    Category,
    { slug: 'alimento-balanceado' },
    {
      name: 'Alimento balanceado',
      slug: 'alimento-balanceado',
      description: 'Alimento balanceado para perros y gatos, por kilo o en bolsa cerrada.',
      order: 1,
    }
  );

  const categorySeeds = [
    {
      name: 'Alimento para perros',
      slug: 'alimento-para-perros',
      parent: foodResult.document._id,
      order: 1,
      seoText:
        'Elegí el alimento ideal según la edad, el tamaño de raza y las necesidades de tu perro. Comprá por kilo o en bolsa cerrada.',
    },
    {
      name: 'Alimento para gatos',
      slug: 'alimento-para-gatos',
      parent: foodResult.document._id,
      order: 2,
      seoText:
        'Alimento balanceado para gatos de todas las edades. Consultanos si no sabés qué opción elegir.',
    },
  ];

  const categoryMap = { 'alimento-balanceado': foodResult.document };
  for (const category of categorySeeds) {
    const result = await ensure(Category, { slug: category.slug }, category);
    categoryMap[category.slug] = result.document;
  }

  const accessoriesResult = await ensure(
    Category,
    { slug: 'accesorios' },
    { name: 'Accesorios', slug: 'accesorios', description: 'Todo para el día a día.', order: 2 }
  );
  categoryMap.accesorios = accessoriesResult.document;

  const subAccessorySeeds = [
    { name: 'Juguetes', slug: 'juguetes', parent: accessoriesResult.document._id, order: 1 },
    { name: 'Camas', slug: 'camas', parent: accessoriesResult.document._id, order: 2 },
  ];

  for (const category of subAccessorySeeds) {
    const result = await ensure(Category, { slug: category.slug }, category);
    categoryMap[category.slug] = result.document;
  }

  const brandSeeds = [
    { name: 'Royal Canin', slug: 'royal-canin', order: 1 },
    { name: 'Eukanuba', slug: 'eukanuba', order: 2 },
    { name: 'Kong', slug: 'kong', order: 3 },
    { name: 'Genérica', slug: 'generica', order: 4 },
  ];

  const brandMap = {};
  for (const brand of brandSeeds) {
    const result = await ensure(Brand, { slug: brand.slug }, brand);
    brandMap[brand.slug] = result.document;
  }

  const tagSeeds = ['Nuevo', 'Oferta', 'Más vendido'].map((name) => ({
    name,
    slug: slugify(name, { lower: true, strict: true, locale: 'es' }),
  }));

  const tagMap = {};
  for (const tag of tagSeeds) {
    const result = await ensure(Tag, { slug: tag.slug }, tag);
    tagMap[tag.slug] = result.document;
  }

  // -------------------------------------------------------------------------
  // Productos de ejemplo (unit + bulk)
  // -------------------------------------------------------------------------
  const productSeeds = [
    {
      name: 'Royal Canin Adulto 15 kg',
      slug: 'royal-canin-adulto-15-kg',
      shortDescription: 'Alimento balanceado para perros adultos de todas las razas. Bolsa cerrada de 15 kg.',
      description:
        '<p>Alimento completo para perros adultos. Favorece la salud digestiva y el brillo del pelaje.</p><ul><li>Bolsa cerrada de 15 kg</li><li>Para perros adultos de todas las razas</li></ul>',
      category: categoryMap['alimento-para-perros']._id,
      brand: brandMap['royal-canin']._id,
      tags: [tagMap.oferta?._id, tagMap['mas-vendido']?._id].filter(Boolean),
      species: 'perro',
      stage: 'adulto',
      breedSize: 'todas',
      type: 'unit',
      price: 48900,
      offerPrice: 44900,
      offerStartsAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
      offerEndsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      stock: 12,
      minStock: 3,
      weightKg: 15.5,
      saleByKg: true,
      pricePerKg: 3155,
      stockKg: 186,
      sku: 'RC-AD-15',
      status: 'activo',
      isFeatured: true,
      order: 1,
      variantGroup: 'royal-canin-adulto',
      seo: {
        metaTitle: 'Royal Canin Adulto 15 kg | Poroto Petshop',
        metaDescription:
          'Comprá Royal Canin Adulto 15 kg en bolsa cerrada. Envíos en CABA y GBA. Pagá por transferencia con 5% OFF.',
      },
    },
    {
      name: 'Royal Canin Adulto fraccionado',
      slug: 'royal-canin-adulto-fraccionado',
      shortDescription: 'Royal Canin Adulto por kilo. Elegí cuántos kilos o cuánto querés gastar.',
      description:
        '<p>Comprá Royal Canin Adulto fraccionado por kilo. Seleccioná la cantidad por peso o por monto y retirá en el local o recibilo en tu casa.</p>',
      category: categoryMap['alimento-para-perros']._id,
      brand: brandMap['royal-canin']._id,
      tags: [tagMap['mas-vendido']?._id].filter(Boolean),
      species: 'perro',
      stage: 'adulto',
      breedSize: 'todas',
      type: 'bulk',
      pricePerKg: 4200,
      stockKg: 120,
      minStockKg: 10,
      weightKg: 1,
      sku: 'RC-AD-FRAC',
      status: 'activo',
      isFeatured: true,
      order: 2,
      variantGroup: 'royal-canin-adulto',
      faqs: [
        {
          question: '¿Cómo se envía el alimento fraccionado?',
          answer: 'Se envía en bolsa sellada identificada con la marca y la fecha de fraccionado.',
        },
      ],
      seo: {
        metaTitle: 'Royal Canin Adulto por kilo | Poroto Petshop',
        metaDescription:
          'Comprá Royal Canin Adulto fraccionado por kilo o por monto. Elegí la cantidad exacta que necesitás.',
      },
    },
    {
      name: 'Eukanuba Cachorro 3 kg',
      slug: 'eukanuba-cachorro-3-kg',
      shortDescription: 'Alimento para cachorros de raza mediana. Bolsa cerrada de 3 kg.',
      description: '<p>Fórmula para cachorros con DHA y calcio para un crecimiento saludable.</p>',
      category: categoryMap['alimento-para-perros']._id,
      brand: brandMap.eukanuba._id,
      species: 'perro',
      stage: 'cachorro',
      breedSize: 'mediano',
      type: 'unit',
      price: 21900,
      stock: 8,
      weightKg: 3.2,
      saleByKg: true,
      pricePerKg: 6844,
      stockKg: 25.6,
      sku: 'EU-CACH-3',
      status: 'activo',
      isFeatured: false,
      order: 3,
      variantGroup: 'eukanuba-cachorro',
      seo: {
        metaTitle: 'Eukanuba Cachorro 3 kg | Poroto Petshop',
        metaDescription: 'Eukanuba Cachorro 3 kg en bolsa cerrada. Envíos a domicilio y retiro en local.',
      },
    },
    {
      name: 'Cama Pet Cozy mediana',
      slug: 'cama-pet-cozy-mediana',
      shortDescription: 'Cama acolchada lavable para perros y gatos medianos.',
      description: '<p>Cama suave y resistente, con funda desmontable y lavable.</p>',
      category: categoryMap.camas._id,
      brand: brandMap.generica._id,
      species: 'otros',
      stage: 'todas',
      breedSize: 'mediano',
      type: 'unit',
      price: 18900,
      stock: 5,
      weightKg: 2.4,
      sku: 'CAMA-COZY-M',
      status: 'activo',
      isFeatured: true,
      order: 4,
    },
    {
      name: 'Juguete Kong clásico M',
      slug: 'juguete-kong-clasico-m',
      shortDescription: 'Juguete de caucho resistente para perros. Tamaño mediano.',
      description: '<p>Ideal para rellenar con premios y mantener a tu perro entretenido.</p>',
      category: categoryMap.juguetes._id,
      brand: brandMap.kong._id,
      species: 'perro',
      stage: 'todas',
      breedSize: 'mediano',
      type: 'unit',
      price: 9500,
      stock: 20,
      weightKg: 0.3,
      sku: 'KONG-CLAS-M',
      status: 'activo',
      isFeatured: true,
      order: 5,
    },
    {
      name: 'Alimento para gatos adultos fraccionado',
      slug: 'alimento-gatos-adultos-fraccionado',
      shortDescription: 'Alimento balanceado para gatos adultos por kilo.',
      description: '<p>Alimento completo para gatos adultos. Disponible por kilo o por monto.</p>',
      category: categoryMap['alimento-para-gatos']._id,
      brand: brandMap.generica._id,
      species: 'gato',
      stage: 'adulto',
      breedSize: 'todas',
      type: 'bulk',
      pricePerKg: 3200,
      stockKg: 60,
      minStockKg: 5,
      weightKg: 1,
      sku: 'GATO-AD-FRAC',
      status: 'activo',
      isFeatured: false,
      order: 6,
    },
  ];

  const productMap = {};
  for (const product of productSeeds) {
    const result = await ensure(Product, { slug: product.slug }, product);
    productMap[product.slug] = result.document;
  }

  const bag = productMap['royal-canin-adulto-15-kg'];
  const bulk = productMap['royal-canin-adulto-fraccionado'];
  if (bag && bulk) {
    bag.relatedProducts = [bulk._id];
    bulk.relatedProducts = [bag._id];
    await Promise.all([bag.save(), bulk.save()]);
  }

  // -------------------------------------------------------------------------
  // Banners y constructor de home
  // -------------------------------------------------------------------------
  const heroTemplateBase = {
    position: 'hero',
    title: 'Alimento de calidad',
    titleHighlight: 'para tu mejor amigo',
    subtitle: 'TODO PARA TU MASCOTA',
    text: 'Alimento de calidad para tu mejor amigo: bolsas cerradas o fraccionadas por Kg y Club de Suscripción mensual.',
    buttonText: 'Ver alimentos',
    link: '/productos',
    badgeText: 'CALIDAD POROTO',
    highlights: [
      { title: 'Envío gratis', text: 'En compras desde $200.000' },
      { title: 'Retiro sin costo', text: 'En el local de Caballito' },
      { title: 'Compra protegida', text: 'Coordinamos pago y entrega' },
    ],
  };
  const heroTemplates = [
    { name: 'Portada 1 · Onda suave', template: 'onda', order: 1, isActive: true },
    { name: 'Portada 2 · Bloques', template: 'bloques', order: 2, isActive: false },
    { name: 'Portada 3 · Editorial', template: 'editorial', order: 3, isActive: false },
    { name: 'Portada 4 · Impacto naranja', template: 'impacto', order: 4, isActive: false },
    { name: 'Portada 5 · Onda animal', template: 'animal-onda', order: 5, isActive: false },
    { name: 'Portada 6 · Círculo pop', template: 'animal-circulo', order: 6, isActive: false },
    { name: 'Portada 7 · Escenario', template: 'animal-escenario', order: 7, isActive: false },
  ];
  for (const template of heroTemplates) {
    await ensure(
      Banner,
      { name: template.name },
      {
        ...heroTemplateBase,
        ...template,
      }
    );
  }

  await ensure(
    Banner,
    { name: 'Anuncio transferencia' },
    {
      name: 'Anuncio transferencia',
      position: 'announcement',
      title: '5% OFF pagando por transferencia',
      text: 'Aplicado automáticamente al elegir transferencia bancaria.',
      link: '/como-comprar',
      order: 1,
      rotationSeconds: 2,
      isActive: true,
    }
  );

  const homeSections = [
    {
      name: 'Hero',
      type: 'hero',
      order: 1,
      content: { bannerPosition: 'hero' },
    },
    {
      name: 'Suscripción destacada',
      type: 'subscriptionSpotlight',
      order: 2,
      content: {
        eyebrow: 'Suscripción al Club Poroto',
        title: 'Suscripción mensual: recibí tu BOX todas las semanas',
        text: 'Un BOX por semana en la puerta de tu casa: 4 entregas al mes con precio mensual. Ideal para tener siempre a mano las piedritas, la comida y los accesorios de tu gato.',
      },
    },
    {
      name: 'Cómo comprar',
      type: 'howToBuy',
      order: 6,
      content: {
        eyebrow: 'Comprar es muy fácil',
        title: 'Hacé tu pedido en 3 pasos',
        text: 'Elegí lo que necesitás y coordinamos el pago y la entrega.',
        items: [
          {
            icon: 'cart',
            title: 'Elegí tus productos',
            text: 'Alimento por kilo o en bolsa, piedras sanitarias, snacks y accesorios. Sumá todo al carrito.',
          },
          {
            icon: 'store',
            title: 'Completá tus datos',
            text: 'Ingresá tus datos y elegí envío a domicilio o retiro sin costo en el local.',
          },
          {
            icon: 'chat',
            title: 'Confirmá por WhatsApp',
            text: 'Te enviamos el resumen del pedido y coordinamos el pago y la entrega por WhatsApp.',
          },
        ],
      },
    },
    {
      name: 'Categorías destacadas',
      type: 'featuredCategories',
      order: 7,
      content: {
        title: 'Encontrá lo que buscás',
        categorySlugs: ['alimento-para-perros', 'alimento-para-gatos', 'accesorios'],
      },
    },
    {
      name: 'Marcas',
      type: 'brands',
      order: 4,
      content: {
        title: 'Marcas que trabajamos',
        text: 'Conocé las marcas que elegimos para tu mascota.',
      },
    },
    {
      name: 'Productos destacados',
      type: 'featuredProducts',
      order: 5,
      content: { title: 'Destacados', limit: 8 },
    },
    {
      name: 'Promos y beneficios',
      type: 'midBanner',
      order: 3,
      content: {
        title: 'Más fácil, más rico, más Poroto',
        eyebrow: 'Comprá como te gusta',
        text: 'Venta por kilo, envíos, retiro sin costo y asesoramiento personalizado.',
        bannerPosition: 'listing',
      },
    },
    {
      name: 'Ofertas',
      type: 'offers',
      order: 8,
      content: { title: 'Ofertas de la semana', limit: 8 },
    },
    {
      name: 'Novedades',
      type: 'newProducts',
      order: 10,
      content: { title: 'Novedades', limit: 8 },
    },
    {
      name: 'Suscripción al Club Poroto',
      type: 'subscriptionPlans',
      order: 9,
      content: {
        title: 'Suscripción al Club Poroto',
        text: 'Un BOX por semana en tu puerta: 4 entregas al mes con precio mensual.',
        limit: 4,
      },
    },
    {
      name: 'Marquee de beneficios',
      type: 'marquee',
      order: 11,
      content: {
        items: [
          'Envío a domicilio',
          'Retiro en local',
          'Alimento por kilo',
          'Asesoramiento personalizado',
          'Suscripción al Club Poroto',
        ],
        speed: 28,
        direction: 'left',
        theme: 'dark',
      },
    },
    {
      name: 'Mapa y local',
      type: 'map',
      order: 12,
      content: { title: 'Visitanos', showHours: true },
    },
  ];

  for (const section of homeSections) {
    await ensure(HomeSection, { name: section.name }, { ...section, status: 'publicado', publishedAt: new Date() });
  }

  // -------------------------------------------------------------------------
  // Suscripciones: configuración y planes iniciales
  // -------------------------------------------------------------------------
  await ensure(SubscriptionSettings, { key: 'subscriptions' }, {
    key: 'subscriptions',
    subscriberDiscountPercent: 5,
    frequencies: [1, 2, 4, 6, 8],
    freeShippingRadiusKm: 5,
    billingLeadDays: 4,
    priceChangeThresholdPercent: 5,
    priceChangeNoticeDays: 7,
    cutoffHours: 48,
    dunningRetryCount: 3,
    dunningIntervalsDays: [5, 6, 7],
    deliveryDays: ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'],
    deliveryWindows: ['10:00 a 14:00', '14:00 a 19:00'],
    deliveryZones: ['Caballito', 'CABA', 'GBA'],
    defaultDeliveryWindow: '10:00 a 19:00',
    foundersEnabled: true,
    foundersCupo: 20,
    foundersBenefit: 'Entrá ahora y conservá tu beneficio de por vida.',
    termsHtml:
      '<p>El servicio de suscripción es de cuidado y nutrición. No reemplaza una consulta veterinaria. Los planes mensuales se entregan una vez por semana (4 boxes al mes). Podés pausar, saltar o cancelar hasta 48 horas antes del armado.</p>',
    termsVersion: '1.0',
    consentText:
      'Acepto guardar los datos de mi mascota y recibir comunicaciones sobre mi suscripción.',
  });

  const planSeeds = [
    {
      name: 'Esencial',
      slug: 'esencial',
      description: 'Alimento o piedras sanitarias, a elección, para mantener lo básico siempre a mano.',
      type: 'esencial',
      templateItems: [
        {
          slot: 'principal',
          label: 'Alimento o piedras sanitarias',
          species: 'todos',
          modality: 'any',
          quantity: 1,
          choiceGroup: 'principal',
          required: true,
        },
      ],
      frequencies: [1, 2, 4, 6, 8],
      price: 0,
      includedItems: [
        '1 alimento o piedras sanitarias a elección',
        'Envío coordinado a domicilio',
        'Pausá o cancelá cuando quieras',
      ],
      discountPercent: 0,
      benefits: ['Elegís alimento o piedras', 'Envío recurrente', 'Pausá cuando quieras'],
      isActive: true,
      isFeatured: false,
      order: 1,
    },
    {
      name: 'Completo Gato',
      slug: 'completo-gato',
      description: 'Alimento para gatos, piedras sanitarias y un snack o juguete en cada reposición.',
      type: 'completo_gato',
      templateItems: [
        {
          slot: 'alimento',
          label: 'Alimento para gatos',
          category: categoryMap['alimento-para-gatos']?._id || null,
          species: 'gato',
          modality: 'any',
          quantity: 1,
          choiceGroup: 'alimento',
          required: true,
        },
        {
          slot: 'piedras',
          label: 'Piedras sanitarias',
          species: 'gato',
          modality: 'unit',
          quantity: 1,
          choiceGroup: 'piedras',
          required: true,
        },
        {
          slot: 'extra',
          label: 'Snack o juguete',
          species: 'gato',
          modality: 'unit',
          quantity: 1,
          choiceGroup: 'extra',
          required: false,
        },
      ],
      frequencies: [1, 2, 4, 6, 8],
      price: 0,
      includedItems: [
        'Alimento para gatos',
        'Piedras sanitarias',
        '1 snack o juguete',
        'Envío coordinado a domicilio',
      ],
      discountPercent: 0,
      benefits: ['Alimento + piedras + extra', 'Pensado para gatos', 'Ahorro suscriptor'],
      isActive: true,
      isFeatured: true,
      order: 2,
    },
    {
      name: 'Completo Perro',
      slug: 'completo-perro',
      description: 'Alimento para perros, snacks y un juguete para renovar cada ciclo.',
      type: 'completo_perro',
      templateItems: [
        {
          slot: 'alimento',
          label: 'Alimento para perros',
          category: categoryMap['alimento-para-perros']?._id || null,
          species: 'perro',
          modality: 'any',
          quantity: 1,
          choiceGroup: 'alimento',
          required: true,
        },
        {
          slot: 'snacks',
          label: 'Snacks',
          species: 'perro',
          modality: 'unit',
          quantity: 1,
          choiceGroup: 'snacks',
          required: true,
        },
        {
          slot: 'juguete',
          label: 'Juguete',
          category: categoryMap.juguetes?._id || null,
          species: 'perro',
          modality: 'unit',
          quantity: 1,
          choiceGroup: 'juguete',
          required: false,
        },
      ],
      frequencies: [1, 2, 4, 6, 8],
      price: 0,
      includedItems: [
        'Alimento para perros',
        'Snacks',
        '1 juguete',
        'Envío coordinado a domicilio',
      ],
      discountPercent: 0,
      benefits: ['Alimento + snacks + juguete', 'Pensado para perros', 'Ahorro suscriptor'],
      isActive: true,
      isFeatured: true,
      order: 3,
    },
    {
      name: 'Multi-mascota',
      slug: 'multi-mascota',
      description: 'Combinación a medida para varias mascotas, con descuento por volumen.',
      type: 'multi_mascota',
      templateItems: [
        {
          slot: 'alimento',
          label: 'Alimento para tus mascotas',
          species: 'todos',
          modality: 'any',
          quantity: 2,
          choiceGroup: 'alimento',
          required: true,
        },
        {
          slot: 'piedras',
          label: 'Piedras sanitarias',
          species: 'todos',
          modality: 'unit',
          quantity: 1,
          choiceGroup: 'piedras',
          required: false,
        },
        {
          slot: 'extras',
          label: 'Snacks y juguetes',
          species: 'todos',
          modality: 'unit',
          quantity: 2,
          choiceGroup: 'extras',
          required: false,
        },
      ],
      frequencies: [1, 2, 4, 6, 8],
      price: 0,
      includedItems: [
        'Alimento para varias mascotas',
        'Piedras sanitarias',
        'Snacks y juguetes',
        'Descuento por volumen',
        'Un solo envío',
      ],
      discountPercent: 8,
      benefits: ['Varias mascotas', 'Descuento por volumen', 'Un solo envío'],
      isActive: true,
      isFeatured: false,
      order: 4,
    },
    {
      name: 'Suscripción a gusto del cliente',
      slug: 'suscripcion-a-gusto',
      description:
        'Armá tu propia suscripción con los productos de la tienda y las cantidades de cada BOX. Vos elegís la frecuencia: todas las semanas o cada 1, 2, 4, 6 u 8 semanas. Incluye 25% de descuento recurrente en cada entrega.',
      type: 'personalizado',
      isCustom: true,
      templateItems: [],
      frequencies: [1, 2, 4, 6, 8],
      price: 0,
      includedItems: [
        'Elegís los productos y las cantidades de cada BOX',
        'Elegís la frecuencia: cada 1, 2, 4, 6 u 8 semanas',
        '25% de descuento en cada entrega',
        'Entrega coordinada a domicilio',
      ],
      discountPercent: 25,
      benefits: [
        'Productos y cantidades a elección',
        'Vos elegís la frecuencia de entrega',
        '25% de descuento recurrente en cada entrega',
        'Pausá o cancelá cuando quieras',
      ],
      seo: {
        metaTitle: 'BOX a medida | Suscripción a gusto del cliente',
        metaDescription:
          'Armá tu suscripción con los productos, cantidades y la frecuencia que elijas: cada 1, 2, 4, 6 u 8 semanas. 25% de descuento en cada entrega y envío a domicilio.',
      },
      isActive: true,
      isFeatured: false,
      order: 5,
    },
  ];

  for (const plan of planSeeds) {
    await ensure(SubscriptionPlan, { slug: plan.slug }, plan);
  }

  // -------------------------------------------------------------------------
  // Páginas institucionales, blog y FAQs
  // -------------------------------------------------------------------------
  const pageSeeds = [
    {
      title: 'Quiénes somos',
      slug: 'quienes-somos',
      excerpt: 'Conocé la historia de Poroto Petshop.',
      content:
        '<h2>Nuestra historia</h2><p>Somos un petshop de barrio que acerca alimento y accesorios de calidad a las familias de la zona.</p>',
    },
    {
      title: 'Cómo comprar',
      slug: 'como-comprar',
      excerpt: 'Paso a paso para hacer tu pedido.',
      content:
        '<h2>Cómo comprar</h2><ol><li>Elegí tus productos.</li><li>Completá tus datos y la entrega.</li><li>Seleccioná el medio de pago.</li><li>Recibí la confirmación.</li></ol>',
    },
    {
      title: 'Envíos',
      slug: 'envios',
      excerpt: 'Zonas, costos y tiempos de entrega.',
      content:
        '<h2>Envíos</h2><p>Calculamos el costo según la distancia desde el local. También podés retirar sin costo.</p>',
    },
    {
      title: 'Preguntas frecuentes',
      slug: 'preguntas-frecuentes',
      template: 'faq',
      excerpt: 'Respuestas a las consultas más comunes.',
      content: '<h2>Preguntas frecuentes</h2><p>Revisá las respuestas antes de comprar.</p>',
    },
    {
      title: 'Contacto',
      slug: 'contacto',
      template: 'contact',
      excerpt: 'Escribinos o visitanos.',
      content: '<h2>Contacto</h2><p>Completá el formulario o escribinos por WhatsApp.</p>',
    },
    {
      title: 'Términos y condiciones',
      slug: 'terminos-y-condiciones',
      template: 'legal',
      excerpt: 'Condiciones de compra.',
      content: `<p>Estos términos regulan el uso de la tienda online de Poroto Petshop, con domicilio en Av. Juan B. Justo 4394, Caballito, Ciudad Autónoma de Buenos Aires. Para consultas, escribinos a porotopetshop@gmail.com o al +54 11 6258-9131.</p>
<h2>Productos y precios</h2>
<p>Los precios están expresados en pesos argentinos y pueden actualizarse sin previo aviso. El precio aplicable es el vigente al momento de confirmar el pedido. Las imágenes son ilustrativas y las cantidades están sujetas a stock disponible.</p>
<h2>Pedidos y pagos</h2>
<p>Los pedidos se realizan desde la tienda y se coordinan por WhatsApp o por los medios de pago habilitados. El pedido se considera confirmado cuando validamos el pago o la coordinación con nuestro equipo.</p>
<h2>Entregas y retiro</h2>
<p>Hacemos envíos a domicilio dentro de la zona de cobertura informada en la página de Envíos y también podés retirar sin costo en el local. El costo de envío se calcula según la distancia desde el local y puede ser sin cargo según el monto de la compra o el plan contratado. Los días y horarios de entrega se acuerdan al confirmar el pedido.</p>
<h2>Suscripciones</h2>
<p>Los planes del Club Suscripciones Poroto son mensuales: el precio es por mes y las entregas son una vez por semana (4 boxes al mes). Las cantidades indicadas en cada plan son por semana. La caja a medida (BOX SEMANAL) tiene un 25% de descuento sobre el subtotal de productos en cada entrega y se entrega con la frecuencia que elija el cliente (cada 1, 2, 4, 6 u 8 semanas). El envío es gratis en planes de $30.000 por mes o más y sale $1.500 por zona en el resto. Podés pausar, saltear una entrega, cambiar el día o cancelar sin penalidad hasta 48 horas antes del armado de cada entrega.</p>
<h2>Cambios, devoluciones y arrepentimiento</h2>
<p>Si el producto llega dañado o no coincide con lo pedido, contactanos para coordinar el cambio o la devolución. También podés ejercer el derecho de arrepentimiento dentro de los 10 días corridos de recibida la compra escribiendo a porotopetshop@gmail.com o por WhatsApp.</p>
<h2>Modificaciones</h2>
<p>Podemos actualizar estos términos para reflejar cambios en la tienda o en la normativa vigente. La versión publicada en esta página es la que rige el uso del sitio.</p>`,
    },
    {
      title: 'Política de privacidad',
      slug: 'politica-de-privacidad',
      template: 'legal',
      excerpt: 'Cómo tratamos tus datos.',
      content: `<p>En Poroto Petshop cuidamos los datos personales que nos compartís al comprar, suscribirte o contactarnos. Esta política explica qué información usamos y cómo la protegemos.</p>
<h2>Datos que recopilamos</h2>
<p>Cuando hacés un pedido o te suscribís guardamos tu nombre, apellido, email, teléfono, dirección de entrega y el detalle de tus pedidos o suscripciones. Si creás una cuenta, almacenamos tus credenciales cifradas y tus direcciones guardadas. No guardamos los números completos de tarjetas.</p>
<h2>Para qué los usamos</h2>
<p>Usamos tus datos para preparar y entregar pedidos y suscripciones, coordinar entregas, enviarte confirmaciones y responder consultas. Solo enviamos comunicaciones comerciales si las aceptaste.</p>
<h2>Con quién los compartimos</h2>
<p>Para operar la tienda trabajamos con proveedores tecnológicos como Mercado Pago (pagos), Cloudinary (imágenes), servicios de email y mensajería, y el alojamiento del sitio. Compartimos solo la información necesaria para que puedan prestar el servicio.</p>
<h2>Tus derechos</h2>
<p>Podés solicitar el acceso, la rectificación, la actualización o la eliminación de tus datos escribiéndonos a porotopetshop@gmail.com. También podés pedir la baja de comunicaciones comerciales en cualquier momento.</p>
<h2>Seguridad y conservación</h2>
<p>Guardamos la información con medidas de seguridad razonables y la conservamos mientras sea necesaria para los fines descriptos o para cumplir obligaciones legales.</p>`,
    },
    {
      title: 'Botón de arrepentimiento',
      slug: 'boton-de-arrepentimiento',
      template: 'legal',
      excerpt: 'Derecho de arrepentimiento.',
      content: `<p>Si te arrepentiste de tu compra, podés solicitar la cancelación dentro de los 10 días corridos de haber recibido el producto, sin costo y sin necesidad de justificar el motivo.</p>
<h2>Cómo solicitarlo</h2>
<p>Escribinos a <a href="mailto:porotopetshop@gmail.com">porotopetshop@gmail.com</a> o por <a href="https://wa.me/5491162589131" target="_blank" rel="noopener noreferrer">WhatsApp</a> con tu número de pedido y los datos de la compra. Si ya abonaste, coordinamos la devolución del importe por el mismo medio de pago.</p>`,
    },
  ];

  for (const page of pageSeeds) {
    await ensure(Page, { slug: page.slug }, {
      ...page,
      status: 'publicado',
      publishedAt: new Date(),
    });
  }

  await ensure(
    Post,
    { slug: 'como-elegir-alimento-para-perros' },
    {
      title: 'Cómo elegir el alimento para tu perro',
      slug: 'como-elegir-alimento-para-perros',
      excerpt: 'Edad, tamaño y actividad: las claves para acertar con el alimento.',
      content:
        '<h2>Empezá por la edad</h2><p>Cachorros, adultos y seniors tienen necesidades distintas.</p><h2>Considerá el tamaño de raza</h2><p>Las razas grandes suelen necesitar fórmulas específicas.</p>',
      categories: ['Guías de alimentación'],
      author: admin._id,
      status: 'publicado',
      publishedAt: new Date(),
      readingMinutes: 3,
      seo: {
        metaTitle: 'Cómo elegir el alimento para tu perro | Poroto Petshop',
        metaDescription: 'Guía práctica para elegir alimento según edad, tamaño y actividad.',
      },
    }
  );

  const faqSeeds = [
    {
      question: '¿Puedo comprar alimento por kilo?',
      answer: 'Sí. En los productos fraccionados podés elegir por peso o por monto.',
      category: 'Productos',
      order: 1,
    },
    {
      question: '¿Cómo se calcula el envío?',
      answer: 'El costo se calcula según la distancia desde el local. Lo ves en el checkout antes de pagar.',
      category: 'Envíos',
      order: 2,
    },
    {
      question: '¿Qué medios de pago aceptan?',
      answer: 'Mercado Pago, transferencia bancaria con descuento y efectivo al retirar en el local.',
      category: 'Pagos',
      order: 3,
    },
    {
      question: '¿Puedo retirar en el local?',
      answer: 'Sí, el retiro es sin costo. Te avisamos cuando el pedido está listo.',
      category: 'Envíos',
      order: 4,
    },
    {
      question: '¿Cómo funciona la suscripción mensual?',
      answer:
        'La suscripción mensual se entrega una vez por semana: recibís 1 BOX por semana, es decir, 4 entregas al mes. El precio del plan es mensual y las cantidades indicadas en cada plan son por semana.',
      category: 'Suscripción al Club Poroto',
      order: 5,
    },
    {
      question: '¿Qué incluye cada plan de suscripción?',
      answer:
        'Cada plan detalla sus cantidades por semana. Por ejemplo, Piedras Premium incluye 3 kg de piedras sanitarias por semana (12 kg al mes), 1 kg de maderitas por semana y 1 juguete por semana. En los combos con comida, la comida también se indica por semana.',
      category: 'Suscripción al Club Poroto',
      order: 6,
    },
    {
      question: '¿Puedo elegir otra frecuencia de entrega?',
      answer:
        'Sí. En el BOX a medida elegís la frecuencia: todas las semanas o cada 1, 2, 4, 6 u 8 semanas. Las cantidades que armás son las de cada BOX y tenés 25% de descuento en cada entrega.',
      category: 'Suscripción al Club Poroto',
      order: 7,
    },
    {
      question: '¿Cuánto sale el envío de una suscripción?',
      answer:
        'En suscripciones el envío es gratis en planes de $30.000 por mes o más. En el resto sale $1.500 por zona.',
      category: 'Suscripción al Club Poroto',
      order: 8,
    },
    {
      question: '¿Puedo pausar o cancelar mi suscripción?',
      answer:
        'Sí. Podés pausar, saltear una entrega, cambiar el día o cancelar sin penalidad hasta 48 horas antes del armado de cada entrega.',
      category: 'Suscripción al Club Poroto',
      order: 9,
    },
    {
      question: '¿La suscripción reemplaza al veterinario?',
      answer:
        'No. Reponemos los productos que ya usa tu mascota; no hacemos diagnósticos ni indicaciones clínicas.',
      category: 'Suscripción al Club Poroto',
      order: 10,
    },
  ];

  for (const faq of faqSeeds) {
    await ensure(Faq, { question: faq.question }, faq);
  }

  // -------------------------------------------------------------------------
  // Menús, cupón y redirección
  // -------------------------------------------------------------------------
  await ensure(
    Menu,
    { name: 'Menú principal', location: 'header' },
    {
      name: 'Menú principal',
      location: 'header',
      items: [
        { label: 'Inicio', url: '/', order: 1 },
        { label: 'Perros', url: '/alimento-para-perros', order: 2 },
        { label: 'Gatos', url: '/alimento-para-gatos', order: 3 },
        {
          label: 'Accesorios',
          url: '/accesorios',
          order: 4,
          children: [
            { label: 'Juguetes', url: '/juguetes', order: 1 },
            { label: 'Camas', url: '/camas', order: 2 },
          ],
        },
        { label: 'Blog', url: '/blog', order: 5 },
        { label: 'Contacto', url: '/contacto', order: 6 },
        { label: 'Ayuda', url: '/preguntas-frecuentes', order: 7 },
      ],
    }
  );

  await ensure(
    Menu,
    { name: 'Menú del footer', location: 'footer' },
    {
      name: 'Menú del footer',
      location: 'footer',
      items: [
        { label: 'Quiénes somos', url: '/quienes-somos', order: 1 },
        { label: 'Cómo comprar', url: '/como-comprar', order: 2 },
        { label: 'Envíos', url: '/envios', order: 3 },
        { label: 'Preguntas frecuentes', url: '/preguntas-frecuentes', order: 4 },
        { label: 'Términos y condiciones', url: '/terminos-y-condiciones', order: 5 },
        { label: 'Política de privacidad', url: '/politica-de-privacidad', order: 6 },
        { label: 'Botón de arrepentimiento', url: '/boton-de-arrepentimiento', order: 7 },
      ],
    }
  );

  await ensure(
    Coupon,
    { code: 'BIENVENIDO10' },
    {
      code: 'BIENVENIDO10',
      description: '10% de descuento en tu primera compra',
      type: 'percent',
      value: 10,
      minPurchase: 10000,
      maxUses: 0,
      perUserLimit: 1,
      isActive: true,
    }
  );

  await ensure(
    Redirect,
    { from: '/alimento' },
    { from: '/alimento', to: '/alimento-balanceado', statusCode: 301, isActive: true }
  );

  // -------------------------------------------------------------------------
  // Resumen
  // -------------------------------------------------------------------------
  const [
    productCount,
    categoryCount,
    brandCount,
    pageCount,
    homeSectionCount,
  ] = await Promise.all([
    Product.countDocuments(),
    Category.countDocuments(),
    Brand.countDocuments(),
    Page.countDocuments(),
    HomeSection.countDocuments(),
  ]);

  console.log('[seed] listo');
  console.log(`  productos: ${productCount}`);
  console.log(`  categorías: ${categoryCount}`);
  console.log(`  marcas: ${brandCount}`);
  console.log(`  páginas: ${pageCount}`);
  console.log(`  secciones de home: ${homeSectionCount}`);
  console.log(`  settings: site ${siteResult.created ? 'creado' : 'existente'}, theme ${themeResult.created ? 'creado' : 'existente'}`);
  console.log('');
  console.log('  Acceso al panel: /admin/login');
  console.log(`  Email: ${env.ADMIN_EMAIL}`);
  console.log(`  Contraseña: ${env.ADMIN_PASSWORD}`);
  console.log('  Cambiá la contraseña antes de publicar la tienda.');
}

seed()
  .catch((error) => {
    console.error('[seed] error:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDB();
  });
