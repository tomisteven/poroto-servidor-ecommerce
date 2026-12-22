const mongoose = require('mongoose');
const Product = require('../models/Product');
const Category = require('../models/Category');
const Brand = require('../models/Brand');
const Tag = require('../models/Tag');
const MediaAsset = require('../models/MediaAsset');
const AppError = require('../utils/AppError');
const cleanHtml = require('../utils/sanitizeHtml');
const { uniqueSlug } = require('../utils/slug');
const { parsePagination, buildPagination } = require('../utils/pagination');
const { resolveImages } = require('./media.service');
const { revalidate } = require('./revalidate.service');
const { PRODUCT_TYPES, PRODUCT_STATUS } = require('../config/constants');
const { formatOptionLabel } = require('../utils/productOption');
const {
  productCategoryIds,
  normalizeCategorySelection,
  categoryMembershipFilter,
  serializeProductCategories,
} = require('../utils/productCategories');

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function serializeProduct(document) {
  const result = {
    ...document,
    id: document._id.toString(),
  };

  delete result._id;

  const categories = serializeProductCategories(document);
  result.categories = categories;
  result.category = categories[0] || null;

  result.brand =
    document.brand && document.brand._id
      ? {
          id: document.brand._id.toString(),
          name: document.brand.name,
          slug: document.brand.slug,
        }
      : null;

  result.tags = (document.tags || []).map((tag) => {
    if (tag && tag._id) {
      return {
        id: tag._id.toString(),
        name: tag.name,
        slug: tag.slug,
        color: tag.color,
      };
    }

    return { id: String(tag) };
  });

  result.images = (document.images || []).map((image) => ({
    ...image,
    id: image._id ? image._id.toString() : image.publicId,
  }));

  result.relatedProducts = (document.relatedProducts || []).map((id) => String(id));

  if (Array.isArray(document.options) && document.options.length) {
    result.options = document.options.map((option) => ({
      ...option,
      label: formatOptionLabel(option.label),
    }));
  }

  return result;
}

function buildFilter(query = {}) {
  const filter = {};
  const conditions = [];
  const search = String(query.search || '').trim();

  if (search) {
    const escaped = escapeRegex(search);
    conditions.push({
      $or: [
        { name: { $regex: escaped, $options: 'i' } },
        { shortDescription: { $regex: escaped, $options: 'i' } },
        { sku: { $regex: escaped, $options: 'i' } },
      ],
    });
  }

  if (query.status && PRODUCT_STATUS.includes(query.status)) filter.status = query.status;
  if (query.type && Object.values(PRODUCT_TYPES).includes(query.type)) filter.type = query.type;
  if (query.category) conditions.push(categoryMembershipFilter([query.category]));
  if (query.brand) filter.brand = query.brand;
  if (query.tag) filter.tags = query.tag;
  if (query.featured === 'true') filter.isFeatured = true;
  if (query.subscriptionOnly === 'true') filter.subscriptionOnly = true;
  if (query.subscriptionOnly === 'false') filter.subscriptionOnly = { $ne: true };

  if (query.lowStock === 'true') {
    filter.status = { $ne: 'archivado' };
    conditions.push({
      $or: [
        {
          type: PRODUCT_TYPES.UNIT,
          $expr: { $lte: ['$stock', '$minStock'] },
        },
        {
          type: PRODUCT_TYPES.BULK,
          $expr: { $lte: ['$stockKg', '$minStockKg'] },
        },
      ],
    });
  }

  if (query.content && ['missing-image', 'missing-description', 'missing-both', 'missing-any'].includes(query.content)) {
    const missingImage = { 'images.0': { $exists: false } };
    const missingDescription = {
      $expr: {
        $or: [
          { $eq: [{ $trim: { input: { $ifNull: ['$description', ''] } } }, ''] },
          { $eq: [{ $trim: { input: { $ifNull: ['$shortDescription', ''] } } }, ''] },
        ],
      },
    };

    if (query.content === 'missing-image') conditions.push(missingImage);
    if (query.content === 'missing-description') conditions.push(missingDescription);
    if (query.content === 'missing-both') {
      conditions.push({ $and: [missingImage, missingDescription] });
    }
    if (query.content === 'missing-any') {
      conditions.push({ $or: [missingImage, missingDescription] });
    }
  }

  if (conditions.length > 0) filter.$and = conditions;

  return filter;
}

function buildSort(query = {}) {
  const sortMap = {
    name: { name: 1 },
    '-name': { name: -1 },
    recent: { createdAt: -1 },
    oldest: { createdAt: 1 },
    order: { order: 1, name: 1 },
  };

  return sortMap[query.sort] || sortMap.order;
}

async function listProducts(query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 20, maxLimit: 100 });
  const filter = buildFilter(query);

  const [items, total] = await Promise.all([
    Product.find(filter)
      .populate('category', 'name slug')
      .populate('categories', 'name slug')
      .populate('brand', 'name slug')
      .populate('tags', 'name slug color')
      .sort(buildSort(query))
      .skip(skip)
      .limit(limit)
      .lean(),
    Product.countDocuments(filter),
  ]);

  return {
    items: items.map(serializeProduct),
    pagination: buildPagination(total, page, limit),
  };
}

