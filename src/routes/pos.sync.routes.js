const express = require('express');
const router = express.Router();
const { syncProduct, syncBatch } = require('../controllers/pos.sync.controller');
const validate = require('../middlewares/validate');
const { posProductSchema, posBatchSchema } = require('../validators/pos.sync.validator');
const posAuth = require('../middlewares/posAuth');

router.post(
  '/products/single',
  posAuth,
  validate(posProductSchema),
  syncProduct
);

router.post(
  '/products/batch',
  posAuth,
  validate(posBatchSchema),
  syncBatch
);

module.exports = router;
