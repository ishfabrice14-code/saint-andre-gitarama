const express = require('express');
const router = express.Router();
const { isAuthenticated, requireRole, requirePermission } = require('../middleware/auth');
const c = require('../controllers/reportController');

router.use(isAuthenticated);

router.get('/:id/pdf', c.downloadPdf);
router.get('/:id', c.view);

router.use(requireRole('super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher', 'accountant', 'parent', 'student'));
router.get('/', c.index);

router.post('/generate', requirePermission('reports.generate'), c.generate);
router.post('/publish', requirePermission('reports.generate'), c.publish);
router.post('/:id/publish', requirePermission('reports.generate'), c.publish);

module.exports = router;
