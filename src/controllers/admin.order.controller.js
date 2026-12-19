const asyncHandler = require('../utils/asyncHandler');
const orderService = require('../services/order.service');

const list = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await orderService.listAdminOrders(req.query) });
});

const get = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { order: await orderService.getAdminOrder(req.params.id) } });
});

const update = asyncHandler(async (req, res) => {
  const order = await orderService.updateOrderStatus(req.params.id, req.body, req.user);
  res.json({ success: true, data: { order } });
});

const remove = asyncHandler(async (req, res) => {
  const data = await orderService.deleteCancelledOrder(req.params.id);
  res.json({ success: true, data });
});

const expire = asyncHandler(async (req, res) => {
  const count = await orderService.expirePendingOrders();
  res.json({ success: true, data: { expired: count } });
});

module.exports = { list, get, update, remove, expire };
