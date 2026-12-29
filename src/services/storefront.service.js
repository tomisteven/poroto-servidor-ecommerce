const mongoose = require('mongoose');
const Product = require('../models/Product');
const Category = require('../models/Category');
const Brand = require('../models/Brand');
const Tag = require('../models/Tag');
const Banner = require('../models/Banner');
const HomeSection = require('../models/HomeSection');
const Page = require('../models/Page');
const Post = require('../models/Post');
const Faq = require('../models/Faq');
const SiteSettings = require('../models/SiteSettings');
const Redirect = require('../models/Redirect');
const SubscriptionPlan = require('../models/SubscriptionPlan');
const { listPlans, publicPlan } = require('./subscriptionPlan.service');
const { getPublicSubscriptionSettings } = require('./subscriptionSettings.service');
const AppError = require('../utils/AppError');
const { parsePagination, buildPagination } = require('../utils/pagination');
const { PRODUCT_TYPES, POPUP_TEMPLATES } = require('../config/constants');
const { formatOptionLabel, parseWeightKg } = require('../utils/productOption');
const {
  productCategoryIds,
  categoryMembershipFilter,
  serializeProductCategories,
  PRODUCT_CATEGORY_ARRAY_EXPR,
} = require('../utils/productCategories');

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function accentInsensitivePattern(value) {
  const classes = {
    a: '[aá]',
    e: '[eé]',
    i: '[ií]',
    o: '[oó]',
    u: '[uúü]',
    n: '[nñ]',
    c: '[cç]',
  };
  return escapeRegex(String(value || '').trim()).replace(/[aeiounc]/gi, (char) => classes[char.toLowerCase()]);
}

function activeDateFilter(now = new Date()) {
  return {
    $and: [
      { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] },
      { $or: [{ endsAt: null }, { endsAt: { $gte: now } }] },
    ],
  };
}

// Fecha local de Argentina (YYYY-MM-DD) a la que corresponde el precio vigente.
function argentinaDateKey(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const read = (type) => parts.find((part) => part.type === type)?.value || '';
  return `${read('year')}-${read('month')}-${read('day')}`;
}

function publicImage(image) {
  if (!image || !image.url) return null;
  return {
    url: image.url,
    publicId: image.publicId,
    alt: image.alt,
    width: image.width,
    height: image.height,
  };
}

function publicVideo(video) {
  if (!video || !video.url) return null;
  return {
    url: video.url,
    publicId: video.publicId || '',
    alt: video.alt || '',
    format: video.format || '',
    duration: Number(video.duration) || 0,
  };
}

function effectiveOffer(product, now = new Date()) {
  if (product.offerPrice == null) return false;
  if (product.offerStartsAt && new Date(product.offerStartsAt) > now) return false;
  if (product.offerEndsAt && new Date(product.offerEndsAt) < now) return false;
  if (product.type !== PRODUCT_TYPES.UNIT) return false;
  return Number(product.offerPrice) > 0 && Number(product.offerPrice) < Number(product.price);
}

function serializeProductOptions(product) {
  const options = (product.options || [])
    .filter((option) => option && option.isActive !== false && Number(option.price) > 0)
    .map((option) => ({
      id: option._id ? option._id.toString() : String(option.id || ''),
      label: formatOptionLabel(option.label),
      price: Math.round(Number(option.price) || 0),
      stock: option.stock === null || option.stock === undefined ? null : Number(option.stock),
      sku: option.sku || '',
      weightKg: parseWeightKg(option.label),
      auto: false,
    }))
    .filter((option) => option.label && option.id);

  if (product.type === PRODUCT_TYPES.BULK && Number(product.pricePerKg) > 0) {
    const hasOneKg = options.some((option) => Math.abs(option.weightKg - 1) < 0.001);
    if (!hasOneKg) {
      options.push({
        id: 'auto-1kg',
        label: '1 kg',
        price: Math.round(Number(product.pricePerKg)),
        stock: null,
        sku: '',
        weightKg: 1,
        auto: true,
      });
    }
  }

  return options;
}

function serializeProduct(product, now = new Date()) {
  if (!product) return null;

  const categories = serializeProductCategories(product);
  const category = categories[0] || null;

  const brand = product.brand && product.brand._id
    ? {
        id: product.brand._id.toString(),
        name: product.brand.name,
        slug: product.brand.slug,
        logo: publicImage(product.brand.logo),
      }
    : product.brand
      ? { id: product.brand.toString() }
      : null;

  const tags = (product.tags || []).map((tag) =>
    tag && tag._id
      ? { id: tag._id.toString(), name: tag.name, slug: tag.slug, color: tag.color }
      : { id: String(tag) }
  );

  const images = (product.images || [])
    .map((image, index) => ({ ...publicImage(image), order: image.order ?? index, isPrimary: image.isPrimary }))
    .filter(Boolean)
    .sort((a, b) => a.order - b.order);

  const options = serializeProductOptions(product);
  const hasOptions = options.length > 0;
  const onOffer = hasOptions ? false : effectiveOffer(product, now);
  const basePrice = product.type === PRODUCT_TYPES.BULK ? product.pricePerKg : product.price;
  const optionPrice = hasOptions
    ? Math.min(...options.map((option) => Number(option.price) || 0))
    : 0;
  const price = product.type === PRODUCT_TYPES.BULK ? basePrice : hasOptions ? optionPrice : basePrice;
  const effectivePrice = onOffer ? product.offerPrice : price;
  const stock = product.type === PRODUCT_TYPES.BULK ? product.stockKg : product.stock;
  const inStock = hasOptions
    ? options.some((option) => (option.stock === null ? stock > 0 : option.stock > 0))
    : stock > 0;
  const derivedPricePerKg =
    Number(product.pricePerKg) > 0
      ? Number(product.pricePerKg)
      : Number(product.weightKg) > 0 && Number(product.price) > 0
        ? Math.round(Number(product.price) / Number(product.weightKg))
        : 0;

  return {
    id: product._id.toString(),
    name: product.name,
    slug: product.slug,
    shortDescription: product.shortDescription || '',
    description: product.description || '',
    type: product.type,
    species: product.species,
    stage: product.stage,
    breedSize: product.breedSize,
    category,
    categories,
    brand,
    tags,
    images,
    image: images.find((image) => image.isPrimary) || images[0] || null,
    price,
    offerPrice: onOffer ? product.offerPrice : null,
    onOffer,
    pricePerKg:
      product.type === PRODUCT_TYPES.BULK
        ? product.pricePerKg
        : product.saleByKg
          ? derivedPricePerKg
          : null,
    saleByKg: product.type === PRODUCT_TYPES.BULK || Boolean(product.saleByKg),
    effectivePrice,
    priceUpdatedDate: argentinaDateKey(now),
    stock,
    stockKg: product.stockKg || 0,
    inStock,
    options,
    hasOptions,
    priceFrom: hasOptions && product.type !== PRODUCT_TYPES.BULK,
    optionsCount: options.length,
    bulkMinKg: product.bulkMinKg,
    bulkStepKg: product.bulkStepKg,
    bulkMinAmount: product.bulkMinAmount,
    weightKg: product.weightKg || 0,
    sku: product.sku || '',
    isFeatured: Boolean(product.isFeatured),
    variantGroup: product.variantGroup || '',
    faqs: product.faqs || [],
    seo: product.seo || {},
  };
}