async function getProduct(id) {
  const product = await Product.findById(id)
    .populate('category', 'name slug')
    .populate('categories', 'name slug')
    .populate('brand', 'name slug')
    .populate('tags', 'name slug color')
    .lean();

  if (!product) throw new AppError('El producto no existe.', 404, 'PRODUCT_NOT_FOUND');
  return serializeProduct(product);
}

function normalizeProductOptions(options = []) {
  return (options || [])
    .map((option) => {
      const id = option.id || option._id;
      const normalized = {
        label: formatOptionLabel(option.label),
        price: Math.max(Number(option.price) || 0, 0),
        cost:
          option.cost === '' || option.cost === null || option.cost === undefined
            ? null
            : Math.max(Number(option.cost) || 0, 0),
        stock:
          option.stock === '' || option.stock === null || option.stock === undefined
            ? null
            : Math.max(Number(option.stock) || 0, 0),
        sku: String(option.sku || '').trim(),
        isActive: option.isActive !== false,
      };
      if (id && /^[a-f0-9]{24}$/i.test(String(id))) normalized._id = id;
      return normalized;
    })
    .filter((option) => option.label);
}

async function prepareProductData(data, existing = null) {
  const prepared = { ...data };
  const categoryIds = normalizeCategorySelection(data.categories, data.category);

  if (categoryIds.length) {
    const existingCategories = await Category.find({ _id: { $in: categoryIds } })
      .select('_id')
      .lean();
    if (existingCategories.length !== categoryIds.length) {
      throw new AppError(
        'Alguna de las categorías seleccionadas no existe.',
        422,
        'INVALID_CATEGORY'
      );
    }
  }

  prepared.categories = categoryIds;
  prepared.category = categoryIds[0] || null;
  prepared.description = cleanHtml(data.description);
  prepared.shortDescription = String(data.shortDescription || '').trim();
  prepared.tags = [...new Set((data.tags || []).map((tag) => String(tag)))];
  prepared.relatedProducts = [...new Set((data.relatedProducts || []).map((id) => String(id)))].filter(
    (id) => !existing || id !== existing._id.toString()
  );
  prepared.images = await resolveImages(data.images || []);

  if (Array.isArray(data.options)) {
    prepared.options = normalizeProductOptions(data.options);
  }

  if (data.slug) {
    prepared.slug = await uniqueSlug(Product, data.slug, existing?._id);
  } else if (!existing) {
    prepared.slug = await uniqueSlug(Product, data.name);
  } else {
    delete prepared.slug;
  }

  if (data.type === PRODUCT_TYPES.BULK) {
    prepared.price = undefined;
    prepared.offerPrice = null;
    prepared.offerStartsAt = null;
    prepared.offerEndsAt = null;
  } else {
    if (!data.saleByKg) prepared.pricePerKg = undefined;
    if (
      (prepared.price === undefined || prepared.price === null || Number(prepared.price) <= 0) &&
      prepared.options?.length
    ) {
      prepared.price = Math.min(...prepared.options.map((option) => option.price));
    }
  }

  return prepared;
}

async function createProduct(data) {
  const prepared = await prepareProductData(data);
  const product = await Product.create(prepared);
  await revalidate(
    ['products', 'home', 'subscriptions', 'sitemap', `product-${product.slug}`],
    ['/', '/productos', '/sitemap.xml', `/producto/${product.slug}`]
  );

  return getProduct(product._id);
}

async function updateProduct(id, data) {
  const product = await Product.findById(id);
  if (!product) throw new AppError('El producto no existe.', 404, 'PRODUCT_NOT_FOUND');

  const previousSlug = product.slug;
  const previousCategoryIds = productCategoryIds(product);
  const previousBrand = product.brand;

  const prepared = await prepareProductData(data, product);
  product.set(prepared);
  await product.save();

  const tags = [
    'products',
    'home',
    'subscriptions',
    'sitemap',
    `product-${product.slug}`,
  ];
  const paths = ['/', '/productos', '/sitemap.xml', `/producto/${product.slug}`];

  if (previousSlug && previousSlug !== product.slug) {
    tags.push(`product-${previousSlug}`);
    paths.push(`/producto/${previousSlug}`);
  }

  const categoryIds = [
    ...new Set([...previousCategoryIds, ...productCategoryIds(product)]),
  ];
  const brandIds = [...new Set([previousBrand, product.brand].filter(Boolean).map(String))];
  if (categoryIds.length || brandIds.length) {
    const [categories, brands] = await Promise.all([
      categoryIds.length
        ? Category.find({ _id: { $in: categoryIds } }).select('slug').lean()
        : [],
      brandIds.length ? Brand.find({ _id: { $in: brandIds } }).select('slug').lean() : [],
    ]);
    categories.forEach((category) => {
      if (category.slug) paths.push(`/${category.slug}`);
    });
    brands.forEach((brand) => {
      if (brand.slug) paths.push(`/marca/${brand.slug}`);
    });
  }

  await revalidate([...new Set(tags)], [...new Set(paths)]);

  return getProduct(product._id);
}

