const Category = require('../models/Category');
const Brand = require('../models/Brand');
const Tag = require('../models/Tag');
const Product = require('../models/Product');
const AppError = require('../utils/AppError');
const cleanHtml = require('../utils/sanitizeHtml');
const { uniqueSlug } = require('../utils/slug');
const { parsePagination, buildPagination } = require('../utils/pagination');
const { resolveImage } = require('./media.service');
const { revalidate } = require('./revalidate.service');
const {
  categoryMembershipFilter,
  PRODUCT_CATEGORY_ARRAY_EXPR,
} = require('../utils/productCategories');

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function serializeCategory(document) {
  return {
    ...document,
    id: document._id.toString(),
    _id: undefined,
    parent:
      document.parent && document.parent._id
        ? {
            id: document.parent._id.toString(),
            name: document.parent.name,
            slug: document.parent.slug,
          }
        : null,
  };
}

function serializeBrand(document) {
  return {
    ...document,
    id: document._id.toString(),
    _id: undefined,
  };
}

function serializeTag(document) {
  return {
    ...document,
    id: document._id.toString(),
    _id: undefined,
  };
}

async function categoryProductCounts(ids) {
  if (!ids.length) return new Map();

  const rows = await Product.aggregate([
    { $project: { categories: PRODUCT_CATEGORY_ARRAY_EXPR } },
    { $unwind: '$categories' },
    { $match: { categories: { $in: ids } } },
    { $group: { _id: '$categories', count: { $sum: 1 } } },
  ]);

  return new Map(rows.map((row) => [row._id.toString(), row.count]));
}

async function listCategories(query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 100, maxLimit: 200 });
  const filter = {};
  const search = String(query.search || '').trim();

  if (search) {
    const escaped = escapeRegex(search);
    filter.name = { $regex: escaped, $options: 'i' };
  }

  if (query.isActive === 'true') filter.isActive = true;
  if (query.isActive === 'false') filter.isActive = false;
  if (query.parent) filter.parent = query.parent;
  if (query.root === 'true') filter.parent = null;

  const [items, total] = await Promise.all([
    Category.find(filter)
      .populate('parent', 'name slug')
      .sort('order name')
      .skip(skip)
      .limit(limit)
      .lean(),
    Category.countDocuments(filter),
  ]);

  const counts = await categoryProductCounts(items.map((item) => item._id));

  return {
    items: items.map((item) => ({
      ...serializeCategory(item),
      productCount: counts.get(item._id.toString()) || 0,
    })),
    pagination: buildPagination(total, page, limit),
  };
}

async function getCategory(id) {
  const category = await Category.findById(id).populate('parent', 'name slug').lean();
  if (!category) throw new AppError('La categoría no existe.', 404, 'CATEGORY_NOT_FOUND');

  const productCount = await Product.countDocuments(categoryMembershipFilter([category._id]));
  return { ...serializeCategory(category), productCount };
}

async function assertValidParent(parentId, currentId) {
  if (!parentId) return;

  if (currentId && String(parentId) === String(currentId)) {
    throw new AppError('Una categoría no puede ser su propia madre.', 422, 'INVALID_PARENT');
  }

  let parent = await Category.findById(parentId).select('parent');
  if (!parent) throw new AppError('La categoría madre no existe.', 422, 'INVALID_PARENT');

  let depth = 0;
  while (parent && depth < 20) {
    if (currentId && String(parent._id) === String(currentId)) {
      throw new AppError(
        'No podés mover una categoría dentro de una de sus subcategorías.',
        422,
        'INVALID_PARENT'
      );
    }

    parent = parent.parent ? await Category.findById(parent.parent).select('parent') : null;
    depth += 1;
  }
}

async function prepareCategoryData(data, existing = null) {
  const prepared = { ...data };

  prepared.description = String(data.description || '').trim();
  prepared.seoText = cleanHtml(data.seoText);
  prepared.parent = data.parent || null;
  prepared.image = data.image ? await resolveImage(data.image) : null;

  if (data.slug) {
    prepared.slug = await uniqueSlug(Category, data.slug, existing?._id);
  } else if (!existing) {
    prepared.slug = await uniqueSlug(Category, data.name);
  } else {
    delete prepared.slug;
  }

  return prepared;
}

