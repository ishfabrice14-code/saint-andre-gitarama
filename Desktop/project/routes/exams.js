const express = require('express');
const router = express.Router();
const { isAuthenticated, requireRole } = require('../middleware/auth');
const c = require('../controllers/examController');

router.use(isAuthenticated);

router.get('/my', requireRole('student', 'parent'), c.myResults);

router.use(requireRole('super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher'));
router.get('/', c.index);
router.post('/', c.create);
router.get('/:id', c.show);
router.post('/:id/edit', c.update);
router.post('/:id/delete', c.remove);
router.post('/:id/marks', c.saveMarks);
router.post('/:id/publish', c.publish);

module.exports = router;
