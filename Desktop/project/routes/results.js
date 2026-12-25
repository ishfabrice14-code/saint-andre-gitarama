const express = require('express');
const router = express.Router();
const { isAuthenticated, requireRole } = require('../middleware/auth');
const c = require('../controllers/examController');

router.use(isAuthenticated, requireRole('student', 'parent'));
router.get('/my', c.myResults);

module.exports = router;