async function getCategoryDescendantIds(categoryId) {
  const children = await Category.find({ parent: categoryId, isActive: true }).select('_id').lean();
  const ids = children.map((child) => child._id);

  for (const child of children) {
    ids.push(...(await getCategoryDescendantIds(child._id)));
  }

  return ids;
}

async function resolveCategoryFilter(categorySlug) {
  if (!categorySlug) return null;
  const category = await Category.findOne({ slug: categorySlug, isActive: true }).select('_id').lean();
  if (!category) throw new AppError('La categoría no existe.', 404, 'CATEGORY_NOT_FOUND');
  const descendants = await getCategoryDescendantIds(category._id);
  return [category._id, ...descendants];
}

async function resolveReference(Model, slug, code) {
  if (!slug) return null;
  const document = await Model.findOne({ slug, isActive: true }).select('_id').lean();
  if (!document) throw new AppError('El filtro seleccionado no existe.', 404, code);
  return document._id;
}

function buildProductMatch(query, categoryIds, brandId, tagId) {
  const match = { status: 'activo', subscriptionOnly: { $ne: true } };
  const conditions = [];
  const search = String(query.search || '').trim();

  // Si el filtro es una categoría, incluimos productos que la tengan como
  // principal o como categoría secundaria (soporte multi-categoría).
  if (categoryIds) conditions.push(categoryMembershipFilter(categoryIds));
  if (brandId) match.brand = brandId;
  if (tagId) match.tags = tagId;

  if (['perro', 'gato', 'otros'].includes(query.species)) match.species = query.species;
  if (['cachorro', 'adulto', 'senior', 'todas'].includes(query.stage)) match.stage = query.stage;
  if (['pequeno', 'mediano', 'grande', 'todas'].includes(query.breedSize)) {
    match.breedSize = query.breedSize;
  }
  if (['unit', 'bulk'].includes(query.type)) match.type = query.type;
  if (query.featured === 'true') match.isFeatured = true;

  if (search) {
    const escaped = escapeRegex(search);
    conditions.push({
      $or: [
        { name: { $regex: escaped, $options: 'i' } },
        { shortDescription: { $regex: escaped, $options: 'i' } },
        { description: { $regex: escaped, $options: 'i' } },
        { sku: { $regex: escaped, $options: 'i' } },
      ],
    });
  }

  if (conditions.length) match.$and = conditions;
  return match;
}

function buildProductPipeline(match, query) {
  const now = new Date();
  const pipeline = [
    { $match: match },
    {
      $addFields: {
        effectivePrice: {
          $cond: [
            { $eq: ['$type', 'bulk'] },
            '$pricePerKg',
            {
              $cond: [
                {
                  $and: [
                    { $ne: ['$offerPrice', null] },
                    { $lt: ['$offerPrice', '$price'] },
                    { $gt: ['$offerPrice', 0] },
                    { $or: [{ $eq: ['$offerStartsAt', null] }, { $lte: ['$offerStartsAt', now] }] },
                    { $or: [{ $eq: ['$offerEndsAt', null] }, { $gte: ['$offerEndsAt', now] }] },
                  ],
                },
                '$offerPrice',
                '$price',
              ],
            },
          ],
        },
        availableStock: {
          $cond: [{ $eq: ['$type', 'bulk'] }, '$stockKg', '$stock'],
        },
        catalogRank: {
          $cond: [{ $gt: ['$catalogOrder', 0] }, '$catalogOrder', 999999],
        },
      },
    },
  ];

  const minPrice = Number(query.minPrice);
  const maxPrice = Number(query.maxPrice);
  const priceMatch = {};
  if (Number.isFinite(minPrice)) priceMatch.$gte = minPrice;
  if (Number.isFinite(maxPrice)) priceMatch.$lte = maxPrice;
  if (Object.keys(priceMatch).length) pipeline.push({ $match: { effectivePrice: priceMatch } });

  if (query.inStock === 'true') pipeline.push({ $match: { availableStock: { $gt: 0 } } });
  if (query.offers === 'true') {
    pipeline.push({
      $match: {
        type: 'unit',
        offerPrice: { $ne: null },
        price: { $gt: 0 },
        $expr: { $lt: ['$offerPrice', '$price'] },
        $or: [{ offerStartsAt: null }, { offerStartsAt: { $lte: now } }],
        $and: [{ $or: [{ offerEndsAt: null }, { offerEndsAt: { $gte: now } }] }],
      },
    });
  }

  const sortMap = {
    relevance: { isFeatured: -1, catalogRank: 1, order: 1, name: 1 },
    recent: { createdAt: -1 },
    'price-asc': { effectivePrice: 1, name: 1 },
    'price-desc': { effectivePrice: -1, name: 1 },
    name: { name: 1 },
    order: { catalogRank: 1, order: 1, name: 1 },
  };

  return { pipeline, sort: sortMap[query.sort] || sortMap.order };
}

