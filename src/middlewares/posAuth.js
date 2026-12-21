const env = require('../config/env');
const AppError = require('../utils/AppError');
const { timingSafeEqualStrings } = require('../utils/safeCompare');

const posAuth = (req, res, next) => {
  const key = env.POS_SYNC_API_KEY;

  if (!key) {
    return next(new AppError('POS_SYNC_API_KEY no configurada en el servidor', 503));
  }

  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return next(new AppError('Token de acceso requerido', 401, 'MISSING_TOKEN'));
  }

  const token = authHeader.slice(7).trim();
  if (!token || !timingSafeEqualStrings(token, key)) {
    return next(new AppError('Token inválido', 401, 'INVALID_TOKEN'));
  }

  next();
};

module.exports = posAuth;
