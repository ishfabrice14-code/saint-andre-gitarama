const { body, validationResult } = require('express-validator');
const Registration = require('../models/Registration');
const Student = require('../models/Student');
const { setFlash } = require('../middleware/auth');
const { deletePhoto } = require('../middleware/upload');

const REVIEWERS = ['super_admin', 'school_admin', 'admin', 'head_teacher'];

const validateRequest = [
  body('first_name').trim().notEmpty().withMessage('First name is required.').isLength({ max: 80 }),
  body('last_name').trim().notEmpty().withMessage('Last name is required.').isLength({ max: 80 }),
  body('gender').isIn(['Male', 'Female']).withMessage('Select a gender.'),
  body('guardian_name').trim().notEmpty().withMessage('Guardian name is required.'),
  body('guardian_phone').trim().notEmpty().withMessage('Guardian phone is required.'),
  body('date_of_birth').optional({ checkFalsy: true }).isDate().withMessage('Invalid date of birth.'),
];

async function index(req, res, next) {
  try {
    const role = req.session.user.role;
    const isReviewer = REVIEWERS.includes(role);
    const [rows, lookups] = await Promise.all([
      Registration.listRequests(req.session.user.id, role),
      Student.getLookups(),
    ]);
    res.render('registrations/index', {
      title: isReviewer ? 'Registration Requests' : 'My Student Registrations',
      activeNav: 'registrations',
      rows, isReviewer, classes: lookups.classes,
    });
  } catch (err) { next(err); }
}

async function newForm(req, res, next) {
  try {
    const lookups = await Student.getLookups();
    const suggestedNo = await Student.generateStudentNo();
    res.render('registrations/new', {
      title: 'Register New Student',
      activeNav: 'registrations',
      classes: lookups.classes, suggestedNo, errors: [], values: {},
    });
  } catch (err) { next(err); }
}

async function create(req, res, next) {
  try {
    const errors = validationResult(req).array().map((e) => e.msg);
    if (errors.length) {
      if (req.file) deletePhoto(req.file.filename);
      const lookups = await Student.getLookups();
      return res.status(400).render('registrations/new', {
        title: 'Register New Student', activeNav: 'registrations',
        classes: lookups.classes, suggestedNo: await Student.generateStudentNo(),
        errors, values: req.body,
      });
    }
    await Registration.createRequest(req.body, req.file ? req.file.filename : null, req.session.user.id);
    setFlash(req, 'success', 'Student registration request submitted for school approval.');
    return res.redirect('/registrations');
  } catch (err) {
    if (req.file) deletePhoto(req.file.filename);
    return next(err);
  }
}

async function review(req, res, next) {
  try {
    const decision = req.body.decision === 'Approved' ? 'Approved' : 'Rejected';
    const result = await Registration.reviewRequest(
      req.params.id, decision, req.session.user, String(req.body.review_note || '').trim()
    );
    if (!result) {
      setFlash(req, 'error', 'Registration request not found.');
    } else if (result.alreadyReviewed) {
      setFlash(req, 'error', 'This request has already been reviewed.');
    } else if (decision === 'Approved') {
      setFlash(req, 'success', `${result.student.first_name} ${result.student.last_name} admitted (${result.student.student_no}).`);
    } else {
      setFlash(req, 'success', 'Registration request rejected.');
    }
    return res.redirect('/registrations');
  } catch (err) { return next(err); }
}

module.exports = { index, newForm, create: [...validateRequest, create], review };