async function listProducts(query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 24, maxLimit: 60 });
  const categoryIds = await resolveCategoryFilter(query.category);
  const brandId = await resolveReference(Brand, query.brand, 'BRAND_NOT_FOUND');
  const tagId = await resolveReference(Tag, query.tag, 'TAG_NOT_FOUND');
  const match = buildProductMatch(query, categoryIds, brandId, tagId);
  const { pipeline, sort } = buildProductPipeline(match, query);

  const [result] = await Product.aggregate([
    ...pipeline,
    { $sort: sort },
    {
      $facet: {
        items: [{ $skip: skip }, { $limit: limit }, { $project: { _id: 1 } }],
        total: [{ $count: 'count' }],
      },
    },
  ]);

  const ids = (result?.items || []).map((item) => item._id);
  const total = result?.total?.[0]?.count || 0;
  const documents = ids.length
    ? await Product.find({ _id: { $in: ids } })
        .populate('category', 'name slug')
        .populate('categories', 'name slug')
        .populate('brand', 'name slug logo')
        .populate('tags', 'name slug color')
        .lean()
    : [];

  const byId = new Map(documents.map((document) => [document._id.toString(), document]));
  const items = ids.map((id) => serializeProduct(byId.get(id.toString()))).filter(Boolean);

  return { items, pagination: buildPagination(total, page, limit) };
}

async function findFallbackRelatedProducts(product, limit = 4) {
  const found = [];
  const excludedIds = () => [product._id, ...found.map((item) => item._id)];

  const load = async (filter) => {
    if (found.length >= limit) return;

    const products = await Product.find(
      availableProductsFilter({
        ...filter,
        _id: { $nin: excludedIds() },
      })
    )
      .populate('category', 'name slug')
      .populate('categories', 'name slug')
      .populate('brand', 'name slug logo')
      .populate('tags', 'name slug color')
      .sort('-isFeatured -salesCount -stock createdAt')
      .limit(limit - found.length)
      .lean();

    found.push(...products);
  };

  const brandId = product.brand?._id || product.brand;
  const categoryIds = productCategoryIds(product);

  if (brandId) await load({ brand: brandId });
  if (found.length < limit && categoryIds.length) {
    await load(categoryMembershipFilter(categoryIds));
  }

  return found.slice(0, limit).map((item) => serializeProduct(item));
}

async function getProductBySlug(slug) {
  const product = await Product.findOne({
    slug,
    status: 'activo',
    subscriptionOnly: { $ne: true },
  })
    .populate('category', 'name slug parent')
    .populate('categories', 'name slug')
    .populate('brand', 'name slug logo')
    .populate('tags', 'name slug color')
    .populate({
      path: 'relatedProducts',
      match: { status: 'activo', subscriptionOnly: { $ne: true } },
    })
    .lean();

  if (!product) throw new AppError('El producto no existe.', 404, 'PRODUCT_NOT_FOUND');

  let related = (product.relatedProducts || []).map((item) => serializeProduct(item)).filter(Boolean);
  if (!related.length) {
    related = await findFallbackRelatedProducts(product);
  }
  let variants = [];

  if (product.variantGroup) {
    variants = (
      await Product.find({
        variantGroup: product.variantGroup,
        status: 'activo',
        subscriptionOnly: { $ne: true },
        _id: { $ne: product._id },
      })
        .populate('category', 'name slug')
        .populate('categories', 'name slug')
        .populate('brand', 'name slug logo')
        .lean()
    ).map((item) => serializeProduct(item));
  }

  let breadcrumbs = [];
  if (product.category) {
    const chain = [];
    let current = await Category.findById(product.category._id).select('name slug parent').lean();
    let depth = 0;
    while (current && depth < 10) {
      chain.unshift({ name: current.name, slug: current.slug });
      current = current.parent
        ? await Category.findById(current.parent).select('name slug parent').lean()
        : null;
      depth += 1;
    }
    breadcrumbs = chain;
  }

  return {
    product: serializeProduct(product),
    related,
    variants,
    breadcrumbs,
  };
}

async function getCategoryTree() {
  const [categories, counts] = await Promise.all([
    Category.find({ isActive: true }).sort('order name').lean(),
    Product.aggregate([
      { $match: { status: 'activo', subscriptionOnly: { $ne: true } } },
      { $project: { categories: PRODUCT_CATEGORY_ARRAY_EXPR } },
      { $unwind: '$categories' },
      { $group: { _id: '$categories', count: { $sum: 1 } } },
    ]),
  ]);

  const countMap = new Map(counts.map((row) => [String(row._id), row.count]));
  const nodes = new Map(
    categories.map((category) => [
      category._id.toString(),
      {
        id: category._id.toString(),
        name: category.name,
        slug: category.slug,
        parent: category.parent ? category.parent.toString() : null,
        description: category.description || '',
        image: publicImage(category.image),
        icon: category.icon || '',
        order: category.order || 0,
        showInMenu: category.showInMenu !== false,
        productCount: countMap.get(category._id.toString()) || 0,
        children: [],
      },
    ])
  );

  const roots = [];
  nodes.forEach((node) => {
    if (node.parent && nodes.has(node.parent)) nodes.get(node.parent).children.push(node);
    else roots.push(node);
  });

  // Las categorías vacías no se exponen en el menú ni en los filtros públicos:
  // sus páginas redirigen y no deben generar enlaces internos hacia URLs no indexables.
  const hasProducts = (node) => {
    node.children = node.children.filter(hasProducts);
    return (countMap.get(node.id) || 0) > 0 || node.children.length > 0;
  };

  return roots.filter(hasProducts);
}

