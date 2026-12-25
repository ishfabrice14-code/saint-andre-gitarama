const Attendance = require('../models/Attendance');
const ClassModel = require('../models/ClassModel');
const { setFlash } = require('../middleware/auth');
const { formatDate } = require('../models/helpers');

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function index(req, res, next) {
  try {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : todayStr();
    const classId = req.query.class_id || '';
    const search = String(req.query.search || '').trim();
    const [rows, summary, classes] = await Promise.all([
      Attendance.getRegister({ date, classId, search }),
      Attendance.summary(date),
      ClassModel.listClasses({ yearId: (await ClassModel.getLookups()).years.find(y => y.is_current)?.id || '' }),
    ]);
    res.render('attendance/index', {
      title: 'Attendance & Gate', activeNav: 'attendance',
      rows, summary, classes, filters: { date, class_id: classId, search }, formatDate,
    });
  } catch (err) { next(err); }
}

async function history(req, res, next) {
  try {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : todayStr();
    const search = String(req.query.search || '').trim();
    const events = await Attendance.listEvents({ date, search });
    res.render('attendance/history', { title: 'Gate Log', activeNav: 'attendance', events, filters: { date, search }, formatDate });
  } catch (err) { next(err); }
}

function bracketValues(body, name) {
  const out = {};
  const re = new RegExp(`^${name}\\[(\\d+)\\]$`);
  for (const [key, value] of Object.entries(body || {})) {
    const flat = key.match(re);
    if (flat) out[flat[1]] = value;
  }
  const nested = body && body[name];
  if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
    for (const [id, value] of Object.entries(nested)) out[id] = value;
  }
  return out;
}

async function saveRegister(req, res, next) {
  try {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.body.date || '') ? req.body.date : todayStr();
    const statuses = bracketValues(req.body, 'status');
    const remarks = bracketValues(req.body, 'remark');
    const items = Object.keys(statuses).map((studentId) => ({
      student_id: studentId, status: statuses[studentId], remark: remarks[studentId] || '',
    }));
    const count = await Attendance.bulkUpsert(items, {
      date, classId: req.body.class_id || null, recordedBy: req.session.user.id,
    });
    setFlash(req, 'success', `Saved attendance for ${count} student(s) on ${date}.`);
    res.redirect(`/attendance?date=${date}${req.body.class_id ? '&class_id=' + encodeURIComponent(req.body.class_id) : ''}`);
  } catch (err) { next(err); }
}

async function gate(req, res, next) {
  try {
    const eventType = req.body.event_type;
    let result;
    if (req.body.qr_payload) {
      result = await Attendance.verifyQrPayload(req.body.qr_payload, eventType, req.session.user.id);
    } else {
      result = await Attendance.recordGateEvent({
        studentId: req.body.student_id || null,
        studentNo: req.body.student_no || null,
        eventType,
        method: req.body.method || 'staff',
        recordedBy: req.session.user.id,
      });
    }
    const name = `${result.student.first_name} ${result.student.last_name}`;
    if (req.path.startsWith('/api/')) {
      return res.json({
        success: !result.duplicate,
        duplicate: Boolean(result.duplicate),
        message: result.duplicate
          ? `Duplicate prevented: ${name} already has a ${eventType} record today.`
          : result.eventType === 'arrival'
            ? `${name} arrived at ${result.time.slice(11, 16)} — parent notified.`
            : `${name} departed at ${result.time.slice(11, 16)} — parent notified.`,
        data: result,
      });
    }
    setFlash(req, result.duplicate ? 'error' : 'success',
      result.duplicate
        ? `Duplicate prevented: ${name} already has a ${eventType} record today.`
        : `${name} ${eventType} recorded at ${result.time.slice(11, 16)}. Parent notified.`);
    res.redirect('/attendance/history');
  } catch (err) {
    if (req.path.startsWith('/api/')) {
      return res.status(400).json({ success: false, message: err.message });
    }
    setFlash(req, 'error', err.message);
    res.redirect('/attendance');
  }
}

async function qrToken(req, res, next) {
  try {
    const qr = await Attendance.createQrToken(req.params.studentId, req.session.user.id);
    res.json({ success: true, data: qr });
  } catch (err) { next(err); }
}

async function qrSheet(req, res, next) {
  try {
    const sheet = await Attendance.generateQrSheet(req.query.class_id || null, req.session.user.id);
    const classes = await ClassModel.listClasses();
    res.render('attendance/qr-sheet', { title: 'QR Attendance Codes', activeNav: 'attendance', sheet, classes, classId: req.query.class_id || '' });
  } catch (err) { next(err); }
}

// Parent & student attendance view
async function myAttendance(req, res, next) {
  try {
    const user = req.session.user;
    let studentId = req.query.student_id;
    if (user.role === 'student') {
      const [rows] = await require('../config/database').query('SELECT id FROM students WHERE user_id = ? LIMIT 1', [user.id]);
      studentId = rows[0]?.id;
    } else {
      const [allowed] = await require('../config/database').query(
        `SELECT s.id FROM students s WHERE s.parent_user_id = ?
         UNION SELECT ps.student_id FROM parent_students ps JOIN parents p ON p.id = ps.parent_id WHERE p.user_id = ?`,
        [user.id, user.id]
      );
      if (!allowed.some((r) => String(r.id) === String(studentId))) studentId = allowed[0]?.id;
    }
    const history = studentId ? await Attendance.studentHistory(studentId) : { attendance: [], events: [] };
    res.render('attendance/my', { title: 'My Attendance', activeNav: 'attendance', history, studentId });
  } catch (err) { next(err); }
}

module.exports = { index, history, saveRegister, gate, qrToken, qrSheet, myAttendance };
