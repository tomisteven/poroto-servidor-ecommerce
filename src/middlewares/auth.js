const User = require('../models/User');
const AppError = require('../utils/AppError');
const { verifyAccessToken } = require('../utils/tokens');

function extractToken(req) {
  const cookieToken = req.cookies?.accessToken;
  if (cookieToken) return cookieToken;

  const header = req.get('authorization');
  if (header && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }

  return null;
}

async function authenticate(req, res, next) {
  try {
    const token = extractToken(req);

    if (!token) {
      throw new AppError('Necesitás iniciar sesión.', 401, 'UNAUTHENTICATED');
    }

    const payload = verifyAccessToken(token);
    const user = await User.findById(payload.sub);

    if (!user) {
      throw new AppError('La cuenta ya no existe.', 401, 'USER_NOT_FOUND');
    }

    if (user.isBlocked) {
      throw new AppError('Tu cuenta está bloqueada. Contactanos por WhatsApp.', 403, 'USER_BLOCKED');
    }

    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = { authenticate };