async function getCategoryBySlug(slug) {
  const category = await Category.findOne({ slug, isActive: true }).lean();
  if (!category) throw new AppError('La categoría no existe.', 404, 'CATEGORY_NOT_FOUND');

  const children = await Category.find({ parent: category._id, isActive: true })
    .sort('order name')
    .lean();
  const descendantIds = [category._id, ...(await getCategoryDescendantIds(category._id))];
  const productCount = await Product.countDocuments({
    ...categoryMembershipFilter(descendantIds),
    status: 'activo',
    subscriptionOnly: { $ne: true },
  });

  let breadcrumbs = [];
  let current = category;
  let depth = 0;
  while (current && depth < 10) {
    breadcrumbs.unshift({ name: current.name, slug: current.slug });
    current = current.parent ? await Category.findById(current.parent).lean() : null;
    depth += 1;
  }

  return {
    category: {
      id: category._id.toString(),
      name: category.name,
      slug: category.slug,
      description: category.description || '',
      seoText: category.seoText || '',
      image: publicImage(category.image),
      seo: category.seo || {},
      productCount,
    },
    children: children.map((child) => ({
      id: child._id.toString(),
      name: child.name,
      slug: child.slug,
      image: publicImage(child.image),
    })),
    breadcrumbs,
  };
}

async function listBrands({ forHomeCarousel = false } = {}) {
  const filter = { isActive: true };
  if (forHomeCarousel) filter.hideInHomeCarousel = { $ne: true };
  const [brands, activeBrandIds] = await Promise.all([
    Brand.find(filter).sort('order name').lean(),
    forHomeCarousel
      ? Product.distinct('brand', {
          status: 'activo',
          subscriptionOnly: { $ne: true },
          brand: { $ne: null },
        })
      : Promise.resolve(null),
  ]);
  const allowedBrandIds = activeBrandIds
    ? new Set(activeBrandIds.map((id) => String(id)))
    : null;
  return brands
    .filter((brand) => !allowedBrandIds || allowedBrandIds.has(String(brand._id)))
    .map((brand) => ({
      id: brand._id.toString(),
      name: brand.name,
      slug: brand.slug,
      description: brand.description || '',
      logo: publicImage(brand.logo),
      website: brand.website || '',
      hideInHomeCarousel: Boolean(brand.hideInHomeCarousel),
    }));
}

async function getBrandBySlug(slug) {
  const brand = await Brand.findOne({ slug, isActive: true }).lean();
  if (!brand) throw new AppError('La marca no existe.', 404, 'BRAND_NOT_FOUND');
  const productCount = await Product.countDocuments({
    brand: brand._id,
    status: 'activo',
    subscriptionOnly: { $ne: true },
  });
  return {
    id: brand._id.toString(),
    name: brand.name,
    slug: brand.slug,
    description: brand.description || '',
    logo: publicImage(brand.logo),
    website: brand.website || '',
    productCount,
    seo: brand.seo || {},
  };
}

async function listBanners(position) {
  const filter = { isActive: true, ...activeDateFilter() };
  if (position) filter.position = position;
  const banners = await Banner.find(filter).sort('order createdAt').lean();
  return banners.map((banner) => ({
    id: banner._id.toString(),
    name: banner.name,
    position: banner.position,
    template: banner.template || 'onda',
    title: banner.title || '',
    titleHighlight: banner.titleHighlight || '',
    subtitle: banner.subtitle || '',
    text: banner.text || '',
    badgeText: banner.badgeText || '',
    highlights: (banner.highlights || []).slice(0, 3).map((item) => ({
      title: item?.title || '',
      text: item?.text || '',
    })),
    imageDesktop: publicImage(banner.imageDesktop),
    imageMobile: publicImage(banner.imageMobile),
    videoDesktop: publicVideo(banner.videoDesktop),
    videoMobile: publicVideo(banner.videoMobile),
    titleEffect: banner.titleEffect || 'none',
    maskBackdrop: banner.maskBackdrop || 'video',
    maskBackdropOpacity: Number(banner.maskBackdropOpacity ?? 100),
    maskBackdropBlur: Number(banner.maskBackdropBlur ?? 24),
    maskBackdropFit: banner.maskBackdropFit || 'cover',
    maskBackdropColor: banner.maskBackdropColor || '#111111',
    maskGradientFrom: banner.maskGradientFrom || '#1f2937',
    maskGradientTo: banner.maskGradientTo || '#000000',
    maskGradientAngle: Number(banner.maskGradientAngle ?? 180),
    maskOverlayOpacity: Number(banner.maskOverlayOpacity ?? 25),
    maskMediaOpacity: Number(banner.maskMediaOpacity ?? 100),
    maskOutlineEnabled: banner.maskOutlineEnabled !== false,
    maskOutlineColor: banner.maskOutlineColor || '#ffffff',
    maskOutlineWidth: Number(banner.maskOutlineWidth ?? 8),
    darkOverlay: banner.darkOverlay !== false,
    buttonText: banner.buttonText || '',
    buttonColor: banner.buttonColor || '',
    link: banner.link || '',
    rotationSeconds: banner.rotationSeconds || 2,
    isDismissible: banner.isDismissible !== false,
    popupFrequencyDays: banner.popupFrequencyDays ?? 7,
    popupTemplate: POPUP_TEMPLATES.includes(banner.popupTemplate) ? banner.popupTemplate : 'club',
    popupOffer: banner.popupOffer || '',
    popupOfferNote: banner.popupOfferNote || '',
  }));
}

