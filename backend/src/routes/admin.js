const router = require('express').Router();
const settings = require('../controllers/settingsController');
const admin = require('../controllers/adminController');
const { authenticate } = require('../middleware/auth');
const requireAdmin = require('../middleware/admin');

router.use(authenticate, requireAdmin);         // everything here is for admins only

router.get('/dashboard', admin.dashboard);
router.put('/settings', settings.save);
router.post('/users/:id/reset', settings.resetPassword);
router.get('/users', admin.listUsers);
router.patch('/users/:id/role', admin.setUserRole);
router.post('/telegram/test', admin.telegramTest);

module.exports = router;
