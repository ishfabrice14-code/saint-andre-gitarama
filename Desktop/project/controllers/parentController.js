const { query } = require('../config/database');
const Communication = require('../models/Communication');
const Attendance = require('../models/Attendance');
const Exam = require('../models/Exam');
const ReportCard = require('../models/ReportCard');
const Fee = require('../models/Fee');
const Notification = require('../models/Notification');
const Transport = require('../models/Transport');
const { setFlash } = require('../middleware/auth');

async function resolveChild(userId, requestedId, children) {
  const child = children.find((c) => String(c.id) === String(requestedId)) || children[0] || null;
  return child;
}

async function index(req, res, next) {
  try {
    const userId = req.session.user.id;
    const children = await Communication.getChildrenOfParent(userId);
    const child = await resolveChild(userId, req.query.student_id, children);
    const sid = child?.id || null;

    const [attendance, results, cards, invoices, notifications, announcements, buses, feeTypes] = await Promise.all([
      sid ? Attendance.studentHistory(sid) : Promise.resolve({ attendance: [], events: [] }),
      sid ? Exam.getStudentResults(sid) : [],
      sid ? ReportCard.getStudentCards(sid) : [],
      Fee.listInvoices({ studentId: sid || 0, parentUserId: userId }),
      Notification.listForUser(userId, { pageSize: 8 }),
      Communication.listAnnouncements(req.session.user),
      Transport.listBuses(req.session.user),
      Fee.listFeeTypes(),
    ]);

    // Progress series (percentages across published exams)
    const progress = results.map((r) => ({
      label: `${r.exam_name} (${r.term_name})`,
      percentage: Number(r.percentage.toFixed(1)),
      grade: r.grade,
    }));

    const totalDue = invoices.reduce((a, i) => a + Number(i.amount_due), 0);
    const totalPaid = invoices.reduce((a, i) => a + Number(i.amount_paid), 0);
    const balance = invoices.reduce((a, i) => a + Number(i.balance), 0);

    res.render('parent/index', {
      title: 'Parent Portal', activeNav: 'parent',
      children, child, attendance, results, cards, invoices, feeTypes,
      notifications: notifications.rows, announcements, buses,
      progress, finance: { totalDue, totalPaid, balance },
      chartData: {
        progressLabels: JSON.stringify(progress.map((p) => p.label)),
        progressValues: JSON.stringify(progress.map((p) => p.percentage)),
      },
    });
  } catch (err) { next(err); }
}

async function childProfile(req, res, next) {
  try {
    const userId = req.session.user.id;
    const children = await Communication.getChildrenOfParent(userId);
    const child = children.find((c) => String(c.id) === String(req.params.id));
    if (!child) return res.status(403).render('error', { title: 'Access Denied', code: 403, message: 'This student is not linked to your parent account.' });
    const [student, attendance, results, cards, invoices] = await Promise.all([
      query('SELECT s.*, c.name AS class_name, c.section, c.level, c.room, CONCAT(t.first_name, " ", t.last_name) AS class_teacher FROM students s LEFT JOIN classes c ON c.id = s.current_class_id LEFT JOIN teachers t ON t.id = c.class_teacher_id WHERE s.id = ? LIMIT 1', [child.id]).then((r) => r[0]),
      Attendance.studentHistory(child.id),
      Exam.getStudentResults(child.id),
      ReportCard.getStudentCards(child.id),
      Fee.listInvoices({ studentId: child.id, parentUserId: userId }),
    ]);
    const progress = results.map((r) => ({ label: r.exam_name, percentage: Number(r.percentage.toFixed(1)) }));
    res.render('parent/child', {
      title: `${student.first_name} ${student.last_name}`, activeNav: 'parent',
      children, child, student, attendance, results, cards, invoices,
      progress,
      chartData: {
        progressLabels: JSON.stringify(progress.map((p) => p.label)),
        progressValues: JSON.stringify(progress.map((p) => p.percentage)),
      },
    });
  } catch (err) { next(err); }
}

async function updateConsent(req, res, next) {
  try {
    const allow = req.body.consent_transport === '1';
    await query(
      `INSERT INTO parents (user_id, consent_transport, consent_date) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE consent_transport = VALUES(consent_transport), consent_date = VALUES(consent_date)`,
      [req.session.user.id, allow ? 1 : 0, allow ? new Date() : null]
    );
    if (!allow) {
      const [p] = await query('SELECT id FROM parents WHERE user_id = ?', [req.session.user.id]);
      if (p[0]) await query('DELETE FROM bus_parent_access WHERE parent_user_id = ?', [req.session.user.id]);
    }
    setFlash(req, 'success', allow ? 'Transport GPS consent granted.' : 'Transport GPS consent withdrawn and access revoked.');
    res.redirect('/parent');
  } catch (err) { next(err); }
}

module.exports = { index, childProfile, updateConsent };