function availableProductsFilter(extra = {}) {
  return {
    status: 'activo',
    subscriptionOnly: { $ne: true },
    $and: [
      {
        $or: [
          { type: 'unit', price: { $gt: 0 }, stock: { $gt: 0 } },
          { type: 'bulk', pricePerKg: { $gt: 0 }, stockKg: { $gt: 0 } },
        ],
      },
    ],
    ...extra,
  };
}

async function findHomeProducts(filter, { limit = 8, sort = 'order name', now = new Date() } = {}) {
  const products = await Product.find({ ...filter, subscriptionOnly: { $ne: true } })
    .populate('category', 'name slug')
    .populate('categories', 'name slug')
    .populate('brand', 'name slug logo')
    .populate('tags', 'name slug color')
    .sort(sort)
    .limit(limit)
    .lean();
  return products.map((product) => serializeProduct(product, now));
}

async function findOrderedHomeProducts(
  filter,
  { limit = 8, orderField, tieSort = { order: 1, name: 1 }, now = new Date() } = {}
) {
  const ranked = await Product.aggregate([
    { $match: { ...filter, subscriptionOnly: { $ne: true } } },
    {
      $addFields: {
        manualRank: {
          $cond: [{ $gt: [`$${orderField}`, 0] }, `$${orderField}`, 999999],
        },
      },
    },
    { $sort: { manualRank: 1, ...tieSort } },
    { $limit: limit },
    { $project: { _id: 1 } },
  ]);

  const ids = ranked.map((item) => item._id);
  if (!ids.length) return [];

  const documents = await Product.find({ _id: { $in: ids } })
    .populate('category', 'name slug')
    .populate('categories', 'name slug')
    .populate('brand', 'name slug logo')
    .populate('tags', 'name slug color')
    .lean();
  const byId = new Map(documents.map((document) => [document._id.toString(), document]));
  return ids
    .map((id) => byId.get(id.toString()))
    .filter(Boolean)
    .map((product) => serializeProduct(product, now));
}

function collectCategoryIds(category) {
  return [
    category.id,
    ...(category.children || []).flatMap((child) => collectCategoryIds(child)),
  ];
}

