const crypto = require('crypto');
const bcrypt = require('bcrypt');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const env = require('../config/env');
const {
  hashToken,
  verifyRefreshToken,
  issueSession,
} = require('../utils/tokens');
const { normalizeEmail, normalizeDni, normalizePhone } = require('../utils/identity');
const { claimGuestRecords } = require('./customerLink.service');
const { logAudit } = require('./audit.service');
const { sendPasswordReset } = require('./email.service');

// Hash ficticio (coste 12) para igualar el tiempo de respuesta cuando el
// identificador no existe y no filtrar qué cuentas están registradas.
const DUMMY_PASSWORD_HASH =
  '$2b$12$AXIMhm.0ShidSvPPvc3UzO.4MvF1dEu/uGkJJTX6f6juRtkDny63y';

function sanitizeUser(user) {
  if (user && typeof user.toSafeJSON === 'function') {
    return user.toSafeJSON();
  }
  return user;
}

function buildIdentityQuery({ email, phone, dni }) {
  const or = [];
  if (email) or.push({ email });
  if (phone) or.push({ phoneNormalized: phone });
  if (dni) or.push({ dniNormalized: dni });
  return or;
}

function findUserByIdentifier(rawIdentifier) {
  const raw = String(rawIdentifier || '').trim();
  if (!raw) return null;

  if (raw.includes('@')) {
    return User.findOne({ email: raw.toLowerCase() }).select('+password');
  }

  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  const dni = normalizeDni(raw);
  const phone = normalizePhone(raw);
  const or = [];
  if (dni && digits.length >= 6 && dni.length <= 9) {
    or.push({ dniNormalized: dni });
  }
  if (phone && digits.length >= 8) {
    or.push({ phoneNormalized: phone });
  }
  if (!or.length) return null;

  return User.findOne({ $or: or }).select('+password');
}

async function register({ name, email, password, phone, dni }, req) {
  const normalizedEmail = normalizeEmail(email);
  const normalizedPhone = normalizePhone(phone);
  const normalizedDni = normalizeDni(dni);
  const or = buildIdentityQuery({
    email: normalizedEmail,
    phone: normalizedPhone,
    dni: normalizedDni,
  });

  if (or.length) {
    const existing = await User.findOne({ $or: or });
    if (existing) {
      if (normalizedEmail && existing.email === normalizedEmail) {
        throw new AppError('Ya existe una cuenta con ese email.', 409, 'EMAIL_IN_USE');
      }
      if (normalizedDni && existing.dniNormalized === normalizedDni) {
        throw new AppError(
          'Ya existe una cuenta con ese DNI. Probá iniciar sesión.',
          409,
          'DNI_IN_USE'
        );
      }
      throw new AppError(
        'Ya existe una cuenta con ese teléfono. Probá iniciar sesión.',
        409,
        'PHONE_IN_USE'
      );
    }
  }

  const user = await User.create({
    name,
    email: normalizedEmail || undefined,
    password,
    phone: String(phone || '').trim(),
    dni: String(dni || '').trim(),
    role: 'customer',
  });

  await claimGuestRecords(user);
  const tokens = await issueSession(user, req);

  await logAudit({
    req,
    user,
    action: 'register',
    moduleName: 'auth',
    entity: 'User',
    entityId: user._id,
  });

  return { user: sanitizeUser(user), tokens };
}

async function login({ email, identifier, password }, req) {
  const rawIdentifier = String(identifier || email || '').trim();
  if (!rawIdentifier) {
    throw new AppError('Ingresá tu DNI, teléfono o email.', 422, 'IDENTIFIER_REQUIRED');
  }

  const user = await findUserByIdentifier(rawIdentifier);
  const passwordMatches = user
    ? await user.comparePassword(password)
    : await bcrypt.compare(password, DUMMY_PASSWORD_HASH).catch(() => false);

  if (!user || !passwordMatches) {
    throw new AppError(
      'Los datos de ingreso o la contraseña son incorrectos.',
      401,
      'INVALID_CREDENTIALS'
    );
  }

  if (user.isBlocked) {
    throw new AppError(
      'Tu cuenta está bloqueada. Contactanos por WhatsApp para más información.',
      403,
      'USER_BLOCKED'
    );
  }

  user.lastLoginAt = new Date();
  await claimGuestRecords(user);
  const tokens = await issueSession(user, req);

  await logAudit({
    req,
    user,
    action: 'login',
    moduleName: 'auth',
    entity: 'User',
    entityId: user._id,
  });

  return { user: sanitizeUser(user), tokens };
}

