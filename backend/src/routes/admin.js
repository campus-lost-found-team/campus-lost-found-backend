const router = require('express').Router();
const admin = require('../controllers/adminController');
const { authenticate } = require('../middleware/auth');
const requireAdmin = require('../middleware/admin');

router.use(authenticate, requireAdmin);         // everything here is for admins only

router.get('/dashboard', admin.dashboard);
router.get('/users', admin.listUsers);
router.patch('/users/:id/role', admin.setUserRole);
router.post('/telegram/test', admin.telegramTest);

module.exports = router;
