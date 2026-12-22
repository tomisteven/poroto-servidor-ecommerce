function categoryRefId(value) {
  if (!value) return '';
  if (typeof value === 'object') {
    if (value._id != null) return String(value._id);
    if (value.id != null) return String(value.id);
    return '';
  }
  return String(value);
}

// Devuelve los IDs de todas las categorías del producto. Usa `categories` y,
// si todavía no está migrado o quedó vacío, cae al viejo campo `category`.
function productCategoryIds(product = {}) {
  const ids = [];
  const add = (value) => {
    const id = categoryRefId(value);
    if (id && !ids.includes(id)) ids.push(id);
  };
  (Array.isArray(product.categories) ? product.categories : []).forEach(add);
  if (!ids.length && product.category) add(product.category);
  return ids;
}

function serializeCategoryRef(value) {
  if (!value) return null;
  if (typeof value === 'object') {
    const id = categoryRefId(value);
    if (!id) return null;
    return { id, name: value.name || '', slug: value.slug || '' };
  }
  return { id: String(value), name: '', slug: '' };
}

function serializeProductCategories(product = {}) {
  const list = [];
  const add = (value) => {
    const ref = serializeCategoryRef(value);
    if (ref && !list.some((item) => item.id === ref.id)) list.push(ref);
  };
  (Array.isArray(product.categories) ? product.categories : []).forEach(add);
  if (!list.length && product.category) add(product.category);
  if (product.category && typeof product.category === 'object' && product.category._id) {
    const id = product.category._id.toString();
    const data = {
      id,
      name: product.category.name || '',
      slug: product.category.slug || '',
    };
    const existing = list.find((item) => item.id === id);
    if (existing) {
      existing.name = existing.name || data.name;
      existing.slug = existing.slug || data.slug;
    } else {
      list.unshift(data);
    }
  }
  return list;
}

function normalizeCategorySelection(categories, category) {
  const source = Array.isArray(categories)
    ? categories
    : category
      ? [category]
      : [];
  const ids = [];
  for (const value of source) {
    const id = categoryRefId(value);
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

// Filtro de pertenencia a categoría compatible con productos de una o varias.
function categoryMembershipFilter(categoryIds = []) {
  const ids = Array.isArray(categoryIds) ? categoryIds : [categoryIds];
  return {
    $or: [{ categories: { $in: ids } }, { category: { $in: ids } }],
  };
}

// Expresión de aggregation que devuelve el array de categorías con fallback
// al campo único anterior. Usar en $project y luego $unwind.
const PRODUCT_CATEGORY_ARRAY_EXPR = {
  $cond: [
    { $gt: [{ $size: { $ifNull: ['$categories', []] } }, 0] },
    '$categories',
    {
      $cond: [
        { $ne: [{ $ifNull: ['$category', null] }, null] },
        ['$category'],
        [],
      ],
    },
  ],
};

module.exports = {
  categoryRefId,
  productCategoryIds,
  normalizeCategorySelection,
  categoryMembershipFilter,
  serializeCategoryRef,
  serializeProductCategories,
  PRODUCT_CATEGORY_ARRAY_EXPR,
};
