/* Seed idempotente del nuevo modelo comercial de suscripciones.
 * No borra datos: desactiva planes viejos y conserva suscriptores existentes.
 */
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const Product = require('../models/Product');
const SubscriptionCategory = require('../models/SubscriptionCategory');
const SubscriptionPlan = require('../models/SubscriptionPlan');
const SubscriptionSettings = require('../models/SubscriptionSettings');

const PRODUCT_SLUGS = {
  piedras: 'piedras-sanitarias-4k-wincat',
  maderitas: '1-kilo-maderitas-sanitarias',
  snack: 'snack-mon-ami-gato-mix-chicken-y-carne-50g',
  juguete: 'juguete-kong-clasico-m',
  cama: 'cama-pet-cozy-mediana',
  excellent: 'gato-excellent-adulto-15-k-pollo',
  oldPrince: 'gato-old-prince-premium-15k',
  fit32: 'gato-royal-cannin-fit-15k',
};

const CATEGORIES = [
  {
    name: 'Piedras sanitarias',
    slug: 'piedras',
    description: 'Piedritas y maderitas en tu BOX SEMANAL, sin salir de casa.',
    order: 1,
  },
  {
    name: 'Piedras + comida',
    slug: 'piedras-comida',
    description:
      'Comida y piedritas en tu BOX SEMANAL, con envío gratis. El precio depende de la comida que elijas.',
    order: 2,
  },
  {
    name: 'Completo + accesorios',
    slug: 'completo-accesorios',
    description: 'El plan más completo, con accesorios y litera en tu BOX SEMANAL.',
    order: 3,
  },
];

const DEFAULT_HERO_IMAGE = {
  url: 'https://res.cloudinary.com/rgdqfigi/image/upload/v1793807505/poroto-petshop/products/file_wa1kfj.jpg',
  publicId: 'poroto-petshop/products/file_wa1kfj',
  alt: 'Gato comiendo de su plato',
};

