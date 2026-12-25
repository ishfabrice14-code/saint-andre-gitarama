const { body } = require('express-validator');
const Teacher = require('../models/Teacher');
const { handleValidation } = require('../middleware/validate');
const { deletePhoto } = require('../middleware/upload');
const { setFlash } = require('../middleware/auth');
const { formatDate } = require('../models/helpers');

const validateTeacher = [
  body('first_name').trim().notEmpty().withMessage('First name is required.').isLength({ max: 80 }),
  body('last_name').trim().notEmpty().withMessage('Last name is required.').isLength({ max: 80 }),
  body('gender').isIn(['Male', 'Female']).withMessage('Select a valid gender.'),
  body('date_of_birth').optional({ checkFalsy: true }).isDate().withMessage('Invalid date of birth.'),
  body('email').optional({ checkFalsy: true }).isEmail().withMessage('Invalid email address.'),
  body('hire_date').optional({ checkFalsy: true }).isDate().withMessage('Invalid hire date.'),
  body('account_username').optional({ checkFalsy: true }).isAlphanumeric().withMessage('Username must be letters and numbers only.'),
  body('account_password').optional({ checkFalsy: true }).isLength({ min: 6 }).withMessage('Password must be at least 6 characters.'),
];

async function index(req, res, next) {
  try {
    const filters = {
      search: String(req.query.search || '').trim(),
      status: req.query.status || '',
      page: req.query.page || 1,
      pageSize: 20,
    };
    const { rows, paging } = await Teacher.list(filters);
    res.render('teachers/index', { title: 'Teachers', activeNav: 'teachers', rows, paging, filters, formatDate });
  } catch (err) { next(err); }
}

async function createForm(req, res, next) {
  try {
    const suggestedNo = await Teacher.generateEmployeeNo();
    res.render('teachers/form', { title: 'Register Teacher', activeNav: 'teachers', teacher: null, suggestedNo });
  } catch (err) { next(err); }
}

async function store(req, res, next) {
  try {
    const data = { ...req.body };
    if (req.file) data.photo = req.file.filename;
    const created = await Teacher.create(data);
    setFlash(req, 'success', `Teacher registered (${created.employee_no}).`);
    res.redirect(`/teachers/${created.id}`);
  } catch (err) {
    if (req.file) deletePhoto(req.file.filename);
    if (err.code === 'ER_DUP_ENTRY') {
      setFlash(req, 'error', 'Duplicate username or email address.');
      return res.redirect('/teachers/new');
    }
    next(err);
  }
}

async function show(req, res, next) {
  try {
    const teacher = await Teacher.findById(req.params.id);
    if (!teacher) return res.status(404).render('error', { title: 'Teacher Not Found', code: 404, message: 'This teacher does not exist.', activeNav: 'teachers' });
    const assignments = await Teacher.getAssignments(teacher.id);
    res.render('teachers/show', { title: `${teacher.first_name} ${teacher.last_name}`, activeNav: 'teachers', teacher, assignments, formatDate });
  } catch (err) { next(err); }
}

async function editForm(req, res, next) {
  try {
    const teacher = await Teacher.findById(req.params.id);
    if (!teacher) return res.status(404).redirect('/teachers');
    res.render('teachers/form', { title: 'Edit Teacher', activeNav: 'teachers', teacher, suggestedNo: teacher.employee_no });
  } catch (err) { next(err); }
}

async function update(req, res, next) {
  try {
    const existing = await Teacher.findById(req.params.id);
    if (!existing) return res.redirect('/teachers');
    const data = { ...req.body };
    delete data.create_account; delete data.account_username; delete data.account_email; delete data.account_password;
    if (req.file) {
      if (existing.photo) deletePhoto(existing.photo);
      data.photo = req.file.filename;
    }
    await Teacher.update(req.params.id, data);
    setFlash(req, 'success', 'Teacher profile updated.');
    res.redirect(`/teachers/${req.params.id}`);
  } catch (err) {
    if (req.file) deletePhoto(req.file.filename);
    next(err);
  }
}

async function setStatus(req, res, next) {
  try {
    if (!['Active', 'Inactive'].includes(req.body.status)) {
      setFlash(req, 'error', 'Invalid status.');
      return res.redirect('/teachers');
    }
    await Teacher.setStatus(req.params.id, req.body.status);
    setFlash(req, 'success', `Teacher marked as ${req.body.status}.`);
    res.redirect(`/teachers/${req.params.id}`);
  } catch (err) { next(err); }
}

async function destroy(req, res, next) {
  try {
    const teacher = await Teacher.findById(req.params.id);
    if (!teacher) return res.redirect('/teachers');
    await Teacher.remove(teacher.id);
    if (teacher.photo) deletePhoto(teacher.photo);
    setFlash(req, 'success', `Teacher ${teacher.employee_no} deleted.`);
    res.redirect('/teachers');
  } catch (err) { next(err); }
}

async function apiList(req, res, next) {
  try {
    const { rows } = await Teacher.list({ search: String(req.query.search || '').trim(), status: 'Active', pageSize: 200 });
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

module.exports = {
  index, createForm, store: [validateTeacher, handleValidation, store],
  show, editForm, update: [validateTeacher, handleValidation, update],
  setStatus, destroy, apiList,
};
