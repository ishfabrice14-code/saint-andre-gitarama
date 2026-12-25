const express = require('express');
const router = express.Router();
const { isAuthenticated, requireRole } = require('../middleware/auth');
const { uploadPhotoSafe } = require('../middleware/upload');
const c = require('../controllers/teacherController');

const VIEW = ['super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher'];
const MANAGE = ['super_admin', 'school_admin', 'admin', 'head_teacher'];

router.use(isAuthenticated, requireRole(...VIEW));

router.get('/', c.index);
router.get('/new', requireRole(...MANAGE), c.createForm);
router.post('/new', requireRole(...MANAGE), uploadPhotoSafe, c.store);
router.get('/:id', c.show);
router.get('/:id/edit', requireRole(...MANAGE), c.editForm);
router.post('/:id/edit', requireRole(...MANAGE), uploadPhotoSafe, c.update);
router.post('/:id/status', requireRole(...MANAGE), c.setStatus);
router.post('/:id/delete', requireRole(...MANAGE), c.destroy);

module.exports = router;
