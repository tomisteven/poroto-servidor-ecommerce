const express = require('express');
const productController = require('../controllers/product.controller');
const {
  categoryController,
  brandController,
  tagController,
} = require('../controllers/taxonomy.controller');
const validate = require('../middlewares/validate');
const authorize = require('../middlewares/authorize');
const { ROLES } = require('../config/constants');
const {
  productSchema,
  productOrderingSchema,
  stockUpdateSchema,
  productGenerationSchema,
  bulkProductActionSchema,
  kgPriceUpdateSchema,
  productCategoriesUpdateSchema,
} = require('../validators/product.validator');
const {
  categorySchema,
  brandSchema,
  tagSchema,
} = require('../validators/taxonomy.validator');

const router = express.Router();
const editorOnly = authorize(ROLES.ADMIN, ROLES.EDITOR);

router.get('/catalog/summary', productController.summary);
router.get('/catalog/ordering', productController.ordering);
router.patch(
  '/catalog/ordering',
  editorOnly,
  validate(productOrderingSchema),
  productController.saveOrdering
);
router.delete(
  '/catalog/ordering/:list/:productId',
  editorOnly,
  productController.removeOrdering
);

router.get('/catalog/kg-prices', editorOnly, productController.listKgPrices);
router.patch(
  '/catalog/kg-prices',
  editorOnly,
  validate(kgPriceUpdateSchema),
  productController.updateKgPrices
);

router.get('/catalog/product-categories', editorOnly, productController.listProductCategories);
router.patch(
  '/catalog/product-categories',
  editorOnly,
  validate(productCategoriesUpdateSchema),
  productController.updateProductCategories
);

router.get('/products', productController.list);
router.post(
  '/products/generate-content',
  editorOnly,
  validate(productGenerationSchema),
  productController.generateContent
);
router.get('/products/:id', productController.get);
router.post('/products', editorOnly, validate(productSchema), productController.create);
router.post('/products/:id/duplicate', editorOnly, productController.duplicate);
router.patch('/products/bulk', editorOnly, validate(bulkProductActionSchema), productController.bulkUpdate);
router.patch('/products/:id/stock', validate(stockUpdateSchema), productController.updateStock);
router.patch('/products/:id', editorOnly, validate(productSchema), productController.update);
router.delete('/products/:id/permanent', editorOnly, productController.destroy);
router.delete('/products/:id', editorOnly, productController.archive);

router.get('/categories', categoryController.list);
router.get('/categories/:id', categoryController.get);
router.post('/categories', editorOnly, validate(categorySchema), categoryController.create);
router.patch('/categories/:id', editorOnly, validate(categorySchema), categoryController.update);
router.delete('/categories/:id', editorOnly, categoryController.remove);

router.get('/brands', brandController.list);
router.get('/brands/:id', brandController.get);
router.post('/brands', editorOnly, validate(brandSchema), brandController.create);
router.patch('/brands/:id', editorOnly, validate(brandSchema), brandController.update);
router.delete('/brands/:id', editorOnly, brandController.remove);

router.get('/tags', tagController.list);
router.get('/tags/:id', tagController.get);
router.post('/tags', editorOnly, validate(tagSchema), tagController.create);
router.patch('/tags/:id', editorOnly, validate(tagSchema), tagController.update);
router.delete('/tags/:id', editorOnly, tagController.remove);

module.exports = router;