async function updateStock(id, data) {
  const product = await Product.findById(id);
  if (!product) throw new AppError('El producto no existe.', 404, 'PRODUCT_NOT_FOUND');

  if (data.stock !== undefined) product.stock = data.stock;
  if (data.stockKg !== undefined) product.stockKg = data.stockKg;
  await product.save();
  await revalidate(
    ['products', 'home', 'subscriptions', 'sitemap', `product-${product.slug}`],
    ['/', '/productos', '/sitemap.xml', `/producto/${product.slug}`]
  );

  return getProduct(product._id);
}

async function archiveProduct(id) {
  const product = await Product.findById(id);
  if (!product) throw new AppError('El producto no existe.', 404, 'PRODUCT_NOT_FOUND');

  product.status = 'archivado';
  await product.save();
  await revalidate(
    ['products', 'home', 'subscriptions', 'sitemap', `product-${product.slug}`],
    ['/', '/productos', '/sitemap.xml', `/producto/${product.slug}`]
  );

  return getProduct(product._id);
}

const BULK_PRODUCT_ACTIONS = {
  publish: { status: 'activo' },
  draft: { status: 'borrador' },
  archive: { status: 'archivado' },
  feature: { isFeatured: true },
  unfeature: { isFeatured: false },
};

async function duplicateProduct(id) {
  const source = await Product.findById(id).lean();
  if (!source) throw new AppError('El producto no existe.', 404, 'PRODUCT_NOT_FOUND');

  const copy = await Product.create({
    name: `${source.name} (copia)`.slice(0, 180),
    slug: await uniqueSlug(Product, `${source.name} copia`),
    shortDescription: source.shortDescription,
    description: source.description,
    category: source.category,
    categories: source.categories?.length
      ? source.categories
      : source.category
        ? [source.category]
        : [],
    brand: source.brand,
    tags: source.tags,
    species: source.species,
    stage: source.stage,
    breedSize: source.breedSize,
    images: (source.images || []).map(({ _id, ...image }) => image),
    type: source.type,
    price: source.price,
    offerPrice: source.offerPrice,
    offerStartsAt: source.offerStartsAt,
    offerEndsAt: source.offerEndsAt,
    pricePerKg: source.pricePerKg,
    stock: 0,
    stockKg: 0,
    minStock: source.minStock,
    minStockKg: source.minStockKg,
    options: (source.options || []).map(({ _id, ...option }) => option),
    bulkMinKg: source.bulkMinKg,
    bulkStepKg: source.bulkStepKg,
    bulkMinAmount: source.bulkMinAmount,
    weightKg: source.weightKg,
    status: 'borrador',
    isFeatured: false,
    subscriptionOnly: Boolean(source.subscriptionOnly),
    order: source.order,
    salesCount: 0,
    variantGroup: source.variantGroup,
    relatedProducts: source.relatedProducts,
    faqs: (source.faqs || []).map(({ _id, ...faq }) => faq),
    seo: { ...(source.seo || {}), canonical: '' },
  });

  await revalidate(
    ['products', 'home', 'subscriptions', 'sitemap'],
    ['/', '/productos', '/sitemap.xml']
  );
  return getProduct(copy._id);
}

async function deleteProduct(id) {
  const product = await Product.findById(id).select('_id name slug').lean();
  if (!product) throw new AppError('El producto no existe.', 404, 'PRODUCT_NOT_FOUND');

  await Product.updateMany(
    { relatedProducts: product._id },
    { $pull: { relatedProducts: product._id } }
  );
  await Product.deleteOne({ _id: product._id });

  await revalidate(
    ['products', 'home', 'subscriptions', 'sitemap', `product-${product.slug}`],
    ['/', '/productos', '/sitemap.xml', `/producto/${product.slug}`]
  );

  return { id: product._id.toString(), name: product.name, slug: product.slug };
}

const KG_PRICE_LIST_FILTER = {
  $or: [{ type: PRODUCT_TYPES.BULK }, { saleByKg: true }, { pricePerKg: { $gt: 0 } }],
};

