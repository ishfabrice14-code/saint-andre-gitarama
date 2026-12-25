const express = require('express');
const router = express.Router();
const { isAuthenticated, requireRole } = require('../middleware/auth');
const { uploadPhotoSafe } = require('../middleware/upload');
const c = require('../controllers/studentController');

const STAFF = ['super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher', 'accountant', 'transport_manager'];
const MANAGERS = ['super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher'];

router.use(isAuthenticated, requireRole(...STAFF));

router.get('/', c.index);
router.get('/api/list', c.apiList);
router.get('/new', requireRole(...MANAGERS), c.createForm);
router.post('/new', requireRole(...MANAGERS), uploadPhotoSafe, c.store);
router.get('/:id', c.show);
router.get('/:id/edit', requireRole(...MANAGERS), c.editForm);
router.post('/:id/edit', requireRole(...MANAGERS), uploadPhotoSafe, c.update);
router.post('/:id/status', requireRole(...MANAGERS), c.setStatus);
router.post('/:id/delete', requireRole('super_admin', 'school_admin', 'admin', 'head_teacher'), c.destroy);

module.exports = router;
