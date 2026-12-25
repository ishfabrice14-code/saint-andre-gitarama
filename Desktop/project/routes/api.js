const express = require('express');
const router = express.Router();
const { isAuthenticated, requireRole, requirePermission } = require('../middleware/auth');
const studentController = require('../controllers/studentController');
const teacherController = require('../controllers/teacherController');
const attendanceController = require('../controllers/attendanceController');
const notificationController = require('../controllers/notificationController');
const transportController = require('../controllers/transportController');
const Exam = require('../models/Exam');
const Fee = require('../models/Fee');

router.use(isAuthenticated);

router.get('/students', requireRole('super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher', 'accountant', 'transport_manager'), studentController.apiList);
router.get('/teachers', requireRole('super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher'), teacherController.apiList);

// Gate check-in / check-out (exact timestamps, duplicate prevention, parent notification)
router.post('/attendance/gate', requireRole('super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher', 'transport_manager'), attendanceController.gate);
router.get('/attendance/qr/:studentId', requireRole('super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher', 'transport_manager'), attendanceController.qrToken);

// Notifications & FCM device registration
router.get('/notifications/unread', notificationController.apiUnread);
router.post('/notifications/:id/read', notificationController.markRead);
router.post('/notifications/fcm-token', notificationController.registerToken);

// Authorized bus GPS updates & live locations
router.post('/transport/buses/:id/location', requirePermission('transport.manage'), transportController.updateLocation);
router.get('/transport/buses/:id/locations', requireRole('super_admin', 'school_admin', 'admin', 'transport_manager', 'head_teacher', 'parent'), transportController.apiLocations);

router.get('/results', requireRole('student', 'parent'), async (req, res, next) => {
  try {
    const [{ query }] = [require('../config/database')];
    let sid = req.query.student_id;
    if (req.session.user.role === 'student') {
      const [r] = await query('SELECT id FROM students WHERE user_id = ? LIMIT 1', [req.session.user.id]);
      sid = r[0]?.id;
    } else {
      const Communication = require('../models/Communication');
      const children = await Communication.getChildrenOfParent(req.session.user.id);
      if (!children.some((c) => String(c.id) === String(sid))) sid = children[0]?.id;
    }
    res.json({ success: true, data: sid ? await Exam.getStudentResults(sid) : [] });
  } catch (err) { next(err); }
});

router.get('/fees', requireRole('super_admin', 'school_admin', 'admin', 'accountant', 'head_teacher', 'parent'), async (req, res, next) => {
  try {
    const parentUserId = req.session.user.role === 'parent' ? req.session.user.id : null;
    const invoices = await Fee.listInvoices({ studentId: req.query.student_id || '', parentUserId });
    res.json({ success: true, data: invoices });
  } catch (err) { next(err); }
});

module.exports = router;
