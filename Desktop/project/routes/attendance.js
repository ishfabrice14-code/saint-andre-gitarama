const express = require('express');
const router = express.Router();
const { isAuthenticated, requireRole } = require('../middleware/auth');
const c = require('../controllers/attendanceController');

router.use(isAuthenticated);

router.get('/my', requireRole('student', 'parent'), c.myAttendance);

router.use(requireRole('super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher', 'transport_manager'));
router.get('/', c.index);
router.get('/history', c.history);
router.get('/qr-sheet', c.qrSheet);
router.post('/register', c.saveRegister);
router.post('/gate', c.gate);
router.get('/qr/:studentId', c.qrToken);

module.exports = router;
