const express = require('express');
const router = express.Router();
const { isAuthenticated, requireRole } = require('../middleware/auth');
const c = require('../controllers/communicationController');

router.use(['/messages', '/announcements'], isAuthenticated);

router.get('/messages', c.messages);
router.post('/messages', c.sendMessage);
router.post('/messages/:id/read', c.markMessageRead);

router.get('/announcements', c.announcements);
router.post('/announcements', requireRole('super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher', 'accountant'), c.createAnnouncement);
router.post('/announcements/:id/delete', requireRole('super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher'), c.deleteAnnouncement);

module.exports = router;
