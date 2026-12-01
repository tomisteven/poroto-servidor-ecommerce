const User = require('../models/User');
const { verifyAccessToken } = require('../utils/tokens');

async function optionalAuth(req, res, next) {
  try {
    const cookieToken = req.cookies?.accessToken;
    const header = req.get('authorization');
    const token = cookieToken || (header?.startsWith('Bearer ') ? header.slice(7).trim() : null);
    if (!token) return next();
    const payload = verifyAccessToken(token);
    const user = await User.findById(payload.sub);
    if (user && !user.isBlocked) req.user = user;
    return next();
  } catch (error) {
    return next();
  }
}

module.exports = { optionalAuth };
