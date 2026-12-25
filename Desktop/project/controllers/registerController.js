const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const Student = require('../models/Student');
const Registration = require('../models/Registration');
const { establishSession } = require('./authController');
const { setFlash, ROLE_LABELS } = require('../middleware/auth');
const { deletePhoto } = require('../middleware/upload');

const ADMIN_ROLES = ['super_admin', 'school_admin', 'admin'];
const PUBLIC_ROLES = Registration.ALLOWED_ROLES;
const ROLE_TITLES = {
  student: 'Student Registration',
  parent: 'Parent Registration',
  teacher: 'Teacher Registration',
};

const baseRules = [
  body('full_name').trim().notEmpty().withMessage('Full name is required.').isLength({ max: 120 }),
  body('username').trim().matches(/^[a-zA-Z0-9._-]{3,40}$/).withMessage('Username must be 3-40 letters, numbers, dots, dashes or underscores.'),
  body('email').trim().isEmail().withMessage('Enter a valid email address.').isLength({ max: 120 }),
  body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters.'),
];

const roleRules = {
  student: [
    body('gender').isIn(['Male', 'Female']).withMessage('Select a gender.'),
    body('guardian_name').trim().notEmpty().withMessage('Guardian name is required.'),
    body('guardian_phone').trim().notEmpty().withMessage('Guardian phone is required.'),
    body('date_of_birth').optional({ checkFalsy: true }).isDate().withMessage('Invalid date of birth.'),
  ],
  parent: [],
  teacher: [
    body('gender').isIn(['Male', 'Female']).withMessage('Select a gender.'),
  ],
};

function resolveRole(req) {
  const params = req.params || {};
  const body = req.body || {};
  const query = req.query || {};
  const raw = String(params.role || body.role || query.role || 'student').trim().toLowerCase();
  return PUBLIC_ROLES.includes(raw) ? raw : null;
}

async function renderForm(req, res, role, errors = [], values = {}, status = 200) {
  const lookups = await Student.getLookups();
  return res.status(status).render('auth/register', {
    title: ROLE_TITLES[role] || 'Create Account',
    layout: false,
    role,
    roleTitle: ROLE_TITLES[role],
    errors,
    values,
    classes: lookups.classes,
    roleLabels: ROLE_LABELS,
  });
}

async function showRegister(req, res, next) {
  try {
    const role = resolveRole(req) || 'student';
    return await renderForm(req, res, role);
  } catch (err) {
    return next(err);
  }
}

async function validateRegistration(req, res, next) {
  try {
    const role = resolveRole(req) || 'student';
    const rules = [...baseRules, ...(roleRules[role] || [])];
    await Promise.all(rules.map((rule) => rule.run(req)));
    const errors = validationResult(req).array().map((e) => e.msg);
    if (errors.length) {
      if (req.file) deletePhoto(req.file.filename);
      return await renderForm(req, res, role, errors, req.body, 400);
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

async function register(req, res, next) {
  try {
    const role = resolveRole(req) || 'student';

    const data = { ...req.body, role };
    const photo = req.file ? req.file.filename : null;
    let created;
    try {
      if (role === 'student') created = await Registration.registerStudent(data, photo);
      else if (role === 'parent') created = await Registration.registerParent(data);
      else created = await Registration.registerTeacher(data, photo);
    } catch (err) {
      if (photo) deletePhoto(photo);
      if (err.code === 'ER_DUP_ENTRY') {
        return await renderForm(req, res, role,
          ['That username or email is already in use. Please choose another.'], req.body, 409);
      }
      throw err;
    }

    const user = await User.findByLogin(data.username);
    if (!user) return next(new Error('Account could not be loaded after registration.'));
    await establishSession(req, user);
    const extra = role === 'student' && created.student_no ? ` (${created.student_no})`
      : role === 'teacher' && created.employee_no ? ` (${created.employee_no})` : '';
    const linkNote = role === 'parent' && !created.linked && data.student_no
      ? ' Your student link will be completed by the school office.' : '';
    setFlash(req, 'success', `Welcome to SAINT ANDRÉ GITARAMA, ${created.full_name}!${extra}${linkNote}`);
    return res.redirect('/dashboard');
  } catch (err) {
    return next(err);
  }
}

const roleValidators = [...baseRules, ...roleRules.student, ...roleRules.teacher];

// ---- Role-specific login pages ----
function showRoleLogin(role) {
  return (req, res) => {
    if (req.session?.user) return res.redirect('/dashboard');
    return res.render('auth/role-login', {
      title: `${ROLE_LABELS[role]} Sign In`,
      layout: false,
      role,
      roleTitle: ROLE_LABELS[role],
      error: null,
    });
  };
}

function roleLogin(role) {
  return async (req, res, next) => {
    try {
      const payload = req.body || {};
      const identifier = String(payload.username || '').trim();
      const password = String(payload.password || '');
      const renderError = (message, status) => res.status(status).render('auth/role-login', {
        title: `${ROLE_LABELS[role]} Sign In`,
        layout: false,
        role,
        roleTitle: ROLE_LABELS[role],
        error: message,
        identifier,
      });
      if (req.session?.user) return res.redirect('/dashboard');
      if (!identifier || !password) return renderError('Please enter your username/email and password.', 400);

      const user = await User.findByLogin(identifier);
      const valid = user && user.is_active && user.role === role
        && (await User.verifyPassword(password, user.password_hash));
      if (!valid) {
        return renderError(`Invalid ${ROLE_LABELS[role].toLowerCase()} credentials or insufficient privileges.`, 401);
      }
      await establishSession(req, user);
      setFlash(req, 'success', `Welcome back, ${user.full_name}!`);
      return res.redirect('/dashboard');
    } catch (err) {
      return next(err);
    }
  };
}

function showAdminLogin(req, res) {
  if (req.session?.user) {
    return res.redirect(ADMIN_ROLES.includes(req.session.user.role) ? '/dashboard' : '/login');
  }
  return res.render('auth/admin-login', { title: 'Administrator Sign In', layout: false, error: null });
}

async function adminLogin(req, res, next) {
  try {
    const identifier = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    const renderError = (message, status) => res.status(status).render('auth/admin-login', {
      title: 'Administrator Sign In', layout: false, error: message, identifier,
    });
    if (req.session?.user) return res.redirect('/dashboard');
    if (!identifier || !password) return renderError('Please enter your username/email and password.', 400);

    const user = await User.findByLogin(identifier);
    const valid = user && user.is_active && ADMIN_ROLES.includes(user.role)
      && (await User.verifyPassword(password, user.password_hash));
    if (!valid) return renderError('Invalid administrator credentials or insufficient privileges.', 401);

    await establishSession(req, user);
    setFlash(req, 'success', `Welcome back, ${user.full_name}!`);
    return res.redirect('/dashboard');
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  showRegister, register, validateRegistration,
  showRoleLogin, roleLogin,
  showAdminLogin, adminLogin,
};