async function getCategoryPreviewImages(categories) {
  const categoryIds = new Map(
    categories.map((category) => [category.id, collectCategoryIds(category)])
  );
  const ids = [...new Set([...categoryIds.values()].flat())]
    .filter((id) => mongoose.isValidObjectId(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  if (!ids.length) return new Map();

  const rows = await Product.aggregate([
    {
      $match: {
        status: 'activo',
        subscriptionOnly: { $ne: true },
        'images.0': { $exists: true },
        ...categoryMembershipFilter(ids),
      },
    },
    { $sort: { isFeatured: -1, stock: -1, createdAt: -1 } },
    { $project: { categories: PRODUCT_CATEGORY_ARRAY_EXPR, images: 1 } },
    { $unwind: '$categories' },
    { $match: { categories: { $in: ids } } },
    { $group: { _id: '$categories', images: { $first: '$images' } } },
  ]);

  const imageByCategory = new Map(
    rows
      .map((row) => {
        const images = row.images || [];
        const image = images.find((item) => item.isPrimary) || images[0];
        return [row._id.toString(), publicImage(image)];
      })
      .filter(([, image]) => Boolean(image))
  );

  return new Map(
    categories
      .map((category) => {
        const image = categoryIds
          .get(category.id)
          .map((id) => imageByCategory.get(id))
          .find(Boolean);
        return [category.id, image || null];
      })
      .filter(([, image]) => Boolean(image))
  );
}

async function getHome() {
  const now = new Date();
  const [sections, banners, settings, categoryTree] = await Promise.all([
    HomeSection.find({ isActive: true, status: 'publicado' }).sort('order').lean(),
    listBanners(),
    SiteSettings.findOne({ key: 'site' }).lean(),
    getCategoryTree(),
  ]);

  const heroBanners = banners.filter((banner) => banner.position === 'hero');
  const flatCategories = [];
  const walk = (items) => {
    items.forEach((item) => {
      flatCategories.push(item);
      walk(item.children || []);
    });
  };
  walk(categoryTree);
  const categoryBySlug = new Map(flatCategories.map((category) => [category.slug, category]));

  const data = await Promise.all(
    sections.map(async (section) => {
      const content = section.content || {};
      const item = {
        id: section._id.toString(),
        name: section.name,
        type: section.type,
        order: section.order,
        content,
        data: null,
      };

    if (section.type === 'hero') {
      item.data = {
        banners: heroBanners,
        fallback: content,
      };
    }

    if (section.type === 'featuredCategories') {
      const limit = Math.min(Number(content.limit) || 8, 12);
      const seen = new Set();
      let categories = [];

      for (const slug of content.categorySlugs || []) {
        const category = categoryBySlug.get(slug);
        if (!category || seen.has(category.id)) continue;
        seen.add(category.id);
        categories.push(category);
        if (categories.length >= limit) break;
      }

      // Completa con categorías con productos si alguna de las configuradas
      // quedó vacía, para no enlazar páginas que redirigen.
      if (categories.length < limit) {
        const fallback = flatCategories
          .filter(
            (category) =>
              category.showInMenu !== false &&
              !seen.has(category.id) &&
              (category.productCount > 0 || (category.children || []).length > 0)
          )
          .sort(
            (a, b) =>
              b.productCount - a.productCount ||
              (a.order || 0) - (b.order || 0) ||
              a.name.localeCompare(b.name, 'es')
          );
        for (const category of fallback) {
          if (categories.length >= limit) break;
          if (seen.has(category.id)) continue;
          seen.add(category.id);
          categories.push(category);
        }
      }

      const categoriesWithoutImage = categories.filter((category) => !category.image?.url);
      if (categoriesWithoutImage.length) {
        const previewImages = await getCategoryPreviewImages(categoriesWithoutImage);
        categories = categories.map((category) => ({
          ...category,
          image: category.image || previewImages.get(category.id) || null,
        }));
      }

      item.data = { categories };
    }

    if (section.type === 'subscriptionPlans') {
      const limit = Math.min(Number(content.limit) || 4, 8);
      const [plans, subscriptionSettings] = await Promise.all([
        listPlans(),
        getPublicSubscriptionSettings(),
      ]);
      item.data = {
        plans: plans.map(publicPlan).slice(0, limit),
        settings: subscriptionSettings,
      };
    }

    if (section.type === 'subscriptionSpotlight') {
      const subscriptionSettings = await getPublicSubscriptionSettings();
      item.data = { settings: subscriptionSettings };
    }

    if (section.type === 'featuredProducts') {
      const limit = Math.min(Number(content.limit) || 8, 24);
      let products = await findOrderedHomeProducts(availableProductsFilter({ isFeatured: true }), {
        limit,
        orderField: 'featuredOrder',
        tieSort: { order: 1, name: 1 },
        now,
      });
      if (!products.length) {
        products = await findHomeProducts(
          availableProductsFilter({ 'images.0': { $exists: true } }),
          { limit, sort: '-stock name', now }
        );
      }

      if (!products.length) {
        products = await findHomeProducts(availableProductsFilter(), {
          limit,
          sort: '-stock name',
          now,
        });
      }

      item.data = { products };
    }

    if (section.type === 'offers') {
      item.data = {
        products: await findOrderedHomeProducts(
          {
            status: 'activo',
            type: 'unit',
            offerPrice: { $ne: null },
            price: { $gt: 0 },
            stock: { $gt: 0 },
            $expr: { $lt: ['$offerPrice', '$price'] },
            $and: [
              { $or: [{ offerStartsAt: null }, { offerStartsAt: { $lte: now } }] },
              { $or: [{ offerEndsAt: null }, { offerEndsAt: { $gte: now } }] },
            ],
          },
          {
            limit: Math.min(Number(content.limit) || 8, 24),
            orderField: 'offersOrder',
            tieSort: { order: 1, name: 1 },
            now,
          }
        ),
      };
    }

    if (section.type === 'newProducts') {
      item.data = {
        products: await findOrderedHomeProducts(availableProductsFilter(), {
          limit: Math.min(Number(content.limit) || 8, 24),
          orderField: 'newOrder',
          tieSort: { createdAt: -1, name: 1 },
          now,
        }),
      };
    }

    if (section.type === 'brands') {
      item.data = { brands: await listBrands({ forHomeCarousel: true }) };
    }

    if (section.type === 'midBanner') {
      item.data = {
        banners: banners.filter((banner) => banner.position === (content.bannerPosition || 'listing')),
      };
    }

    if (section.type === 'faqs') {
      item.data = {
        faqs: await Faq.find({ isActive: true })
          .sort('category order')
          .limit(Math.min(Number(content.limit) || 6, 20))
          .lean(),
      };
    }

    if (section.type === 'map') {
      item.data = { business: settings?.business || null };
    }

      return item;
    })
  );

  return {
    sections: data,
    banners,
    categories: categoryTree,
  };
}

async function getPageBySlug(slug) {
  const page = await Page.findOne({ slug, status: 'publicado' }).lean();
  if (!page) throw new AppError('La página no existe.', 404, 'PAGE_NOT_FOUND');
  return {
    id: page._id.toString(),
    title: page.title,
    slug: page.slug,
    excerpt: page.excerpt || '',
    content: page.content || '',
    coverImage: publicImage(page.coverImage),
    template: page.template,
    publishedAt: page.publishedAt,
    seo: page.seo || {},
  };
}

async function listPosts(query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 12, maxLimit: 30 });
  const filter = { status: 'publicado' };
  const category = String(query.category || '').trim();
  const tag = String(query.tag || '').trim();
  const search = String(query.search || query.q || '').trim();

  if (category) {
    filter.categories = { $regex: `^${accentInsensitivePattern(category)}$`, $options: 'i' };
  }
  if (tag) filter.tags = { $regex: `^${accentInsensitivePattern(tag)}$`, $options: 'i' };
  const terms = search.split(/\s+/).filter(Boolean).slice(0, 6);
  if (terms.length) {
    filter.$and = terms.map((term) => {
      const pattern = accentInsensitivePattern(term);
      return {
        $or: [
          { title: { $regex: pattern, $options: 'i' } },
          { excerpt: { $regex: pattern, $options: 'i' } },
          { content: { $regex: pattern, $options: 'i' } },
          { categories: { $regex: pattern, $options: 'i' } },
          { tags: { $regex: pattern, $options: 'i' } },
        ],
      };
    });
  }

  const [items, total, facetPosts] = await Promise.all([
    Post.find(filter)
      .select('-content -draftContent')
      .populate('author', 'name')
      .sort('-publishedAt -createdAt')
      .skip(skip)
      .limit(limit)
      .lean(),
    Post.countDocuments(filter),
    Post.find({ status: 'publicado' }).select('categories tags').lean(),
  ]);

  const categoryCounts = new Map();
  const tagCounts = new Map();
  facetPosts.forEach((post) => {
    (post.categories || []).forEach((name) => {
      const clean = String(name || '').trim();
      if (clean) categoryCounts.set(clean, (categoryCounts.get(clean) || 0) + 1);
    });
    (post.tags || []).forEach((name) => {
      const clean = String(name || '').trim();
      if (clean) tagCounts.set(clean, (tagCounts.get(clean) || 0) + 1);
    });
  });

  return {
    items: items.map((post) => ({
      id: post._id.toString(),
      title: post.title,
      slug: post.slug,
      excerpt: post.excerpt || '',
      coverImage: publicImage(post.coverImage),
      categories: post.categories || [],
      tags: post.tags || [],
      author: post.author?.name || '',
      publishedAt: post.publishedAt,
      readingMinutes: post.readingMinutes || 0,
    })),
    facets: {
      total: facetPosts.length,
      categories: [...categoryCounts.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'es')),
      tags: [...tagCounts.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'es')),
    },
    pagination: buildPagination(total, page, limit),
  };
}

