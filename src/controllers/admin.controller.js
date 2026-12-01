const User = require('../models/User');
const Order = require('../models/Order');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');

const ping = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: {
      message: 'Panel de administraciÃ³n conectado.',
      user: {
        id: req.user._id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role,
      },
    },
  });
});

const listUsers = asyncHandler(async (req, res) => {
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
  const search = (req.query.search || '').trim();
  const role = req.query.role;

  const filter = {};

  if (search) {
    const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { name: { $regex: escapedSearch, $options: 'i' } },
      { email: { $regex: escapedSearch, $options: 'i' } },
    ];
  }

  if (role) filter.role = role;

  const [items, total] = await Promise.all([
    User.find(filter)
      .select('-password -refreshTokens -passwordResetTokenHash -passwordResetExpires')
      .sort('-createdAt')
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    User.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: {
      items,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit) || 1,
      },
    },
  });
});

const getUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id)
    .select('-password -refreshTokens -passwordResetTokenHash -passwordResetExpires')
    .lean();
  if (!user) throw new AppError('El usuario no existe.', 404, 'USER_NOT_FOUND');
  res.json({ success: true, data: { user } });
});

const createUser = asyncHandler(async (req, res) => {
  const exists = await User.exists({ email: req.body.email });
  if (exists) throw new AppError('Ya existe una cuenta con ese email.', 409, 'EMAIL_IN_USE');
  const user = await User.create(req.body);
  res.status(201).json({ success: true, data: { user: user.toSafeJSON() } });
});

const updateUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select('+password');
  if (!user) throw new AppError('El usuario no existe.', 404, 'USER_NOT_FOUND');

  const data = { ...req.body };
  if (data.email && data.email !== user.email) {
    const exists = await User.exists({ email: data.email, _id: { $ne: user._id } });
    if (exists) throw new AppError('Ya existe una cuenta con ese email.', 409, 'EMAIL_IN_USE');
  }
  if (String(user._id) === String(req.user._id) && data.role && data.role !== 'admin') {
    throw new AppError('No podés quitarte el rol de administrador.', 422, 'CANNOT_DEMOTE_SELF');
  }
  if (String(user._id) === String(req.user._id) && data.isBlocked === true) {
    throw new AppError('No podés bloquear tu propia cuenta.', 422, 'CANNOT_BLOCK_SELF');
  }
  if (data.password) {
    user.password = data.password;
    delete data.password;
  }
  user.set(data);
  await user.save();
  res.json({ success: true, data: { user: user.toSafeJSON() } });
});

const deleteUser = asyncHandler(async (req, res) => {
  if (String(req.params.id) === String(req.user._id)) {
    throw new AppError('No podés eliminar tu propia cuenta.', 422, 'CANNOT_DELETE_SELF');
  }
  const user = await User.findById(req.params.id);
  if (!user) throw new AppError('El usuario no existe.', 404, 'USER_NOT_FOUND');

  const orders = await Order.countDocuments({
    $or: [{ user: user._id }, { 'customer.email': user.email }],
  });

  if (orders > 0) {
    user.isBlocked = true;
    user.blockedReason = 'Cuenta desactivada desde el panel.';
    user.refreshTokens = [];
    await user.save();
    return res.json({
      success: true,
      data: { user: user.toSafeJSON(), deactivated: true, message: 'La cuenta tiene pedidos y fue desactivada en lugar de eliminarse.' },
    });
  }

  await user.deleteOne();
  return res.json({ success: true, data: { id: user._id.toString(), deleted: true } });
});

module.exports = { ping, listUsers, getUser, createUser, updateUser, deleteUser };