async function createCategory(data) {
  await assertValidParent(data.parent);
  const prepared = await prepareCategoryData(data);
  const category = await Category.create(prepared);
  revalidate(['products', 'categories', 'navigation', 'home'], ['/']).catch(() => {});
  return getCategory(category._id);
}

async function updateCategory(id, data) {
  const category = await Category.findById(id);
  if (!category) throw new AppError('La categoría no existe.', 404, 'CATEGORY_NOT_FOUND');

  await assertValidParent(data.parent, category._id);
  const prepared = await prepareCategoryData(data, category);
  category.set(prepared);
  await category.save();
  revalidate(['products', 'categories', 'navigation', 'home'], ['/']).catch(() => {});

  return getCategory(category._id);
}

async function deleteCategory(id) {
  const category = await Category.findById(id);
  if (!category) throw new AppError('La categoría no existe.', 404, 'CATEGORY_NOT_FOUND');

  const [children, products] = await Promise.all([
    Category.countDocuments({ parent: id }),
    Product.countDocuments(categoryMembershipFilter([id])),
  ]);

  if (children > 0 || products > 0) {
    throw new AppError(
      'No podés eliminar una categoría con subcategorías o productos asociados.',
      409,
      'CATEGORY_IN_USE',
      { children, products }
    );
  }

  await category.deleteOne();
  revalidate(['products', 'categories', 'navigation', 'home'], ['/']).catch(() => {});
  return { id: category._id.toString() };
}

async function brandProductCounts(ids) {
  if (!ids.length) return new Map();

  const rows = await Product.aggregate([
    { $match: { brand: { $in: ids } } },
    { $group: { _id: '$brand', count: { $sum: 1 } } },
  ]);

  return new Map(rows.map((row) => [row._id.toString(), row.count]));
}

async function listBrands(query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 100, maxLimit: 200 });
  const filter = {};
  const search = String(query.search || '').trim();

  if (search) {
    const escaped = escapeRegex(search);
    filter.name = { $regex: escaped, $options: 'i' };
  }

  if (query.isActive === 'true') filter.isActive = true;
  if (query.isActive === 'false') filter.isActive = false;

  const [items, total] = await Promise.all([
    Brand.find(filter).sort('order name').skip(skip).limit(limit).lean(),
    Brand.countDocuments(filter),
  ]);

  const counts = await brandProductCounts(items.map((item) => item._id));

  return {
    items: items.map((item) => ({
      ...serializeBrand(item),
      productCount: counts.get(item._id.toString()) || 0,
    })),
    pagination: buildPagination(total, page, limit),
  };
}

async function getBrand(id) {
  const brand = await Brand.findById(id).lean();
  if (!brand) throw new AppError('La marca no existe.', 404, 'BRAND_NOT_FOUND');

  const productCount = await Product.countDocuments({ brand: id });
  return { ...serializeBrand(brand), productCount };
}

async function prepareBrandData(data, existing = null) {
  const prepared = { ...data };

  prepared.description = String(data.description || '').trim();
  prepared.website = String(data.website || '').trim();
  prepared.logo = data.logo ? await resolveImage(data.logo) : null;
  prepared.hideInHomeCarousel = Boolean(data.hideInHomeCarousel);

  if (data.slug) {
    prepared.slug = await uniqueSlug(Brand, data.slug, existing?._id);
  } else if (!existing) {
    prepared.slug = await uniqueSlug(Brand, data.name);
  } else {
    delete prepared.slug;
  }

  return prepared;
}

async function createBrand(data) {
  const prepared = await prepareBrandData(data);
  const brand = await Brand.create(prepared);
  revalidate(['products', 'brands', 'home'], ['/']).catch(() => {});
  return getBrand(brand._id);
}