async function getPostBySlug(slug) {
  const post = await Post.findOne({ slug, status: 'publicado' })
    .populate('author', 'name')
    .lean();
  if (!post) throw new AppError('El artículo no existe.', 404, 'POST_NOT_FOUND');

  const categoryList = post.categories || [];
  const baseRelatedFilter = {
    status: 'publicado',
    slug: { $ne: slug },
    'seo.noindex': { $ne: true },
  };
  let related = await Post.find({
    ...baseRelatedFilter,
    ...(categoryList.length ? { categories: { $in: categoryList } } : {}),
  })
    .select('-content -draftContent')
    .sort('-publishedAt')
    .limit(3)
    .lean();

  if (related.length < 3) {
    const excludeIds = [post._id, ...related.map((item) => item._id)];
    const fallback = await Post.find({
      ...baseRelatedFilter,
      _id: { $nin: excludeIds },
    })
      .select('-content -draftContent')
      .sort('-publishedAt')
      .limit(3 - related.length)
      .lean();
    related = [...related, ...fallback];
  }

  return {
    post: {
      id: post._id.toString(),
      title: post.title,
      slug: post.slug,
      excerpt: post.excerpt || '',
      content: post.content || '',
      coverImage: publicImage(post.coverImage),
      categories: post.categories || [],
      tags: post.tags || [],
      author: post.author?.name || '',
      publishedAt: post.publishedAt,
      updatedAt: post.updatedAt || null,
      readingMinutes: post.readingMinutes || 0,
      seo: post.seo || {},
    },
    related: related.map((item) => ({
      id: item._id.toString(),
      title: item.title,
      slug: item.slug,
      excerpt: item.excerpt || '',
      coverImage: publicImage(item.coverImage),
      categories: item.categories || [],
      publishedAt: item.publishedAt,
      readingMinutes: item.readingMinutes || 0,
    })),
  };
}

async function listFaqs() {
  const faqs = await Faq.find({ isActive: true }).sort('category order').lean();
  const groups = new Map();
  faqs.forEach((faq) => {
    const category = faq.category || 'General';
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push({
      id: faq._id.toString(),
      question: faq.question,
      answer: faq.answer,
      category,
    });
  });
  return [...groups.entries()].map(([category, items]) => ({ category, items }));
}

async function search(query) {
  const term = String(query.q || '').trim();
  if (term.length < 2) return { products: [], posts: [], pages: [] };

  const [products, posts, pages] = await Promise.all([
    Product.find({
      status: 'activo',
      subscriptionOnly: { $ne: true },
      $or: [
        { name: { $regex: escapeRegex(term), $options: 'i' } },
        { shortDescription: { $regex: escapeRegex(term), $options: 'i' } },
      ],
    })
      .populate('category', 'name slug')
      .populate('categories', 'name slug')
      .populate('brand', 'name slug logo')
      .limit(8)
      .lean(),
    Post.find({
      status: 'publicado',
      $or: [
        { title: { $regex: escapeRegex(term), $options: 'i' } },
        { excerpt: { $regex: escapeRegex(term), $options: 'i' } },
      ],
    })
      .select('title slug excerpt coverImage publishedAt')
      .limit(5)
      .lean(),
    Page.find({
      status: 'publicado',
      title: { $regex: escapeRegex(term), $options: 'i' },
    })
      .select('title slug excerpt')
      .limit(5)
      .lean(),
  ]);

  return {
    products: products.map((product) => serializeProduct(product)),
    posts: posts.map((post) => ({
      title: post.title,
      slug: post.slug,
      excerpt: post.excerpt || '',
      coverImage: publicImage(post.coverImage),
      publishedAt: post.publishedAt,
    })),
    pages: pages.map((page) => ({ title: page.title, slug: page.slug, excerpt: page.excerpt || '' })),
  };
}

