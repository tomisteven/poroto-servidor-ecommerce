const asyncHandler = require('../utils/asyncHandler');
const { logAudit } = require('../services/audit.service');
const productService = require('../services/product.service');
const aiContent = require('../services/aiContent.service');

const list = asyncHandler(async (req, res) => {
  const data = await productService.listProducts(req.query);
  res.json({ success: true, data });
});

const get = asyncHandler(async (req, res) => {
  const product = await productService.getProduct(req.params.id);
  res.json({ success: true, data: { product } });
});

const create = asyncHandler(async (req, res) => {
  const product = await productService.createProduct(req.body);

  await logAudit({
    req,
    action: 'product.create',
    moduleName: 'catalog',
    entity: 'Product',
    entityId: product.id,
    changes: { name: product.name, status: product.status },
  });

  res.status(201).json({ success: true, data: { product } });
});

const update = asyncHandler(async (req, res) => {
  const product = await productService.updateProduct(req.params.id, req.body);

  await logAudit({
    req,
    action: 'product.update',
    moduleName: 'catalog',
    entity: 'Product',
    entityId: product.id,
    changes: { name: product.name, status: product.status },
  });

  res.json({ success: true, data: { product } });
});

const updateStock = asyncHandler(async (req, res) => {
  const product = await productService.updateStock(req.params.id, req.body);

  await logAudit({
    req,
    action: 'product.stock',
    moduleName: 'catalog',
    entity: 'Product',
    entityId: product.id,
    changes: { stock: req.body.stock, stockKg: req.body.stockKg },
  });

  res.json({ success: true, data: { product } });
});

const archive = asyncHandler(async (req, res) => {
  const product = await productService.archiveProduct(req.params.id);

  await logAudit({
    req,
    action: 'product.archive',
    moduleName: 'catalog',
    entity: 'Product',
    entityId: product.id,
  });

  res.json({ success: true, data: { product } });
});

const duplicate = asyncHandler(async (req, res) => {
  const product = await productService.duplicateProduct(req.params.id);

  await logAudit({
    req,
    action: 'product.duplicate',
    moduleName: 'catalog',
    entity: 'Product',
    entityId: product.id,
    changes: { name: product.name, slug: product.slug, sourceId: req.params.id },
  });

  res.status(201).json({ success: true, data: { product } });
});

const destroy = asyncHandler(async (req, res) => {
  const product = await productService.deleteProduct(req.params.id);

  await logAudit({
    req,
    action: 'product.delete',
    moduleName: 'catalog',
    entity: 'Product',
    entityId: product.id,
    changes: { name: product.name, slug: product.slug },
  });

  res.json({ success: true, data: { product } });
});

const listKgPrices = asyncHandler(async (req, res) => {
  const data = await productService.listKgPrices();
  res.json({ success: true, data });
});

const updateKgPrices = asyncHandler(async (req, res) => {
  const data = await productService.updateKgPrices(req.body);

  await logAudit({
    req,
    action: 'product.kg_prices.update',
    moduleName: 'catalog',
    entity: 'Product',
    changes: {
      modified: data.modified,
      updates: data.updated.map((item) => ({
        id: item.id,
        name: item.name,
        previousPricePerKg: item.previousPricePerKg,
        pricePerKg: item.pricePerKg,
      })),
    },
  });

  res.json({ success: true, data });
});

const listProductCategories = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await productService.listProductCategories() });
});

const updateProductCategories = asyncHandler(async (req, res) => {
  const data = await productService.updateProductCategories(req.body);

  await logAudit({
    req,
    action: 'product.categories.update',
    moduleName: 'catalog',
    entity: 'Product',
    changes: {
      modified: data.modified,
      updates: data.updated.map((item) => ({
        id: item.id,
        name: item.name,
        previousCategoryIds: item.previousCategoryIds,
        categoryIds: item.categoryIds,
      })),
    },
  });

  res.json({ success: true, data });
});

const bulkUpdate = asyncHandler(async (req, res) => {
  const data = await productService.bulkUpdateProducts(req.body);

  await logAudit({
    req,
    action: `product.bulk.${req.body.action}`,
    moduleName: 'catalog',
    entity: 'Product',
    changes: { ...req.body, found: data.found },
  });

  res.json({ success: true, data });
});

const generateContent = asyncHandler(async (req, res) => {
  const data = await aiContent.generateProductContent(req.body);
  res.json({ success: true, data });
});

const ordering = asyncHandler(async (req, res) => {
  const data = await productService.getProductOrdering(req.query.list);
  res.json({ success: true, data });
});

const saveOrdering = asyncHandler(async (req, res) => {
  const data = await productService.saveProductOrdering(req.body);

  await logAudit({
    req,
    action: 'product.ordering',
    moduleName: 'catalog',
    entity: 'Product',
    changes: { list: req.body.list, products: req.body.ids?.length || 0 },
  });

  res.json({ success: true, data });
});

const removeOrdering = asyncHandler(async (req, res) => {
  const data = await productService.removeProductFromOrdering(
    req.params.list,
    req.params.productId
  );

  await logAudit({
    req,
    action: 'product.ordering.remove',
    moduleName: 'catalog',
    entity: 'Product',
    entityId: data.id,
    changes: { list: data.list, name: data.name },
  });

  res.json({ success: true, data });
});

const summary = asyncHandler(async (req, res) => {
  const data = await productService.getCatalogSummary();
  res.json({ success: true, data });
});

module.exports = {
  list,
  get,
  create,
  update,
  updateStock,
  ordering,
  saveOrdering,
  removeOrdering,
  archive,
  duplicate,
  destroy,
  listKgPrices,
  updateKgPrices,
  listProductCategories,
  updateProductCategories,
  bulkUpdate,
  generateContent,
  summary,
};
