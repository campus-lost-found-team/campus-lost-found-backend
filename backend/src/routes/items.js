const router = require('express').Router();
const items = require('../controllers/itemsController');
const claims = require('../controllers/claimsController');
const { authenticate, optionalAuth } = require('../middleware/auth');
const requireAdmin = require('../middleware/admin');
const { uploadImage } = require('../middleware/upload');

// public (a logged-in user or admin sees a little more)
router.get('/', optionalAuth, items.listItems);
router.get('/:id', optionalAuth, items.getItem);

// logged-in users. "authenticate" comes BEFORE "uploadImage" so strangers cannot upload files.
router.post('/', authenticate, uploadImage, items.createItem);
router.put('/:id', authenticate, items.updateItem);
router.delete('/:id', authenticate, items.deleteItem);
router.post('/:id/image', authenticate, uploadImage, items.uploadItemImage);
router.post('/:id/claims', authenticate, claims.createClaim);

// admin only
router.patch('/:id/returned', authenticate, requireAdmin, items.markReturned);
router.get('/:id/claims', authenticate, requireAdmin, claims.listItemClaims);

module.exports = router;