async function getMissingContentPaths() {
  const [categories, categoryCounts, brands, activeBrandIds] = await Promise.all([
    Category.find({ isActive: true }).select('_id slug parent').lean(),
    Product.aggregate([
      { $match: { status: 'activo', subscriptionOnly: { $ne: true } } },
      { $project: { categories: PRODUCT_CATEGORY_ARRAY_EXPR } },
      { $unwind: '$categories' },
      { $group: { _id: '$categories', count: { $sum: 1 } } },
    ]),
    Brand.find({ isActive: true }).select('_id slug').lean(),
    Product.distinct('brand', {
      status: 'activo',
      subscriptionOnly: { $ne: true },
      brand: { $ne: null },
    }),
  ]);

  const countByCategory = new Map(categoryCounts.map((row) => [String(row._id), row.count]));
  const childrenByParent = new Map();
  for (const category of categories) {
    if (!category.parent) continue;
    const parentId = String(category.parent);
    if (!childrenByParent.has(parentId)) childrenByParent.set(parentId, []);
    childrenByParent.get(parentId).push(category);
  }
  const memo = new Map();
  const hasProducts = (category) => {
    const id = String(category._id);
    if (memo.has(id)) return memo.get(id);
    memo.set(id, false);
    const result =
      (countByCategory.get(id) || 0) > 0 ||
      (childrenByParent.get(id) || []).some(hasProducts);
    memo.set(id, result);
    return result;
  };

  const brandIds = new Set(activeBrandIds.map((id) => String(id)));
  return {
    emptyCategorySlugs: categories.filter((category) => !hasProducts(category)).map((category) => category.slug),
    emptyBrandSlugs: brands
      .filter((brand) => !brandIds.has(String(brand._id)))
      .map((brand) => brand.slug),
  };
}

async function listRedirects() {
  const [redirects, { emptyCategorySlugs, emptyBrandSlugs }] = await Promise.all([
    Redirect.find({ isActive: true }).select('from to statusCode').lean(),
    getMissingContentPaths(),
  ]);
  const items = redirects.map((redirect) => ({
    from: redirect.from,
    to: redirect.to,
    statusCode: redirect.statusCode,
  }));
  const seen = new Set(items.map((item) => item.from));
  const addEmptyRedirect = (from) => {
    if (seen.has(from)) return;
    seen.add(from);
    items.push({ from, to: '/productos', statusCode: 301 });
  };
  for (const slug of emptyCategorySlugs) addEmptyRedirect(`/${slug}`);
  for (const slug of emptyBrandSlugs) addEmptyRedirect(`/marca/${slug}`);
  return items;
}

async function getSitemapData() {
  const [products, categories, pages, posts, brands, plans, productBrandIds, categoryCounts] =
    await Promise.all([
      Product.find({
        status: 'activo',
        subscriptionOnly: { $ne: true },
        'seo.noindex': { $ne: true },
      })
        .select('slug updatedAt images')
        .lean(),
      Category.find({ isActive: true, 'seo.noindex': { $ne: true } })
        .select('slug updatedAt image parent')
        .lean(),
      Page.find({ status: 'publicado', 'seo.noindex': { $ne: true } })
        .select('slug updatedAt coverImage')
        .lean(),
      Post.find({ status: 'publicado', 'seo.noindex': { $ne: true } })
        .select('slug updatedAt coverImage')
        .lean(),
      Brand.find({ isActive: true, 'seo.noindex': { $ne: true } })
        .select('slug updatedAt logo')
        .lean(),
      SubscriptionPlan.find({
        isActive: true,
        isCustom: { $ne: true },
        'seo.noindex': { $ne: true },
      })
        .select('slug updatedAt')
        .lean(),
      Product.distinct('brand', {
        status: 'activo',
        subscriptionOnly: { $ne: true },
        brand: { $ne: null },
      }),
      Product.aggregate([
        { $match: { status: 'activo', subscriptionOnly: { $ne: true } } },
        { $project: { categories: PRODUCT_CATEGORY_ARRAY_EXPR } },
        { $unwind: '$categories' },
        { $group: { _id: '$categories', count: { $sum: 1 } } },
      ]),
    ]);

  const imageUrls = (list = []) =>
    (list || [])
      .map((image) => (image && image.url ? image.url : ''))
      .filter(Boolean);
  const brandIds = new Set(productBrandIds.map((id) => String(id)));
  const countByCategory = new Map(categoryCounts.map((row) => [String(row._id), row.count]));
  const childrenByParent = new Map();
  for (const category of categories) {
    const parentId = category.parent ? String(category.parent) : '';
    if (!parentId) continue;
    if (!childrenByParent.has(parentId)) childrenByParent.set(parentId, []);
    childrenByParent.get(parentId).push(category);
  }
  const hasProducts = (category, visited = new Set()) => {
    const id = String(category._id);
    if (visited.has(id)) return false;
    visited.add(id);
    if ((countByCategory.get(id) || 0) > 0) return true;
    return (childrenByParent.get(id) || []).some((child) => hasProducts(child, visited));
  };

  return {
    products: products.map((item) => ({
      slug: item.slug,
      updatedAt: item.updatedAt,
      images: imageUrls(item.images),
    })),
    categories: categories
      .filter((item) => hasProducts(item))
      .map((item) => ({
        slug: item.slug,
        updatedAt: item.updatedAt,
        images: imageUrls([item.image]),
      })),
    pages: pages.map((item) => ({
      slug: item.slug,
      updatedAt: item.updatedAt,
      images: imageUrls([item.coverImage]),
    })),
    posts: posts.map((item) => ({
      slug: item.slug,
      updatedAt: item.updatedAt,
      images: imageUrls([item.coverImage]),
    })),
    brands: brands
      .filter((item) => brandIds.has(String(item._id)))
      .map((item) => ({
        slug: item.slug,
        updatedAt: item.updatedAt,
        images: imageUrls([item.logo]),
      })),
    plans: plans.map((item) => ({
      slug: item.slug,
      updatedAt: item.updatedAt,
    })),
  };
}

module.exports = {
  listProducts,
  getProductBySlug,
  getCategoryTree,
  getCategoryBySlug,
  listBrands,
  getBrandBySlug,
  listBanners,
  getHome,
  getPageBySlug,
  listPosts,
  getPostBySlug,
  listFaqs,
  search,
  getSitemapData,
  listRedirects,
  serializeProduct,
  argentinaDateKey,
  publicImage,
};
