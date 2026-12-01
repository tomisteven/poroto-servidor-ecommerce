const asyncHandler = require('../utils/asyncHandler');
const { logAudit } = require('../services/audit.service');
const taxonomy = require('../services/taxonomy.service');

function audit(req, action, entity, document) {
  return logAudit({
    req,
    action,
    moduleName: 'catalog',
    entity,
    entityId: document.id,
    changes: { name: document.name },
  });
}

const categoryController = {
  list: asyncHandler(async (req, res) => {
    res.json({ success: true, data: await taxonomy.listCategories(req.query) });
  }),

  get: asyncHandler(async (req, res) => {
    res.json({ success: true, data: { category: await taxonomy.getCategory(req.params.id) } });
  }),

  create: asyncHandler(async (req, res) => {
    const category = await taxonomy.createCategory(req.body);
    await audit(req, 'category.create', 'Category', category);
    res.status(201).json({ success: true, data: { category } });
  }),

  update: asyncHandler(async (req, res) => {
    const category = await taxonomy.updateCategory(req.params.id, req.body);
    await audit(req, 'category.update', 'Category', category);
    res.json({ success: true, data: { category } });
  }),

  remove: asyncHandler(async (req, res) => {
    const result = await taxonomy.deleteCategory(req.params.id);
    await logAudit({
      req,
      action: 'category.delete',
      moduleName: 'catalog',
      entity: 'Category',
      entityId: result.id,
    });
    res.json({ success: true, data: result });
  }),
};

const brandController = {
  list: asyncHandler(async (req, res) => {
    res.json({ success: true, data: await taxonomy.listBrands(req.query) });
  }),

  get: asyncHandler(async (req, res) => {
    res.json({ success: true, data: { brand: await taxonomy.getBrand(req.params.id) } });
  }),

  create: asyncHandler(async (req, res) => {
    const brand = await taxonomy.createBrand(req.body);
    await audit(req, 'brand.create', 'Brand', brand);
    res.status(201).json({ success: true, data: { brand } });
  }),

  update: asyncHandler(async (req, res) => {
    const brand = await taxonomy.updateBrand(req.params.id, req.body);
    await audit(req, 'brand.update', 'Brand', brand);
    res.json({ success: true, data: { brand } });
  }),

  remove: asyncHandler(async (req, res) => {
    const result = await taxonomy.deleteBrand(req.params.id);
    await logAudit({
      req,
      action: 'brand.delete',
      moduleName: 'catalog',
      entity: 'Brand',
      entityId: result.id,
    });
    res.json({ success: true, data: result });
  }),
};

const tagController = {
  list: asyncHandler(async (req, res) => {
    res.json({ success: true, data: await taxonomy.listTags(req.query) });
  }),

  get: asyncHandler(async (req, res) => {
    res.json({ success: true, data: { tag: await taxonomy.getTag(req.params.id) } });
  }),

  create: asyncHandler(async (req, res) => {
    const tag = await taxonomy.createTag(req.body);
    await audit(req, 'tag.create', 'Tag', tag);
    res.status(201).json({ success: true, data: { tag } });
  }),

  update: asyncHandler(async (req, res) => {
    const tag = await taxonomy.updateTag(req.params.id, req.body);
    await audit(req, 'tag.update', 'Tag', tag);
    res.json({ success: true, data: { tag } });
  }),

  remove: asyncHandler(async (req, res) => {
    const result = await taxonomy.deleteTag(req.params.id);
    await logAudit({
      req,
      action: 'tag.delete',
      moduleName: 'catalog',
      entity: 'Tag',
      entityId: result.id,
    });
    res.json({ success: true, data: result });
  }),
};

module.exports = { categoryController, brandController, tagController };
