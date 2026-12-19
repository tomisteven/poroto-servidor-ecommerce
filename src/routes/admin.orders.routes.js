const express = require('express');
const controller = require('../controllers/admin.order.controller');
const validate = require('../middlewares/validate');
const authorize = require('../middlewares/authorize');
const { ROLES } = require('../config/constants');
const { orderStatusSchema } = require('../validators/order.validator');

const router = express.Router();
const editorOnly = authorize(ROLES.ADMIN, ROLES.EDITOR);

router.get('/orders', controller.list);
router.post('/orders/expire', controller.expire);
router.get('/orders/:id', controller.get);
router.patch('/orders/:id', validate(orderStatusSchema), controller.update);
router.delete('/orders/:id', editorOnly, controller.remove);

module.exports = router;
