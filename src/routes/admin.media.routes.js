const express = require('express');
const mediaController = require('../controllers/media.controller');
const upload = require('../middlewares/upload');
const { validateImageUpload } = require('../middlewares/validateImageUpload');
const validate = require('../middlewares/validate');
const authorize = require('../middlewares/authorize');
const { uploadLimiter } = require('../middlewares/rateLimit');
const { ROLES } = require('../config/constants');
const { mediaUploadSchema, mediaUpdateSchema, mediaSignatureSchema } = require('../validators/media.validator');

const router = express.Router();
const editorOnly = authorize(ROLES.ADMIN, ROLES.EDITOR);

router.get('/media/status', mediaController.status);
router.get('/media', mediaController.list);
router.get('/media/:id', mediaController.get);
router.post(
  '/media/signature',
  editorOnly,
  validate(mediaSignatureSchema),
  mediaController.signature
);

router.post(
  '/media',
  editorOnly,
  uploadLimiter,
  upload.single('file'),
  validateImageUpload,
  validate(mediaUploadSchema),
  mediaController.upload
);

router.patch('/media/:id', editorOnly, validate(mediaUpdateSchema), mediaController.update);
router.delete('/media/:id', editorOnly, mediaController.remove);

module.exports = router;
