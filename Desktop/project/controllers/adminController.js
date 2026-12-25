const UserModel = require('../models/UserModel');
const Attendance = require('../models/Attendance');
const Exam = require('../models/Exam');
const Fee = require('../models/Fee');
const Notification = require('../models/Notification');
const ClassModel = require('../models/ClassModel');
const PdfService = require('../services/PdfService');
const { sendExcel, addBanner, styleHeader } = require('../services/ExcelService');
const { setFlash } = require('../middleware/auth');
const { formatDate, formatMoney } = require('../models/helpers');

// ---- Users ----
async function users(req, res, next) {
  try {
    const { rows, paging } = await UserModel.listUsers({
      role: req.query.role || '', search: String(req.query.search || '').trim(), page: req.query.page || 1,
    });
    const roles = await UserModel.listRoles();
    res.render('users/index', { title: 'Users & Roles', activeNav: 'users', rows, paging, roles, filters: { role: req.query.role || '', search: String(req.query.search || '').trim() } });
  } catch (err) { next(err); }
}

async function createUser(req, res, next) {
  try {
    if (String(req.body.password || '').length < 8) {
      setFlash(req, 'error', 'Password must be at least 8 characters.');
      return res.redirect('/users');
    }
    await UserModel.createUser(req.body);
    setFlash(req, 'success', `Account created for ${req.body.full_name}.`);
    res.redirect('/users');
  } catch (err) {
    setFlash(req, 'error', err.code === 'ER_DUP_ENTRY' ? 'Username or email already exists.' : err.message);
    res.redirect('/users');
  }
}

async function updateUser(req, res, next) {
  try {
    await UserModel.updateUser(req.params.id, req.body);
    setFlash(req, 'success', 'User account updated.');
    res.redirect('/users');
  } catch (err) { next(err); }
}

// ---- Audit ----
async function audit(req, res, next) {
  try {
    const { rows, paging } = await UserModel.listAuditLogs({ page: req.query.page || 1, search: String(req.query.search || '').trim() });
    res.render('audit/index', { title: 'Audit Logs', activeNav: 'audit', rows, paging, search: String(req.query.search || '').trim(), formatDate });
  } catch (err) { next(err); }
}

// ---- Exports ----
async function exportsIndex(req, res, next) {
  try {
    const [classes, exams] = await Promise.all([
      ClassModel.listClasses(),
      Exam.listExams(),
    ]);
    res.render('exports/index', {
      title: 'Data Exports', activeNav: 'exports',
      classes, exams,
      date: req.query.date || new Date().toISOString().slice(0, 10),
    });
  } catch (err) { next(err); }
}

async function exportStudentsExcel(req, res, next) {
  try {
    const { query } = require('../config/database');
    const [rows] = await query(
      `SELECT s.student_no, s.first_name, s.last_name, s.gender, s.date_of_birth, s.admission_date,
              c.name AS class_name, c.section, s.guardian_name, s.guardian_phone, s.status
       FROM students s LEFT JOIN classes c ON c.id = s.current_class_id ORDER BY s.student_no`
    );
    await sendExcel(res, 'SAG-Students.xlsx', async (ws) => {
      addBanner(ws, 'STUDENT DIRECTORY', 11);
      ws.addRow(['Student ID', 'First Name', 'Last Name', 'Gender', 'DOB', 'Admission', 'Class', 'Section', 'Guardian', 'Guardian Phone', 'Status']);
      styleHeader(ws.getRow(3));
      rows.forEach((r) => ws.addRow([r.student_no, r.first_name, r.last_name, r.gender, r.date_of_birth, r.admission_date, r.class_name, r.section, r.guardian_name, r.guardian_phone, r.status]));
      ws.columns = [{ width: 16 }, { width: 18 }, { width: 18 }, { width: 10 }, { width: 13 }, { width: 13 }, { width: 16 }, { width: 10 }, { width: 22 }, { width: 18 }, { width: 12 }];
    });
  } catch (err) { next(err); }
}

async function exportAttendanceExcel(req, res, next) {
  try {
    const date = req.query.date || new Date().toISOString().slice(0, 10);
    const rows = await Attendance.getRegister({ date });
    await sendExcel(res, `SAG-Attendance-${date}.xlsx`, async (ws) => {
      addBanner(ws, `ATTENDANCE REGISTER — ${date}`, 6);
      ws.addRow(['Student ID', 'Student', 'Class', 'Status', 'Remark', 'Date']);
      styleHeader(ws.getRow(3));
      rows.forEach((r) => ws.addRow([r.student_no, `${r.first_name} ${r.last_name}`, `${r.class_name || ''} ${r.section || ''}`, r.status || 'Not Marked', r.remark || '', r.attendance_date || date]));
      ws.columns = [{ width: 16 }, { width: 26 }, { width: 18 }, { width: 14 }, { width: 28 }, { width: 14 }];
    });
  } catch (err) { next(err); }
}