function component({ slot, label, product, quantity, modality = 'unit', cadence = 'every_delivery', role = 'base' }) {
  return {
    slot,
    label,
    product,
    category: null,
    species: 'gato',
    modality,
    quantity,
    minAmount: 0,
    required: true,
    choiceGroup: '',
    cadence,
    role,
    notes: '',
  };
}

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('Falta MONGODB_URI');
  await mongoose.connect(process.env.MONGODB_URI, {
    runtimeAdapters: { os: require('os') },
  });

  const categories = {};
  for (const category of CATEGORIES) {
    const doc = await SubscriptionCategory.findOneAndUpdate(
      { slug: category.slug },
      { $set: category },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    categories[category.slug] = doc._id;
  }

  const products = await Product.find({ slug: { $in: Object.values(PRODUCT_SLUGS) } })
    .select('_id slug name')
    .lean();
  const bySlug = new Map(products.map((product) => [product.slug, product._id]));
  const missing = Object.entries(PRODUCT_SLUGS).filter(([, slug]) => !bySlug.has(slug));
  if (missing.length) {
    throw new Error(`Faltan productos: ${missing.map(([key, slug]) => `${key}:${slug}`).join(', ')}`);
  }

  const p = Object.fromEntries(
    Object.entries(PRODUCT_SLUGS).map(([key, slug]) => [key, bySlug.get(slug)])
  );

  const foodVariants = (level) => {
    const weights = { basico: 0.5, premium: 1, completo: 1 };
    const prices = {
      basico: { excellent: 40000, oldPrince: 30000, fit32: 50000 },
      premium: { excellent: 60000, oldPrince: 42000, fit32: 69000 },
      completo: { excellent: 75000, oldPrince: 55000, fit32: 78000 },
    };
    return [
      {
        key: 'excellent',
        label: 'Excellent',
        product: p.excellent,
        price: prices[level].excellent,
        foodWeightKg: weights[level],
      },
      {
        key: 'old-prince',
        label: 'Old Prince Premium',
        product: p.oldPrince,
        price: prices[level].oldPrince,
        foodWeightKg: weights[level],
      },
      {
        key: 'fit-32',
        label: 'Fit 32',
        product: p.fit32,
        price: prices[level].fit32,
        foodWeightKg: weights[level],
      },
    ];
  };

  const plans = [
    {
      name: 'Piedras Básico',
      slug: 'piedras-basico',
      type: 'piedras',
      category: categories.piedras,
      level: 'basico',
      description: 'Lo esencial para tu gato, en un BOX SEMANAL con snack o accesorio.',
      price: 20000,
      costEstimate: 11400,
      includedItems: [
        '2 kg de piedritas por semana (8 kg al mes)',
        '1 kg de maderitas por semana (4 kg al mes)',
        '1 snack o accesorio por semana (4 al mes)',
        'Envío $1.500 por zona',
      ],
      benefits: [
        'Suscripción mensual: 1 BOX por semana (4 al mes)',
        'Cancela la suscripción cuando quieras sin costo adicional',
        'Pausá o cancelá cuando quieras',
      ],
      templateItems: [
        component({ slot: 'piedras', label: 'Piedras sanitarias', product: p.piedras, quantity: 2, modality: 'kilo' }),
        component({ slot: 'maderitas', label: 'Maderitas sanitarias', product: p.maderitas, quantity: 1 }),
        component({ slot: 'snack', label: 'Snack o accesorio', product: p.snack, quantity: 1 }),
      ],
      order: 1,
    },
    {
      name: 'Piedras Premium',
      slug: 'piedras-premium',
      type: 'piedras',
      category: categories.piedras,
      level: 'premium',
      description: 'Más piedritas cada semana y un juguete semanal por $2.500 más.',
      price: 22500,
      costEstimate: 12840,
      includedItems: [
        '3 kg de piedritas por semana (12 kg al mes)',
        '1 kg de maderitas por semana (4 kg al mes)',
        '1 juguete por semana (4 al mes)',
        'Envío $1.500 por zona',
      ],
      benefits: [
        'Suscripción mensual: 1 BOX por semana (4 al mes)',
        'Mejor precio por kilo',
        'Cancela la suscripción cuando quieras sin costo adicional',
      ],
      templateItems: [
        component({ slot: 'piedras', label: 'Piedras sanitarias', product: p.piedras, quantity: 3, modality: 'kilo' }),
        component({ slot: 'maderitas', label: 'Maderitas sanitarias', product: p.maderitas, quantity: 1 }),
        component({ slot: 'juguete', label: 'Juguete', product: p.juguete, quantity: 1 }),
      ],
      order: 2,
    },
    {
      name: 'Piedras Completo',
      slug: 'piedras-completo',
      type: 'piedras',
      category: categories.piedras,
      level: 'completo',
      description: 'Para areneros exigentes o casas con más de un gato. BOX SEMANAL con envío gratis.',
      price: 35000,
      costEstimate: 19800,
      includedItems: [
        '4 kg de piedritas por semana (16 kg al mes)',
        '2 kg de maderitas por semana (8 kg al mes)',
        '1 accesorio por semana (4 al mes)',
        '1 litera cada 2 meses',
        'Envío gratis',
      ],
      benefits: [
        'Suscripción mensual: 1 BOX por semana (4 al mes)',
        'Accesorio semanal y litera cada 2 meses',
        'Cancela la suscripción cuando quieras sin costo adicional',
      ],
      templateItems: [
        component({ slot: 'piedras', label: 'Piedras sanitarias', product: p.piedras, quantity: 4, modality: 'kilo' }),
        component({ slot: 'maderitas', label: 'Maderitas sanitarias', product: p.maderitas, quantity: 2 }),
        component({ slot: 'accesorio', label: 'Accesorio', product: p.juguete, quantity: 1 }),
        component({
          slot: 'litera',
          label: 'Litera',
          product: p.cama,
          quantity: 1,
          cadence: 'bimonthly',
        }),
      ],
      order: 3,
    },
    {
      name: 'Piedras + Comida Básico',
      slug: 'piedras-comida-basico',
      type: 'piedras_comida',
      category: categories['piedras-comida'],
      level: 'basico',
      description: 'La forma más fácil de probar el club: comida, piedritas y un extra en tu BOX SEMANAL.',
      price: 0,
      priceVariants: foodVariants('basico'),
      includedItems: [
        '500 g de comida a elección por semana (2 kg al mes)',
        '2 kg de piedritas por semana (8 kg al mes)',
        '1 kg de maderitas por semana (4 kg al mes)',
        '1 accesorio o juguete por semana (4 al mes)',
        'Envío gratis',
      ],
      benefits: [
        'Elegís el alimento',
        'Suscripción mensual: 1 BOX por semana (4 al mes)',
        'Cancela la suscripción cuando quieras sin costo adicional',
      ],
      templateItems: [
        component({ slot: 'piedras', label: 'Piedras sanitarias', product: p.piedras, quantity: 2, modality: 'kilo' }),
        component({ slot: 'maderitas', label: 'Maderitas sanitarias', product: p.maderitas, quantity: 1 }),
        component({ slot: 'extra', label: 'Accesorio o juguete', product: p.snack, quantity: 1 }),
      ],
      order: 4,
    },
    {
      name: 'Piedras + Comida Premium',
      slug: 'piedras-comida-premium',
      type: 'piedras_comida',
      category: categories['piedras-comida'],
      level: 'premium',
      description: 'El doble de comida que el Básico y más piedritas en cada BOX SEMANAL.',
      price: 0,
      priceVariants: foodVariants('premium'),
      includedItems: [
        '1 kg de comida a elección por semana (4 kg al mes)',
        '3 kg de piedritas por semana (12 kg al mes)',
        '1 kg de maderitas por semana (4 kg al mes)',
        '1 accesorio o juguete por semana (4 al mes)',
        'Envío gratis',
      ],
      benefits: [
        'Elegís el alimento',
        'Suscripción mensual: 1 BOX por semana (4 al mes)',
        'Más comida y piedritas cada semana',
        'Cancela la suscripción cuando quieras sin costo adicional',
      ],
      templateItems: [
        component({ slot: 'piedras', label: 'Piedras sanitarias', product: p.piedras, quantity: 3, modality: 'kilo' }),
        component({ slot: 'maderitas', label: 'Maderitas sanitarias', product: p.maderitas, quantity: 1 }),
        component({ slot: 'extra', label: 'Accesorio o juguete', product: p.juguete, quantity: 1 }),
      ],
      order: 5,
    },
    {
      name: 'Piedras + Comida Completo',
      slug: 'piedras-comida-completo',
      type: 'piedras_comida',
      category: categories['piedras-comida'],
      level: 'completo',
      description: 'Nuestro plan más completo, con accesorio semanal y litera cada 2 meses.',
      price: 0,
      priceVariants: foodVariants('completo'),
      includedItems: [
        '1 kg de comida a elección por semana (4 kg al mes)',
        '4 kg de piedritas por semana (16 kg al mes)',
        '2 kg de maderitas por semana (8 kg al mes)',
        '1 accesorio por semana (4 al mes)',
        '1 litera cada 2 meses',
        'Envío gratis',
      ],
      benefits: [
        'Elegís el alimento',
        'Suscripción mensual: 1 BOX por semana (4 al mes)',
        'Accesorio semanal y litera cada 2 meses',
      ],
      templateItems: [
        component({ slot: 'piedras', label: 'Piedras sanitarias', product: p.piedras, quantity: 4, modality: 'kilo' }),
        component({ slot: 'maderitas', label: 'Maderitas sanitarias', product: p.maderitas, quantity: 2 }),
        component({ slot: 'accesorio', label: 'Accesorio', product: p.juguete, quantity: 1 }),
        component({
          slot: 'litera',
          label: 'Litera',
          product: p.cama,
          quantity: 1,
          cadence: 'bimonthly',
        }),
      ],
      order: 6,
    },
  ];

  for (const plan of plans) {
    await SubscriptionPlan.findOneAndUpdate(
      { slug: plan.slug },
      {
        $set: {
          ...plan,
          priceMode: 'fixed',
          frequencies: [1],
          billingPeriod: 'monthly',
          deliveryFrequencyWeeks: 1,
          allowExtras: true,
          applySubscriberDiscount: false,
          freeShipping: false,
          isActive: true,
          isCustom: false,
          isFeatured: plan.slug === 'piedras-premium' || plan.slug === 'piedras-comida-premium',
          seo: {
            metaTitle: plan.name,
            metaDescription: plan.description,
            canonical: '',
            noindex: false,
          },
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
    );
  }

  const thirdCategoryPlans = [
    ['Completo + Accesorios Básico', 'completo-accesorios-basico', 'basico', 7],
    ['Completo + Accesorios Premium', 'completo-accesorios-premium', 'premium', 8],
    ['Completo + Accesorios Completo', 'completo-accesorios-completo', 'completo', 9],
  ];
  for (const [name, slug, level, order] of thirdCategoryPlans) {
    await SubscriptionPlan.findOneAndUpdate(
      { slug },
      {
        $set: {
          name,
          slug,
          type: 'completo_accesorios',
          category: categories['completo-accesorios'],
          level,
          description: 'Plan pendiente de configuración comercial y de productos.',
          price: 0,
          priceMode: 'fixed',
          frequencies: [1],
          billingPeriod: 'monthly',
          deliveryFrequencyWeeks: 1,
          allowExtras: true,
          applySubscriberDiscount: false,
          isActive: false,
          isCustom: false,
          includedItems: ['Pendiente de configuración'],
          benefits: [],
          templateItems: [],
          order,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
    );
  }

  const oldSlugs = [
    'esencial',
    'esencial-piedras-sanitarias',
    'completo-gato',
    'completo-perro',
    'multi-mascota',
  ];
  await SubscriptionPlan.updateMany(
    { slug: { $in: oldSlugs }, isCustom: { $ne: true } },
    { $set: { isActive: false } }
  );

  await SubscriptionSettings.findOneAndUpdate(
    { key: 'subscriptions' },
    {
      $set: {
        customDiscountPercent: 25,
        subscriberDiscountPercent: 5,
        shippingFee: 1500,
        shippingCost: 1500,
        freeShippingMin: 30000,
        deliveryDays: ['Lunes', 'Viernes'],
        foundersBenefit: 'Entrá ahora y conservá tu beneficio de por vida.',
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  await SubscriptionSettings.updateOne(
    {
      key: 'subscriptions',
      $or: [
        { heroImage: { $exists: false } },
        { heroImage: null },
        { 'heroImage.url': { $in: ['', null] } },
      ],
    },
    { $set: { heroImage: DEFAULT_HERO_IMAGE } }
  );

  console.log('Seed de suscripciones completado.');
  console.log('Categorías:', CATEGORIES.map((category) => category.slug).join(', '));
  console.log('Planes activos nuevos:', plans.map((plan) => plan.slug).join(', '));
  console.log('Planes de tercera categoría creados como borrador: 3');
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
