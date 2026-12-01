const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const AppError = require('./AppError');

const ISSUER = 'poroto-petshop-api';

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      type: 'access',
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRES, issuer: ISSUER }
  );
}

function signRefreshToken(user, jti) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      jti,
      type: 'refresh',
    },
    env.JWT_REFRESH_SECRET,
    { expiresIn: env.JWT_REFRESH_EXPIRES, issuer: ISSUER }
  );
}

function verifyAccessToken(token) {
  try {
    return jwt.verify(token, env.JWT_ACCESS_SECRET, { issuer: ISSUER });
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw new AppError('La sesión expiró', 401, 'TOKEN_EXPIRED');
    }
    throw new AppError('Token de acceso inválido', 401, 'INVALID_TOKEN');
  }
}

function verifyRefreshToken(token) {
  try {
    return jwt.verify(token, env.JWT_REFRESH_SECRET, { issuer: ISSUER });
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw new AppError('La sesión expiró. Volvé a iniciar sesión.', 401, 'REFRESH_EXPIRED');
    }
    throw new AppError('Sesión inválida. Volvé a iniciar sesión.', 401, 'INVALID_REFRESH');
  }
}

async function issueSession(user, req) {
  const jti = crypto.randomUUID();
  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user, jti);
  const decoded = jwt.decode(refreshToken);
  const now = new Date();

  if (!Array.isArray(user.refreshTokens)) {
    user.refreshTokens = [];
  }

  const activeTokens = user.refreshTokens
    .filter((entry) => entry.expiresAt > now)
    .slice(-9);

  activeTokens.push({
    tokenHash: hashToken(refreshToken),
    expiresAt: new Date(decoded.exp * 1000),
    ip: req?.ip || '',
    userAgent: req?.get?.('user-agent') || '',
  });

  user.refreshTokens = activeTokens;
  await user.save();

  return { accessToken, refreshToken };
}

module.exports = {
  ISSUER,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  issueSession,
};
