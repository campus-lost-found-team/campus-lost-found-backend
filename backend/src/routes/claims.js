const express = require('express');
const { myClaims, approveClaim, rejectClaim } = require('../controllers/claimsController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.get('/mine', authenticate, myClaims);
router.put('/:id/approve', authenticate, approveClaim);
router.put('/:id/reject', authenticate, rejectClaim);

module.exports = router;