async function updateBrand(id, data) {
  const brand = await Brand.findById(id);
  if (!brand) throw new AppError('La marca no existe.', 404, 'BRAND_NOT_FOUND');

  const prepared = await prepareBrandData(data, brand);
  brand.set(prepared);
  await brand.save();
  revalidate(['products', 'brands', 'home'], ['/']).catch(() => {});

  return getBrand(brand._id);
}

async function deleteBrand(id) {
  const brand = await Brand.findById(id);
  if (!brand) throw new AppError('La marca no existe.', 404, 'BRAND_NOT_FOUND');

  const products = await Product.countDocuments({ brand: id });
  if (products > 0) {
    throw new AppError(
      'No podés eliminar una marca con productos asociados.',
      409,
      'BRAND_IN_USE',
      { products }
    );
  }

  await brand.deleteOne();
  revalidate(['products', 'brands', 'home'], ['/']).catch(() => {});
  return { id: brand._id.toString() };
}

async function tagProductCounts(ids) {
  if (!ids.length) return new Map();

  const rows = await Product.aggregate([
    { $match: { tags: { $in: ids } } },
    { $unwind: '$tags' },
    { $match: { tags: { $in: ids } } },
    { $group: { _id: '$tags', count: { $sum: 1 } } },
  ]);

  return new Map(rows.map((row) => [row._id.toString(), row.count]));
}

async function listTags(query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 100, maxLimit: 200 });
  const filter = {};
  const search = String(query.search || '').trim();

  if (search) {
    const escaped = escapeRegex(search);
    filter.name = { $regex: escaped, $options: 'i' };
  }

  if (query.isActive === 'true') filter.isActive = true;
  if (query.isActive === 'false') filter.isActive = false;

  const [items, total] = await Promise.all([
    Tag.find(filter).sort('name').skip(skip).limit(limit).lean(),
    Tag.countDocuments(filter),
  ]);

  const counts = await tagProductCounts(items.map((item) => item._id));

  return {
    items: items.map((item) => ({
      ...serializeTag(item),
      productCount: counts.get(item._id.toString()) || 0,
    })),
    pagination: buildPagination(total, page, limit),
  };
}

async function getTag(id) {
  const tag = await Tag.findById(id).lean();
  if (!tag) throw new AppError('La etiqueta no existe.', 404, 'TAG_NOT_FOUND');

  const productCount = await Product.countDocuments({ tags: id });
  return { ...serializeTag(tag), productCount };
}

async function prepareTagData(data, existing = null) {
  const prepared = { ...data };

  if (data.slug) {
    prepared.slug = await uniqueSlug(Tag, data.slug, existing?._id);
  } else if (!existing) {
    prepared.slug = await uniqueSlug(Tag, data.name);
  } else {
    delete prepared.slug;
  }

  return prepared;
}

async function createTag(data) {
  const prepared = await prepareTagData(data);
  const tag = await Tag.create(prepared);
  revalidate(['products', 'tags'], ['/']).catch(() => {});
  return getTag(tag._id);
}

async function updateTag(id, data) {
  const tag = await Tag.findById(id);
  if (!tag) throw new AppError('La etiqueta no existe.', 404, 'TAG_NOT_FOUND');

  const prepared = await prepareTagData(data, tag);
  tag.set(prepared);
  await tag.save();
  revalidate(['products', 'tags'], ['/']).catch(() => {});

  return getTag(tag._id);
}

async function deleteTag(id) {
  const tag = await Tag.findById(id);
  if (!tag) throw new AppError('La etiqueta no existe.', 404, 'TAG_NOT_FOUND');

  const products = await Product.countDocuments({ tags: id });
  if (products > 0) {
    throw new AppError(
      'No podés eliminar una etiqueta usada por productos.',
      409,
      'TAG_IN_USE',
      { products }
    );
  }

  await tag.deleteOne();
  revalidate(['products', 'tags'], ['/']).catch(() => {});
  return { id: tag._id.toString() };
}

module.exports = {
  listCategories,
  getCategory,
  createCategory,
  updateCategory,
  deleteCategory,
  listBrands,
  getBrand,
  createBrand,
  updateBrand,
  deleteBrand,
  listTags,
  getTag,
  createTag,
  updateTag,
  deleteTag,
};
