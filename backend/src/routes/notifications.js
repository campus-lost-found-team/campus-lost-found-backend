const router = require('express').Router();
const n = require('../controllers/notificationsController');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);                       // every notification route needs a login

router.get('/', n.listNotifications);
router.get('/unread-count', n.unreadCount);
router.patch('/read-all', n.markAllRead);       // must stay above "/:id/read"
router.patch('/:id/read', n.markRead);

module.exports = router;
