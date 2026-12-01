const multer = require('multer');
const AppError = require('../utils/AppError');

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    // Vercel Functions acepta cuerpos de hasta 4.5 MB; dejamos margen para el multipart.
    fileSize: 4 * 1024 * 1024,
    files: 1,
  },
  fileFilter(req, file, callback) {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      callback(
        new AppError(
          'Formato no permitido. Usá JPG, PNG, WEBP o AVIF.',
          422,
          'INVALID_FILE_TYPE'
        )
      );
      return;
    }

    callback(null, true);
  },
});

module.exports = upload;
