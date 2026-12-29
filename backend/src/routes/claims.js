const router = require('express').Router();
const claims = require('../controllers/claimsController');
const { authenticate } = require('../middleware/auth');
const requireAdmin = require('../middleware/admin');

router.get('/mine', authenticate, claims.myClaims);          // must stay above "/:id"

// admin only
router.get('/', authenticate, requireAdmin, claims.listClaims);
router.get('/:id', authenticate, requireAdmin, claims.getClaim);
router.patch('/:id/approve', authenticate, requireAdmin, claims.approveClaim);
router.patch('/:id/reject', authenticate, requireAdmin, claims.rejectClaim);

module.exports = router;
