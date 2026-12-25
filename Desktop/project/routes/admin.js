const express = require('express');
const router = express.Router();
const { isAuthenticated, requireRole } = require('../middleware/auth');
const c = require('../controllers/adminController');

router.use(['/users', '/audit', '/exports'], isAuthenticated);

router.get('/users', requireRole('super_admin', 'school_admin', 'admin'), c.users);
router.post('/users', requireRole('super_admin', 'school_admin', 'admin'), c.createUser);
router.post('/users/:id/edit', requireRole('super_admin', 'school_admin', 'admin'), c.updateUser);

router.get('/audit', requireRole('super_admin', 'school_admin', 'admin'), c.audit);

router.get('/exports', requireRole('super_admin', 'school_admin', 'admin', 'head_teacher', 'accountant'), c.exportsIndex);
router.get('/exports/students.xlsx', requireRole('super_admin', 'school_admin', 'admin', 'head_teacher', 'accountant'), c.exportStudentsExcel);
router.get('/exports/students.pdf', requireRole('super_admin', 'school_admin', 'admin', 'head_teacher', 'accountant'), c.exportStudentsPdf);
router.get('/exports/attendance.xlsx', requireRole('super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher', 'accountant'), c.exportAttendanceExcel);
router.get('/exports/results.xlsx', requireRole('super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher', 'accountant'), c.exportResultsExcel);
router.get('/exports/notifications.xlsx', requireRole('super_admin', 'school_admin', 'admin', 'head_teacher'), c.exportNotificationsExcel);

module.exports = router;