async function refresh(refreshToken, req) {
  if (!refreshToken) {
    throw new AppError('No hay una sesión activa.', 401, 'NO_REFRESH_TOKEN');
  }

  const payload = verifyRefreshToken(refreshToken);
  const user = await User.findById(payload.sub);

  if (!user) {
    throw new AppError('La cuenta ya no existe.', 401, 'USER_NOT_FOUND');
  }

  if (user.isBlocked) {
    throw new AppError('Tu cuenta está bloqueada.', 403, 'USER_BLOCKED');
  }

  const tokenHash = hashToken(refreshToken);
  const now = new Date();
  const storedToken = user.refreshTokens.find(
    (entry) => entry.tokenHash === tokenHash && entry.expiresAt > now
  );

  if (!storedToken) {
    // Posible reutilización de un refresh token: se revocan todas las sesiones.
    user.refreshTokens = [];
    await user.save();
    throw new AppError('Sesión inválida. Volvé a iniciar sesión.', 401, 'REFRESH_REUSE');
  }

  user.refreshTokens = user.refreshTokens.filter(
    (entry) => entry.tokenHash !== tokenHash && entry.expiresAt > now
  );

  await claimGuestRecords(user);
  const tokens = await issueSession(user, req);

  return { user: sanitizeUser(user), tokens };
}

async function logout(refreshToken) {
  if (!refreshToken) return;

  try {
    const payload = verifyRefreshToken(refreshToken);
    const user = await User.findById(payload.sub);

    if (user) {
      const tokenHash = hashToken(refreshToken);
      user.refreshTokens = user.refreshTokens.filter(
        (entry) => entry.tokenHash !== tokenHash
      );
      await user.save();
    }
  } catch (error) {
    // Un token inválido o vencido no debe impedir cerrar sesión.
  }
}

async function forgotPassword(email) {
  const user = await User.findOne({ email: email.toLowerCase().trim() });
  const genericMessage =
    'Si el email está registrado, vas a recibir un enlace para restablecer tu contraseña.';

  if (!user) {
    return { message: genericMessage };
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  user.passwordResetTokenHash = hashToken(rawToken);
  user.passwordResetExpires = new Date(Date.now() + 60 * 60 * 1000);
  await user.save();

  await sendPasswordReset({ to: user.email, name: user.name, token: rawToken }).catch(() => {});

  // El token sólo se devuelve en desarrollo para poder probar el flujo.
  if (env.NODE_ENV !== 'production') {
    return { message: genericMessage, resetToken: rawToken };
  }

  return { message: genericMessage };
}

async function resetPassword({ token, password }) {
  const tokenHash = hashToken(token);

  const user = await User.findOne({
    passwordResetTokenHash: tokenHash,
    passwordResetExpires: { $gt: new Date() },
  }).select('+password +passwordResetTokenHash +passwordResetExpires');

  if (!user) {
    throw new AppError(
      'El enlace para restablecer la contraseña es inválido o expiró.',
      400,
      'INVALID_RESET_TOKEN'
    );
  }

  user.password = password;
  user.passwordResetTokenHash = undefined;
  user.passwordResetExpires = undefined;
  user.refreshTokens = [];
  await user.save();

  return { message: 'Tu contraseña se actualizó correctamente.' };
}

module.exports = {
  register,
  login,
  refresh,
  logout,
  forgotPassword,
  resetPassword,
  sanitizeUser,
};