async function exportResultsExcel(req, res, next) {
  try {
    const examId = req.query.exam_id || (await Exam.listExams())[0]?.id;
    const classId = req.query.class_id || '';
    const rows = examId ? await Exam.listMarks({ examId, classId }) : [];
    await sendExcel(res, 'SAG-Results.xlsx', async (ws) => {
      addBanner(ws, 'EXAMINATION RESULTS', 9);
      ws.addRow(['Exam', 'Student ID', 'Student', 'Class', 'Subject', 'Score', 'Max', 'Grade', 'Entered By']);
      styleHeader(ws.getRow(3));
      rows.forEach((r) => ws.addRow([r.exam_name, r.student_no, `${r.first_name} ${r.last_name}`, `${r.class_name || ''} ${r.section || ''}`, r.subject_name, r.score, r.max_score, r.grade, r.entered_by_name || '']));
      ws.columns = [{ width: 24 }, { width: 16 }, { width: 24 }, { width: 16 }, { width: 20 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 22 }];
    });
  } catch (err) { next(err); }
}

async function exportStudentsPdf(req, res, next) {
  try {
    const { query } = require('../config/database');
    const [rows] = await query(
      `SELECT s.student_no, s.first_name, s.last_name, s.gender, s.admission_date,
              c.name AS class_name, c.section, s.guardian_name, s.guardian_phone, s.status
       FROM students s LEFT JOIN classes c ON c.id = s.current_class_id ORDER BY s.student_no`
    );
    const doc = new PdfService.PDFDocument({ size: 'A4', margin: 42, bufferPages: true, info: { Title: 'SAINT ANDRÉ GITARAMA Student Directory' } });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="SAG-Student-Directory.pdf"');
    doc.pipe(res);
    PdfService.drawBrand(doc);
    doc.save().fillColor('#0B1F3A').font('Helvetica-Bold').fontSize(13).text('STUDENT DIRECTORY', 42, 120, { align: 'center' }).restore();
    let y = 148;
    const header = () => {
      doc.save().rect(42, y, 511, 22).fill('#0B1F3A').restore();
      doc.save().fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.5)
        .text('ID', 48, y + 6, { width: 88 })
        .text('STUDENT', 138, y + 6, { width: 150 })
        .text('CLASS', 290, y + 6, { width: 90 })
        .text('GUARDIAN', 382, y + 6, { width: 165 })
        .restore();
      y += 22;
    };
    header();
    rows.forEach((r, idx) => {
      if (y > 760) { doc.addPage(); PdfService.drawBrand(doc); y = 120; header(); }
      if (idx % 2 === 0) { doc.save().rect(42, y, 511, 18).fill('#F8FAFC').restore(); }
      doc.save().font('Helvetica').fontSize(8).fillColor('#0B1F3A')
        .text(r.student_no, 48, y + 4, { width: 88 })
        .font('Helvetica-Bold').text(`${r.first_name} ${r.last_name}`, 138, y + 4, { width: 150 })
        .font('Helvetica').text(`${r.class_name || ''} ${r.section || ''}`, 290, y + 4, { width: 90 })
        .text(`${r.guardian_name}`, 382, y + 4, { width: 165 })
        .restore();
      y += 18;
    });
    doc.end();
  } catch (err) { next(err); }
}

async function exportNotificationsExcel(req, res, next) {
  try {
    const { query } = require('../config/database');
    const [rows] = await query(
      `SELECT n.event_type, n.title, n.body, n.status, n.read_at, n.created_at, u.full_name, u.role
       FROM notifications n JOIN users u ON u.id = n.user_id ORDER BY n.id DESC LIMIT 1000`
    );
    await sendExcel(res, 'SAG-Notifications.xlsx', async (ws) => {
      addBanner(ws, 'NOTIFICATION DELIVERY LOG', 8);
      ws.addRow(['Event', 'Title', 'Body', 'Status', 'Read At', 'Sent At', 'Recipient', 'Role']);
      styleHeader(ws.getRow(3));
      rows.forEach((r) => ws.addRow([r.event_type, r.title, r.body, r.status, r.read_at, r.created_at, r.full_name, r.role]));
      ws.columns = [{ width: 22 }, { width: 30 }, { width: 60 }, { width: 12 }, { width: 20 }, { width: 20 }, { width: 24 }, { width: 18 }];
    });
  } catch (err) { next(err); }
}

module.exports = {
  users, createUser, updateUser, audit, exportsIndex,
  exportStudentsExcel, exportAttendanceExcel, exportResultsExcel, exportStudentsPdf, exportNotificationsExcel,
};
