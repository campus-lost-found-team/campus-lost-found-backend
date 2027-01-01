const router = require('express').Router();
const { register, login, me, updateMe, changePassword } = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');
const { uploadImage } = require('../middleware/upload');
const settings = require('../controllers/settingsController');
const { authLimiter } = require('../middleware/rateLimit');

router.post('/register', authLimiter, register);
router.post('/login', authLimiter, login);
router.post('/forgot', authLimiter, settings.forgot);
router.get('/me', authenticate, me);
router.put('/me', authenticate, uploadImage, updateMe);
router.put('/password', authLimiter, authenticate, changePassword);

module.exports = router;
