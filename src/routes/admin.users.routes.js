const express = require('express');
const controller = require('../controllers/admin.controller');
const validate = require('../middlewares/validate');
const authorize = require('../middlewares/authorize');
const { ROLES } = require('../config/constants');
const { createUserSchema, updateUserSchema } = require('../validators/admin.user.validator');

const router = express.Router();

router.use(authorize(ROLES.ADMIN));
router.get('/', controller.listUsers);
router.post('/', validate(createUserSchema), controller.createUser);
router.get('/:id', controller.getUser);
router.patch('/:id', validate(updateUserSchema), controller.updateUser);
router.delete('/:id', controller.deleteUser);

module.exports = router;
