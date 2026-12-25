const express = require('express');
const router = express.Router();
const { isAuthenticated, requireRole } = require('../middleware/auth');
const c = require('../controllers/parentsController');

const VIEWERS = ['super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher'];
const MANAGERS = ['super_admin', 'school_admin', 'admin', 'head_teacher'];

router.use(isAuthenticated, requireRole(...VIEWERS));
router.get('/', c.index);
router.post('/link', requireRole(...MANAGERS), c.link);
router.post('/:userId/unlink/:studentId', requireRole(...MANAGERS), c.unlink);

module.exports = router;