function normalizeKgPrice(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function derivedKgPrice(product) {
  const price = Number(product.price) || 0;
  const weightKg = Number(product.weightKg) || 0;
  if (price > 0 && weightKg > 0) return Math.round(price / weightKg);
  return null;
}

function isKgEnabled(product) {
  return product.type === PRODUCT_TYPES.BULK || Boolean(product.saleByKg);
}

async function listKgPrices() {
  const products = await Product.find(KG_PRICE_LIST_FILTER)
    .populate('category', 'name')
    .populate('brand', 'name')
    .sort({ name: 1 })
    .select(
      'name sku status type saleByKg price pricePerKg weightKg category brand updatedAt'
    )
    .lean();

  const items = products.map((product) => {
    const explicitPrice = Number(product.pricePerKg) > 0 ? Number(product.pricePerKg) : null;
    const derivedPricePerKg = !explicitPrice ? derivedKgPrice(product) : null;

    return {
      id: product._id.toString(),
      name: product.name,
      sku: product.sku || '',
      status: product.status,
      type: product.type,
      saleByKg: isKgEnabled(product),
      price: product.price ?? null,
      pricePerKg: product.pricePerKg ?? null,
      derivedPricePerKg,
      weightKg: Number(product.weightKg) || 0,
      category: product.category?.name || '',
      brand: product.brand?.name || '',
      updatedAt: product.updatedAt || null,
    };
  });

  const enabledItems = items.filter((item) => item.saleByKg);
  return {
    items,
    summary: {
      total: items.length,
      active: items.filter((item) => item.status === 'activo').length,
      enabledKg: enabledItems.length,
      calculated: enabledItems.filter((item) => !item.pricePerKg && item.derivedPricePerKg).length,
      missingPrice: enabledItems.filter(
        (item) => !(Number(item.pricePerKg) > 0) && !item.derivedPricePerKg
      ).length,
    },
  };
}

async function updateKgPrices({ updates = [] } = {}) {
  const requested = new Map();
  updates.forEach((update) => {
    const current = requested.get(String(update.id)) || {};
    if (update.pricePerKg !== undefined) {
      current.pricePerKg = normalizeKgPrice(update.pricePerKg);
    }
    if (update.saleByKg !== undefined) {
      current.saleByKg = Boolean(update.saleByKg);
    }
    requested.set(String(update.id), current);
  });
  const ids = [...requested.keys()];

  if (!ids.length) {
    throw new AppError('Indicá al menos un producto para actualizar.', 422, 'KG_PRICES_EMPTY');
  }

  const products = await Product.find({ _id: { $in: ids }, ...KG_PRICE_LIST_FILTER })
    .select('_id name slug type saleByKg price pricePerKg weightKg category brand')
    .populate('category', 'slug')
    .populate('brand', 'slug')
    .lean();

  if (products.length !== ids.length) {
    throw new AppError(
      'Alguno de los productos seleccionados no existe o no está disponible para venta por kilo.',
      422,
      'INVALID_KG_PRODUCT'
    );
  }

  const operations = [];
  const updated = [];

  products.forEach((product) => {
    const id = product._id.toString();
    const change = requested.get(id) || {};
    const isBulk = product.type === PRODUCT_TYPES.BULK;
    const currentEnabled = isKgEnabled(product);
    const previousPricePerKg = product.pricePerKg ?? null;
    const storedPrice =
      previousPricePerKg !== null &&
      previousPricePerKg !== undefined &&
      previousPricePerKg !== ''
        ? normalizeKgPrice(previousPricePerKg)
        : null;

    if (isBulk && change.saleByKg === false) {
      throw new AppError(
        'Los productos fraccionados se venden por kg y no se pueden desactivar desde acá.',
        422,
        'BULK_KG_REQUIRED'
      );
    }

    let nextEnabled = currentEnabled;
    let nextPrice = storedPrice;
    if (!isBulk && change.saleByKg !== undefined) {
      nextEnabled = change.saleByKg;
    }
    if (change.pricePerKg !== undefined) {
      nextPrice = change.pricePerKg;
    }

    if (!isBulk && !nextEnabled) {
      // Conservamos un precio por kg de referencia para poder reactivar la venta después.
      if (nextPrice === null || nextPrice <= 0) {
        nextPrice = derivedKgPrice(product) ?? 0;
      }
    }
    if (nextEnabled && (nextPrice === null || nextPrice <= 0)) {
      const derived = derivedKgPrice(product);
      if (derived) nextPrice = derived;
    }

    const set = {};
    if (!isBulk && nextEnabled !== currentEnabled) {
      set.saleByKg = nextEnabled;
    }
    if (nextPrice !== null && nextPrice !== storedPrice) {
      if (isBulk) {
        set.pricePerKg = normalizeKgPrice(nextPrice);
      } else if (nextEnabled || change.pricePerKg !== undefined) {
        set.pricePerKg = normalizeKgPrice(nextPrice);
      } else if (storedPrice === null) {
        set.pricePerKg = normalizeKgPrice(nextPrice);
      }
    }

    updated.push({
      id,
      name: product.name,
      slug: product.slug,
      previousPricePerKg,
      pricePerKg: set.pricePerKg ?? nextPrice,
      previousSaleByKg: currentEnabled,
      saleByKg: isBulk ? true : nextEnabled,
    });

    if (Object.keys(set).length) {
      operations.push({
        updateOne: {
          filter: { _id: product._id },
          update: { $set: set },
        },
      });
    }
  });

  let modified = 0;
  if (operations.length) {
    const result = await Product.bulkWrite(operations);
    modified = result.modifiedCount;
  }

  if (operations.length) {
    const tags = [
      'products',
      'home',
      'subscriptions',
      'sitemap',
      'brands',
      'categories',
      ...products.map((product) => `product-${product.slug}`),
    ];
    const paths = ['/', '/productos', '/suscripcion', '/sitemap.xml'];

    products.forEach((product) => {
      paths.push(`/producto/${product.slug}`);
      if (product.category?.slug) {
        tags.push(`category-${product.category.slug}`);
        paths.push(`/${product.category.slug}`);
      }
      if (product.brand?.slug) {
        tags.push(`brand-${product.brand.slug}`);
        paths.push(`/marca/${product.brand.slug}`);
      }
    });

    await revalidate([...new Set(tags)], [...new Set(paths)]);
  }

  const listing = await listKgPrices();
  return {
    modified,
    updated,
    ...listing,
  };
}

async function bulkUpdateProducts({ ids, action, categoryId, brandId, tagId, percent }) {
  const uniqueIds = [...new Set((ids || []).map((id) => String(id)))];
  const products = await Product.find({ _id: { $in: uniqueIds } })
    .select('_id slug type price offerPrice pricePerKg')
    .lean();

  if (!products.length) {
    throw new AppError('No se encontraron productos para actualizar.', 404, 'PRODUCTS_NOT_FOUND');
  }

  const productIds = products.map((product) => product._id);
  let modified = 0;

  if (action === 'delete') {
    await Product.updateMany(
      { relatedProducts: { $in: productIds } },
      { $pull: { relatedProducts: { $in: productIds } } }
    );
    const result = await Product.deleteMany({ _id: { $in: productIds } });
    modified = result.deletedCount;
  } else if (BULK_PRODUCT_ACTIONS[action]) {
    const result = await Product.updateMany(
      { _id: { $in: productIds } },
      { $set: BULK_PRODUCT_ACTIONS[action] }
    );
    modified = result.modifiedCount;
  } else if (action === 'setCategory') {
    if (categoryId) {
      const exists = await Category.exists({ _id: categoryId });
      if (!exists) {
        throw new AppError('La categoría no existe.', 422, 'INVALID_BULK_TARGET');
      }
    }

    const result = await Product.updateMany(
      { _id: { $in: productIds } },
      {
        $set: {
          category: categoryId || null,
          categories: categoryId ? [categoryId] : [],
        },
      }
    );
    modified = result.modifiedCount;
  } else if (action === 'setBrand') {
    if (brandId) {
      const exists = await Brand.exists({ _id: brandId });
      if (!exists) throw new AppError('La marca no existe.', 422, 'INVALID_BULK_TARGET');
    }

    const result = await Product.updateMany(
      { _id: { $in: productIds } },
      { $set: { brand: brandId || null } }
    );
    modified = result.modifiedCount;
  } else if (action === 'tagAdd' || action === 'tagRemove') {
    const tag = await Tag.findById(tagId).select('_id').lean();
    if (!tag) throw new AppError('La etiqueta no existe.', 422, 'INVALID_BULK_TARGET');

    const result = await Product.updateMany(
      { _id: { $in: productIds } },
      action === 'tagAdd' ? { $addToSet: { tags: tag._id } } : { $pull: { tags: tag._id } }
    );
    modified = result.modifiedCount;
  } else if (action === 'price') {
    const factor = 1 + Number(percent) / 100;
    const operations = products.map((product) => {
      const update = {};

      if (product.type === PRODUCT_TYPES.BULK) {
        update.pricePerKg = Math.max(0, Math.round(Number(product.pricePerKg) * factor));
      } else {
        update.price = Math.max(0, Math.round(Number(product.price) * factor));
        if (product.offerPrice != null) {
          update.offerPrice = Math.min(
            update.price,
            Math.max(0, Math.round(Number(product.offerPrice) * factor))
          );
        }
      }

      return { updateOne: { filter: { _id: product._id }, update: { $set: update } } };
    });

    const result = await Product.bulkWrite(operations);
    modified = result.modifiedCount;
  } else {
    throw new AppError('La acción masiva no es válida.', 422, 'INVALID_BULK_ACTION');
  }

  const tagsToRevalidate = [
    'products',
    'home',
    'subscriptions',
    'sitemap',
    ...products.map((product) => `product-${product.slug}`),
  ];
  if (action === 'setCategory') tagsToRevalidate.push('categories', 'navigation');
  if (action === 'setBrand') tagsToRevalidate.push('brands');
  if (action === 'tagAdd' || action === 'tagRemove') tagsToRevalidate.push('tags');

  await revalidate(tagsToRevalidate, [
    '/',
    '/productos',
    '/sitemap.xml',
    ...products.map((product) => `/producto/${product.slug}`),
  ]);

  return {
    action,
    requested: uniqueIds.length,
    found: products.length,
    modified,
  };
}

async function buildProductCategoriesListing() {
  const [products, categories] = await Promise.all([
    Product.find({})
      .select('name sku status type category categories')
      .sort({ name: 1 })
      .lean(),
    Category.find({}).sort({ order: 1, name: 1 }).lean(),
  ]);

  const categoryMap = new Map(categories.map((category) => [category._id.toString(), category]));
  const categoryRef = (category) => {
    if (!category) return null;
    const parent = category.parent ? categoryMap.get(String(category.parent)) : null;
    return {
      id: category._id.toString(),
      name: category.name,
      slug: category.slug,
      parent: parent ? { id: parent._id.toString(), name: parent.name, slug: parent.slug } : null,
    };
  };

  const categoryItems = categories.map((category) => {
    const parent = category.parent ? categoryMap.get(String(category.parent)) : null;
    return {
      id: category._id.toString(),
      name: category.name,
      slug: category.slug,
      order: Number(category.order) || 0,
      isActive: category.isActive !== false,
      parent: parent
        ? { id: parent._id.toString(), name: parent.name, slug: parent.slug }
        : null,
    };
  });

  const items = products.map((product) => {
    const categoryIds = productCategoryIds(product);
    return {
      id: product._id.toString(),
      name: product.name,
      sku: product.sku || '',
      status: product.status,
      type: product.type,
      categoryIds,
      categories: categoryIds
        .map((id) => categoryRef(categoryMap.get(id)))
        .filter(Boolean),
    };
  });

  return {
    items,
    categories: categoryItems,
    summary: {
      total: items.length,
      active: items.filter((item) => item.status === 'activo').length,
      withoutCategory: items.filter((item) => item.categoryIds.length === 0).length,
      multiple: items.filter((item) => item.categoryIds.length > 1).length,
      categories: categoryItems.length,
    },
  };
}

async function listProductCategories() {
  return buildProductCategoriesListing();
}

async function updateProductCategories({ updates = [] } = {}) {
  const requested = new Map();
  for (const update of updates) {
    const id = String(update.id);
    requested.set(id, [
      ...new Set((update.categoryIds || []).map((categoryId) => String(categoryId))),
    ]);
  }
  const ids = [...requested.keys()];
  if (!ids.length) {
    throw new AppError('Indicá al menos un producto para actualizar.', 422, 'PRODUCT_CATEGORIES_EMPTY');
  }

  const allCategoryIds = [
    ...new Set([...requested.values()].flat()),
  ];
  const [products, categories] = await Promise.all([
    Product.find({ _id: { $in: ids } })
      .select('_id name slug category categories')
      .lean(),
    allCategoryIds.length
      ? Category.find({ _id: { $in: allCategoryIds } }).select('_id slug').lean()
      : [],
  ]);

  if (products.length !== ids.length) {
    throw new AppError(
      'Alguno de los productos seleccionados no existe.',
      422,
      'INVALID_PRODUCT'
    );
  }
  if (categories.length !== allCategoryIds.length) {
    throw new AppError(
      'Alguna de las categorías seleccionadas no existe.',
      422,
      'INVALID_CATEGORY'
    );
  }

  const operations = [];
  const updated = [];
  const affectedCategoryIds = new Set();

  for (const product of products) {
    const id = product._id.toString();
    const nextIds = requested.get(id) || [];
    const previousIds = productCategoryIds(product);
    const storedIds = (product.categories || []).map((categoryId) => String(categoryId));
    const storedPrimary = product.category ? String(product.category) : null;
    const nextPrimary = nextIds[0] || null;
    const unchanged =
      JSON.stringify(storedIds) === JSON.stringify(nextIds) && storedPrimary === nextPrimary;
    if (unchanged) continue;

    operations.push({
      updateOne: {
        filter: { _id: product._id },
        update: {
          $set: {
            categories: nextIds,
            category: nextPrimary,
          },
        },
      },
    });
    updated.push({
      id,
      name: product.name,
      previousCategoryIds: previousIds,
      categoryIds: nextIds,
    });
    previousIds.forEach((categoryId) => affectedCategoryIds.add(categoryId));
    nextIds.forEach((categoryId) => affectedCategoryIds.add(categoryId));
  }

  let modified = 0;
  if (operations.length) {
    const result = await Product.bulkWrite(operations);
    modified = result.modifiedCount;
  }

  if (operations.length) {
    const affectedCategories = affectedCategoryIds.size
      ? await Category.find({ _id: { $in: [...affectedCategoryIds] } })
          .select('slug')
          .lean()
      : [];
    const tags = [
      'products',
      'home',
      'subscriptions',
      'sitemap',
      'categories',
      'navigation',
      ...products.map((product) => `product-${product.slug}`),
    ];
    const paths = ['/', '/productos', '/sitemap.xml'];
    products.forEach((product) => paths.push(`/producto/${product.slug}`));
    affectedCategories.forEach((category) => {
      if (category.slug) paths.push(`/${category.slug}`);
    });
    await revalidate([...new Set(tags)], [...new Set(paths)]);
  }

  return {
    modified,
    updated,
    ...(await buildProductCategoriesListing()),
  };
}

const PRODUCT_ORDERING_LISTS = {
  featured: {
    label: 'Destacados',
    description:
      'Orden en la sección de productos destacados del home. Solo se muestran los productos activos, con stock y marcados como destacados.',
    field: 'featuredOrder',
    filter: {
      isFeatured: true,
      subscriptionOnly: { $ne: true },
      status: { $ne: 'archivado' },
    },
  },
  offers: {
    label: 'Ofertas',
    description:
      'Orden en la sección de ofertas del home. Solo se muestran productos activos con oferta vigente y stock.',
    field: 'offersOrder',
  },
  new: {
    label: 'Novedades',
    description:
      'Orden para la sección de novedades del home. Los productos sin posición manual se ordenan por fecha de creación.',
    field: 'newOrder',
    filter: { status: 'activo', subscriptionOnly: { $ne: true } },
  },
  catalog: {
    label: 'Catálogo',
    description: 'Orden general del catálogo, las categorías y la búsqueda de la tienda.',
    field: 'catalogOrder',
    filter: { status: 'activo', subscriptionOnly: { $ne: true } },
  },
};

function orderingFilter(list, now = new Date()) {
  if (list === 'offers') {
    return {
      status: 'activo',
      subscriptionOnly: { $ne: true },
      type: PRODUCT_TYPES.UNIT,
      offerPrice: { $ne: null },
      price: { $gt: 0 },
      $expr: { $lt: ['$offerPrice', '$price'] },
      $and: [
        { $or: [{ offerStartsAt: null }, { offerStartsAt: { $lte: now } }] },
        { $or: [{ offerEndsAt: null }, { offerEndsAt: { $gte: now } }] },
      ],
    };
  }
  return PRODUCT_ORDERING_LISTS[list].filter;
}

function orderingAvailability(product, list) {
  if (list === 'catalog') return { visible: true, hiddenReason: '' };
  if (product.status !== 'activo') return { visible: false, hiddenReason: 'No está activo' };
  if (product.subscriptionOnly) return { visible: false, hiddenReason: 'Solo suscripción' };
  if (product.type === PRODUCT_TYPES.BULK) {
    if (!(Number(product.pricePerKg) > 0)) return { visible: false, hiddenReason: 'Sin precio' };
    if (!(Number(product.stockKg) > 0)) return { visible: false, hiddenReason: 'Sin stock' };
    return { visible: true, hiddenReason: '' };
  }
  if (!(Number(product.price) > 0)) return { visible: false, hiddenReason: 'Sin precio' };
  if (!(Number(product.stock) > 0)) return { visible: false, hiddenReason: 'Sin stock' };
  return { visible: true, hiddenReason: '' };
}

function sortOrderingProducts(products, field, list) {
  const rank = (value) => {
    const number = Number(value);
    return number > 0 ? number : Number.MAX_SAFE_INTEGER;
  };
  return [...products].sort((a, b) => {
    const diff = rank(a[field]) - rank(b[field]);
    if (diff) return diff;
    if (list === 'new') {
      const dateDiff =
        new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      if (dateDiff) return dateDiff;
    } else if (Number(a.order || 0) !== Number(b.order || 0)) {
      return Number(a.order || 0) - Number(b.order || 0);
    }
    return String(a.name || '').localeCompare(String(b.name || ''), 'es');
  });
}

async function getProductOrdering(list = 'featured') {
  const key = String(list || 'featured');
  const config = PRODUCT_ORDERING_LISTS[key];
  if (!config) {
    throw new AppError('La lista para ordenar no es válida.', 422, 'INVALID_ORDERING_LIST');
  }

  const now = new Date();
  const products = await Product.find(orderingFilter(key, now))
    .select(
      'name slug sku status type price pricePerKg offerPrice stock stockKg images isFeatured subscriptionOnly order featuredOrder offersOrder newOrder catalogOrder createdAt'
    )
    .lean();
  const sorted = sortOrderingProducts(products, config.field, key);

  const items = sorted.map((product, index) => {
    const availability = orderingAvailability(product, key);
    const image = product.images?.find((item) => item.isPrimary) || product.images?.[0] || null;
    return {
      id: product._id.toString(),
      name: product.name,
      slug: product.slug || '',
      sku: product.sku || '',
      status: product.status || '',
      type: product.type || PRODUCT_TYPES.UNIT,
      isFeatured: Boolean(product.isFeatured),
      price: Number(product.price) || 0,
      offerPrice: product.offerPrice == null ? null : Number(product.offerPrice),
      pricePerKg: Number(product.pricePerKg) || 0,
      stock: Number(product.stock) || 0,
      stockKg: Number(product.stockKg) || 0,
      image: image ? { url: image.url, alt: image.alt || product.name } : null,
      visible: availability.visible,
      hiddenReason: availability.hiddenReason,
      order: Number(product[config.field]) || 0,
      position: index + 1,
    };
  });

  return {
    list: key,
    label: config.label,
    description: config.description,
    field: config.field,
    total: items.length,
    hiddenCount: items.filter((item) => !item.visible).length,
    items,
  };
}

async function saveProductOrdering({ list, ids } = {}) {
  const key = String(list || '');
  const config = PRODUCT_ORDERING_LISTS[key];
  if (!config) {
    throw new AppError('La lista para ordenar no es válida.', 422, 'INVALID_ORDERING_LIST');
  }

  const uniqueIds = [...new Set((Array.isArray(ids) ? ids : []).map((id) => String(id)))];
  if (!uniqueIds.length) {
    throw new AppError('No hay productos para ordenar.', 422, 'EMPTY_ORDERING_LIST');
  }
  if (uniqueIds.some((id) => !mongoose.isValidObjectId(id))) {
    throw new AppError('Hay un producto inválido en la lista.', 422, 'INVALID_PRODUCT');
  }

  const now = new Date();
  const eligible = await Product.find({
    ...orderingFilter(key, now),
    _id: { $in: uniqueIds },
  })
    .select('_id')
    .lean();

  if (eligible.length !== uniqueIds.length) {
    throw new AppError(
      'La lista cambió mientras ordenabas. Recargala e intentá de nuevo.',
      409,
      'ORDERING_STALE'
    );
  }

  const operations = uniqueIds.map((id, index) => ({
    updateOne: {
      filter: { _id: new mongoose.Types.ObjectId(id) },
      update: { $set: { [config.field]: index + 1 } },
    },
  }));
  await Product.collection.bulkWrite(operations);

  await revalidate(['home', 'products'], ['/', '/productos']);

  return {
    list: key,
    field: config.field,
    updated: uniqueIds.length,
  };
}

async function removeProductFromOrdering(list, productId) {
  const key = String(list || '');
  const config = PRODUCT_ORDERING_LISTS[key];
  if (!config) {
    throw new AppError('La lista para ordenar no es válida.', 422, 'INVALID_ORDERING_LIST');
  }
  if (!['featured', 'offers'].includes(key)) {
    throw new AppError(
      'Esta lista incluye todos los productos activos y no permite quitarlos desde acá.',
      422,
      'ORDERING_REMOVE_NOT_SUPPORTED'
    );
  }
  if (!mongoose.isValidObjectId(productId)) {
    throw new AppError('El producto no es válido.', 422, 'INVALID_PRODUCT');
  }

  const product = await Product.findById(productId);
  if (!product) {
    throw new AppError('El producto no existe.', 404, 'PRODUCT_NOT_FOUND');
  }

  if (key === 'featured') {
    product.isFeatured = false;
    product.featuredOrder = 0;
  } else {
    product.offerPrice = null;
    product.offerStartsAt = null;
    product.offerEndsAt = null;
    product.offersOrder = 0;
  }
  await product.save();

  await revalidate(
    ['products', 'home', 'subscriptions', 'sitemap', `product-${product.slug}`],
    ['/', '/productos', '/sitemap.xml', `/producto/${product.slug}`]
  );

  return {
    list: key,
    id: product._id.toString(),
    name: product.name,
    slug: product.slug,
  };
}

async function getCatalogSummary() {
  const [productCounts, totalCategories, totalBrands, totalTags, totalMedia] = await Promise.all([
    Product.aggregate([
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          active: { $sum: { $cond: [{ $eq: ['$status', 'activo'] }, 1, 0] } },
          draft: { $sum: { $cond: [{ $eq: ['$status', 'borrador'] }, 1, 0] } },
          archived: { $sum: { $cond: [{ $eq: ['$status', 'archivado'] }, 1, 0] } },
          lowStock: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $ne: ['$status', 'archivado'] },
                    {
                      $or: [
                        {
                          $and: [
                            { $eq: ['$type', PRODUCT_TYPES.UNIT] },
                            { $lte: ['$stock', '$minStock'] },
                          ],
                        },
                        {
                          $and: [
                            { $eq: ['$type', PRODUCT_TYPES.BULK] },
                            { $lte: ['$stockKg', '$minStockKg'] },
                          ],
                        },
                      ],
                    },
                  ],
                },
                1,
                0,
              ],
            },
          },
          outOfStock: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $ne: ['$status', 'archivado'] },
                    {
                      $or: [
                        {
                          $and: [
                            { $eq: ['$type', PRODUCT_TYPES.UNIT] },
                            { $lte: ['$stock', 0] },
                          ],
                        },
                        {
                          $and: [
                            { $eq: ['$type', PRODUCT_TYPES.BULK] },
                            { $lte: ['$stockKg', 0] },
                          ],
                        },
                      ],
                    },
                  ],
                },
                1,
                0,
              ],
            },
          },
          featured: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$isFeatured', true] },
                    { $ne: ['$status', 'archivado'] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          missingImage: {
            $sum: {
              $cond: [{ $eq: [{ $size: { $ifNull: ['$images', []] } }, 0] }, 1, 0],
            },
          },
          missingDescription: {
            $sum: {
              $cond: [
                {
                  $or: [
                    { $eq: [{ $trim: { input: { $ifNull: ['$description', ''] } } }, ''] },
                    { $eq: [{ $trim: { input: { $ifNull: ['$shortDescription', ''] } } }, ''] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          missingContent: {
            $sum: {
              $cond: [
                {
                  $or: [
                    { $eq: [{ $size: { $ifNull: ['$images', []] } }, 0] },
                    { $eq: [{ $trim: { input: { $ifNull: ['$description', ''] } } }, ''] },
                    { $eq: [{ $trim: { input: { $ifNull: ['$shortDescription', ''] } } }, ''] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
    ]),
    Category.countDocuments(),
    Brand.countDocuments(),
    Tag.countDocuments(),
    MediaAsset.countDocuments(),
  ]);

  const counts = productCounts[0] || {};

  return {
    products: {
      total: counts.total || 0,
      active: counts.active || 0,
      draft: counts.draft || 0,
      archived: counts.archived || 0,
      lowStock: counts.lowStock || 0,
      outOfStock: counts.outOfStock || 0,
      featured: counts.featured || 0,
      missingImage: counts.missingImage || 0,
      missingDescription: counts.missingDescription || 0,
      missingContent: counts.missingContent || 0,
    },
    categories: totalCategories,
    brands: totalBrands,
    tags: totalTags,
    media: totalMedia,
  };
}

module.exports = {
  listProducts,
  getProduct,
  createProduct,
  updateProduct,
  updateStock,
  archiveProduct,
  duplicateProduct,
  deleteProduct,
  listKgPrices,
  updateKgPrices,
  listProductCategories,
  updateProductCategories,
  bulkUpdateProducts,
  getProductOrdering,
  saveProductOrdering,
  removeProductFromOrdering,
  getCatalogSummary,
  serializeProduct,
  buildFilter,
};
