const express = require('express');
const router = express.Router();
const { isAuthenticated, requireRole } = require('../middleware/auth');
const c = require('../controllers/parentController');

router.use(isAuthenticated, requireRole('parent'));
router.get('/', c.index);
router.get('/child/:id', c.childProfile);
router.post('/consent', c.updateConsent);

module.exports = router;
