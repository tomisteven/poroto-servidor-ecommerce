const asyncHandler = require('../utils/asyncHandler');
const { syncPosProduct, syncPosProductsBatch } = require('../services/pos-sync.service');

const syncProduct = asyncHandler(async (req, res) => {
  const result = await syncPosProduct(req.body);
  res.json({ success: true, data: result });
});

const syncBatch = asyncHandler(async (req, res) => {
  const { products } = req.body;
  if (!Array.isArray(products) || products.length === 0) {
    return res.status(400).json({ success: false, code: 'INVALID_BATCH', message: 'products debe ser un array no vacío' });
  }
  if (products.length > 500) {
    return res.status(413).json({ success: false, code: 'BATCH_TOO_LARGE', message: 'El lote admite hasta 500 productos por vez' });
  }
  const data = await syncPosProductsBatch(products);
  res.json({ success: data.errors.length === 0, data });
});

module.exports = {
  syncProduct,
  syncBatch,
};
