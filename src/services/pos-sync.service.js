const Product = require('../models/Product');
const Category = require('../models/Category');

async function ensureDefaultCategory() {
  let category = await Category.findOne({ name: 'General' });
  if (!category) {
    category = await Category.create({
      name: 'General',
      slug: 'general',
      status: 'activo',
    });
  }
  return category;
}

async function findOrCreateCategory(nombreCategoria) {
  if (!nombreCategoria) return null;

  let categoria = await Category.findOne({ name: nombreCategoria });
  if (categoria) return categoria;

  const slug = nombreCategoria
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .substring(0, 120);

  categoria = await Category.create({
    name: nombreCategoria,
    slug: slug,
    status: 'activo',
  });
  return categoria;
}

function buildSlug(name) {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .substring(0, 120);
}

async function buildUniqueSlug(name, sku) {
  const baseSlug = buildSlug(name);
  const suffix = buildSlug(sku) || 'pos';

  let slug = baseSlug;
  if (await Product.exists({ slug })) {
    slug = `${baseSlug}-${suffix}`;
    let counter = 2;
    while (await Product.exists({ slug })) {
      slug = `${baseSlug}-${suffix}-${counter}`;
      counter += 1;
    }
  }

  return slug;
}

async function syncPosProduct(productData) {
  const {
    sku,
    nombre,
    descripcion,
    stock,
    precioVenta,
    precioCosto,
    activo,
    mostrarEnCatalogo,
    imagen,
    categoria: categoriaNombre,
  } = productData;

  const categoryDoc = await findOrCreateCategory(categoriaNombre);
  const categoryId = categoryDoc ? categoryDoc._id : null;

  const existing = await Product.findOne({ sku });
  const slug = existing ? existing.slug : await buildUniqueSlug(nombre, sku);
  const status = activo && mostrarEnCatalogo ? 'activo' : 'archivado';
  const shortDescription = (descripcion || '').slice(0, 300);
  const metaDescription = (descripcion || '').slice(0, 180);

  const payload = {
    name: nombre,
    slug,
    sku,
    type: 'unit',
    price: Number(precioVenta),
    stock: Math.max(0, Number(stock) || 0),
    category: categoryId,
    categories: categoryId ? [categoryId] : [],
    status,
    isFeatured: false,
    seo: {
      metaTitle: nombre,
      metaDescription,
    },
  };

  if (shortDescription) payload.shortDescription = shortDescription;
  if (imagen) payload.images = [{ url: imagen, publicId: `pos-${sku}`, alt: nombre }];

  if (existing) {
    const updatePayload = { ...payload };
    delete updatePayload.isFeatured;
    await Product.findByIdAndUpdate(existing._id, updatePayload, { new: true });
    return { action: 'updated', product: existing._id, sku };
  }

  const created = await Product.create(payload);
  return { action: 'created', product: created._id, sku };
}

async function syncPosProductsBatch(products) {
  const results = [];
  const errors = [];

  for (const p of products) {
    try {
      const result = await syncPosProduct(p);
      results.push({
        sku: p.sku,
        status: result.action,
        productId: result.product,
      });
    } catch (err) {
      errors.push({
        sku: p.sku,
        error: err.message,
      });
    }
  }

  return { results, errors };
}

module.exports = {
  syncPosProduct,
  syncPosProductsBatch,
};