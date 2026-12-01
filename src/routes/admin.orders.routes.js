const express = require('express');
const controller = require('../controllers/admin.order.controller');
const validate = require('../middlewares/validate');
const { orderStatusSchema } = require('../validators/order.validator');

const router = express.Router();

router.get('/orders', controller.list);
router.post('/orders/expire', controller.expire);
router.get('/orders/:id', controller.get);
router.patch('/orders/:id', validate(orderStatusSchema), controller.update);

module.exports = router;
