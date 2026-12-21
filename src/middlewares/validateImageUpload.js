const AppError = require('../utils/AppError');

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isAvifFtyp(buffer) {
  if (buffer.length < 16) return false;
  if (buffer.subarray(4, 8).toString('ascii') !== 'ftyp') return false;

  const boxSize = Math.min(buffer.readUInt32BE(0), buffer.length);
  const majorBrand = buffer.subarray(8, 12).toString('ascii').toLowerCase();
  if (majorBrand === 'avif' || majorBrand === 'avis') return true;
  if (majorBrand !== 'mif1' && majorBrand !== 'msf1') return false;

  // HEIC también usa mif1/msf1: sólo aceptamos si declara la marca AVIF.
  for (let offset = 16; offset + 4 <= boxSize; offset += 4) {
    const brand = buffer.subarray(offset, offset + 4).toString('ascii').toLowerCase();
    if (brand === 'avif' || brand === 'avis') return true;
  }
  return false;
}

// Detecta el tipo real por firma binaria. El mimetype que manda el cliente
// no alcanza: un HTML renombrado como .jpg podría llegar hasta Cloudinary.
function detectImageMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return '';

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return 'image/png';
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (isAvifFtyp(buffer)) {
    return 'image/avif';
  }
  return '';
}

function validateImageUpload(req, res, next) {
  if (!req.file) return next();

  const detected = detectImageMime(req.file.buffer);
  if (!detected) {
    return next(
      new AppError(
        'El archivo no es una imagen válida. Usá JPG, PNG, WEBP o AVIF.',
        422,
        'INVALID_FILE_TYPE'
      )
    );
  }

  req.file.detectedMime = detected;
  return next();
}

module.exports = {
  detectImageMime,
  validateImageUpload,
};
