const { body } = require('express-validator');
const Student = require('../models/Student');
const { handleValidation } = require('../middleware/validate');
const { deletePhoto } = require('../middleware/upload');
const { setFlash } = require('../middleware/auth');
const { formatMoney, formatDate } = require('../models/helpers');

const validateStudent = [
  body('first_name').trim().notEmpty().withMessage('First name is required.').isLength({ max: 80 }),
  body('last_name').trim().notEmpty().withMessage('Last name is required.').isLength({ max: 80 }),
  body('gender').isIn(['Male', 'Female']).withMessage('Select a valid gender.'),
  body('date_of_birth').optional({ checkFalsy: true }).isDate().withMessage('Invalid date of birth.'),
  body('email').optional({ checkFalsy: true }).isEmail().withMessage('Invalid email address.'),
  body('guardian_name').trim().notEmpty().withMessage('Guardian name is required.'),
  body('guardian_phone').trim().notEmpty().withMessage('Guardian phone is required.'),
  body('admission_date').optional({ checkFalsy: true }).isDate().withMessage('Invalid admission date.'),
  body('account_username').optional({ checkFalsy: true }).isAlphanumeric().withMessage('Username must be letters and numbers only.'),
  body('account_password').optional({ checkFalsy: true }).isLength({ min: 6 }).withMessage('Password must be at least 6 characters.'),
];

async function index(req, res, next) {
  try {
    const filters = {
      search: String(req.query.search || '').trim(),
      classId: req.query.class_id || '',
      status: req.query.status || '',
      gender: req.query.gender || '',
      page: req.query.page || 1,
      pageSize: 20,
    };
    const [{ rows, paging }, lookups] = await Promise.all([Student.list(filters), Student.getLookups()]);
    res.render('students/index', {
      title: 'Students', activeNav: 'students', rows, paging, filters, lookups,
      formatDate, queryString: req.query,
    });
  } catch (err) { next(err); }
}

async function createForm(req, res, next) {
  try {
    const lookups = await Student.getLookups();
    const suggestedNo = await Student.generateStudentNo();
    res.render('students/form', {
      title: 'Register Student', activeNav: 'students', student: null,
      suggestedNo, lookups, errors: [],
    });
  } catch (err) { next(err); }
}

async function store(req, res, next) {
  try {
    const data = { ...req.body };
    if (req.file) data.photo = req.file.filename;
    const created = await Student.create(data);
    setFlash(req, 'success', `Student registered successfully (${created.student_no}).`);
    res.redirect(`/students/${created.id}`);
  } catch (err) {
    if (req.file) deletePhoto(req.file.filename);
    if (err.code === 'ER_DUP_ENTRY') {
      req.session.flash = { type: 'error', message: 'Duplicate username, email or student record.' };
      return res.redirect('/students/new');
    }
    next(err);
  }
}

async function show(req, res, next) {
  try {
    const student = await Student.findById(req.params.id);
    if (!student) return res.status(404).render('error', { title: 'Student Not Found', code: 404, message: 'This student does not exist.', activeNav: 'students' });
    const [attendance, marks, fees] = await Promise.all([
      Student.getAttendanceSummary(student.id),
      Student.getMarks(student.id),
      Student.getFeeSummary(student.id),
    ]);
    res.render('students/show', {
      title: `${student.first_name} ${student.last_name}`, activeNav: 'students',
      student, attendance, marks, fees, formatMoney, formatDate,
    });
  } catch (err) { next(err); }
}

async function editForm(req, res, next) {
  try {
    const [student, lookups] = await Promise.all([Student.findById(req.params.id), Student.getLookups()]);
    if (!student) return res.status(404).render('error', { title: 'Student Not Found', code: 404, message: 'This student does not exist.', activeNav: 'students' });
    res.render('students/form', {
      title: 'Edit Student', activeNav: 'students', student, suggestedNo: student.student_no,
      lookups, errors: [],
    });
  } catch (err) { next(err); }
}

async function update(req, res, next) {
  try {
    const id = req.params.id;
    const existing = await Student.findById(id);
    if (!existing) return res.status(404).redirect('/students');
    const data = { ...req.body };
    delete data.create_account;
    delete data.account_username;
    delete data.account_email;
    delete data.account_password;
    if (req.file) {
      if (existing.photo) deletePhoto(existing.photo);
      data.photo = req.file.filename;
    }
    await Student.update(id, data);
    setFlash(req, 'success', 'Student information updated.');
    res.redirect(`/students/${id}`);
  } catch (err) {
    if (req.file) deletePhoto(req.file.filename);
    next(err);
  }
}

async function setStatus(req, res, next) {
  try {
    const status = req.body.status;
    if (!['Active', 'Inactive', 'Graduated', 'Transferred'].includes(status)) {
      setFlash(req, 'error', 'Invalid status.');
      return res.redirect('/students');
    }
    await Student.setStatus(req.params.id, status);
    setFlash(req, 'success', `Student marked as ${status}.`);
    res.redirect(req.body.redirect_to || `/students/${req.params.id}`);
  } catch (err) { next(err); }
}

async function destroy(req, res, next) {
  try {
    const student = await Student.findById(req.params.id);
    if (!student) return res.redirect('/students');
    await Student.remove(student.id);
    if (student.photo) deletePhoto(student.photo);
    setFlash(req, 'success', `Student ${student.student_no} deleted.`);
    res.redirect('/students');
  } catch (err) { next(err); }
}

async function apiList(req, res, next) {
  try {
    const { rows } = await Student.list({
      search: String(req.query.search || '').trim(),
      classId: req.query.class_id || '',
      status: 'Active',
      pageSize: 100,
    });
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

module.exports = {
  index,
  createForm,
  store: [validateStudent, handleValidation, store],
  show,
  editForm,
  update: [validateStudent, handleValidation, update],
  setStatus,
  destroy,
  apiList,
};
