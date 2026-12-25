const { query } = require('../config/database');

const ROLE_LABELS = {
  super_admin: 'Super Administrator',
  school_admin: 'School Administrator',
  admin: 'School Administrator',
  head_teacher: 'Head Teacher',
  teacher: 'Teacher',
  accountant: 'Accountant',
  student: 'Student',
  parent: 'Parent',
  transport_manager: 'Transport Manager',
};

const ROLE_HOME = {
  super_admin: '/dashboard',
  school_admin: '/dashboard',
  admin: '/dashboard',
  head_teacher: '/dashboard',
  teacher: '/dashboard',
  accountant: '/dashboard',
  student: '/dashboard',
  parent: '/dashboard',
  transport_manager: '/dashboard',
};

// Permission codes used by route guards and UI
const PERMISSIONS = {
  super_admin: ['*'],
  school_admin: [
    'students.view', 'students.manage', 'teachers.view', 'teachers.manage',
    'classes.manage', 'attendance.record', 'attendance.view', 'marks.manage',
    'marks.publish', 'reports.generate', 'fees.view', 'fees.manage',
    'notifications.view', 'notifications.send', 'announcements.manage',
    'messages.send', 'transport.view', 'transport.manage', 'users.manage', 'audit.view',
  ],
  admin: ['*'],
  head_teacher: [
    'students.view', 'students.manage', 'teachers.view', 'teachers.manage',
    'classes.manage', 'attendance.record', 'attendance.view', 'marks.manage',
    'marks.publish', 'reports.generate', 'fees.view', 'notifications.view',
    'notifications.send', 'announcements.manage', 'messages.send', 'transport.view', 'transport.manage',
  ],
  teacher: [
    'students.view', 'teachers.view', 'attendance.view', 'attendance.record',
    'marks.manage', 'marks.publish', 'reports.generate', 'notifications.view',
    'notifications.send', 'messages.send', 'announcements.view',
  ],
  accountant: [
    'students.view', 'fees.view', 'fees.manage', 'reports.generate',
    'notifications.view', 'notifications.send', 'messages.send', 'announcements.view',
  ],
  transport_manager: [
    'transport.view', 'transport.manage', 'attendance.record', 'attendance.view',
    'notifications.view', 'notifications.send', 'messages.send', 'announcements.view',
    'students.view',
  ],
  student: ['self.view', 'notifications.view', 'notifications.send', 'messages.send', 'announcements.view'],
  parent: ['children.view', 'notifications.view', 'notifications.send', 'messages.send', 'announcements.view', 'transport.view'],
};

function hasPermission(role, permission) {
  const perms = PERMISSIONS[role] || [];
  return perms.includes('*') || perms.includes(permission);
}

function isAuthenticated(req, res, next) {
  if (req.session && req.session.user) return next();
  if (req.path.startsWith('/api/')) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }
  return res.redirect('/login');
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session || !req.session.user) {
      if (req.path.startsWith('/api/')) {
        return res.status(401).json({ success: false, message: 'Authentication required.' });
      }
      return res.redirect('/login');
    }
    if (!roles.includes(req.session.user.role)) {
      if (req.path.startsWith('/api/')) {
        return res.status(403).json({ success: false, message: 'You do not have permission for this action.' });
      }
      return res.status(403).render('error', {
        title: 'Access Denied',
        code: 403,
        message: 'You do not have permission to access this page.',
        currentUser: req.session.user,
      });
    }
    return next();
  };
}

function requirePermission(...permissions) {
  return (req, res, next) => {
    if (!req.session || !req.session.user) {
      if (req.path.startsWith('/api/')) {
        return res.status(401).json({ success: false, message: 'Authentication required.' });
      }
      return res.redirect('/login');
    }
    const ok = permissions.some((p) => hasPermission(req.session.user.role, p));
    if (!ok) {
      if (req.path.startsWith('/api/')) {
        return res.status(403).json({ success: false, message: 'Insufficient permissions.' });
      }
      return res.status(403).render('error', {
        title: 'Access Denied',
        code: 403,
        message: 'Your role does not permit this action.',
        currentUser: req.session.user,
      });
    }
    return next();
  };
}

function redirectIfAuthenticated(req, res, next) {
  if (req.session && req.session.user) return res.redirect(ROLE_HOME[req.session.user.role] || '/dashboard');
  return next();
}

async function setViewLocals(req, res, next) {
  try {
    const School = require('../models/School');
    const school = await School.getSettings();
    res.locals.currentUser = req.session?.user || null;
    res.locals.roleLabels = ROLE_LABELS;
    res.locals.school = school;
    res.locals.schoolName = school.name;
    res.locals.schoolLogo = school.logo || 'logo.svg';
    res.locals.schoolLogoSrc = '/images/' + encodeURIComponent(school.logo || 'logo.svg');
    const { formatDate, formatMoney } = require('../models/helpers');
    res.locals.formatDate = formatDate;
    res.locals.formatMoney = formatMoney;
    res.locals.flash = req.session?.flash || null;
    res.locals.csrfToken = req.session?.csrfToken || '';
    res.locals.hasPermission = (code) => req.session?.user ? hasPermission(req.session.user.role, code) : false;
    res.locals.googleMapsKey = process.env.GOOGLE_MAPS_API_KEY || '';
    res.locals.mapsEnabled = Boolean(process.env.GOOGLE_MAPS_API_KEY);
    res.locals.schoolLat = school.lat || Number(process.env.SCHOOL_LAT) || -2.0685;
    res.locals.schoolLng = school.lng || Number(process.env.SCHOOL_LNG) || 29.7485;
    if (req.session) req.session.flash = null;

    if (req.session?.user) {
      const [[years], [terms], [unread], [profileRows]] = await Promise.all([
        query('SELECT id, name FROM academic_years WHERE is_current = 1 LIMIT 1'),
        query('SELECT id, name FROM terms WHERE is_current = 1 LIMIT 1'),
        query('SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND read_at IS NULL',
          [req.session.user.id]),
        query(
          `SELECT u.avatar AS user_avatar,
                  (SELECT photo FROM students WHERE user_id = u.id LIMIT 1) AS student_photo,
                  (SELECT photo FROM teachers WHERE user_id = u.id LIMIT 1) AS teacher_photo
           FROM users u WHERE u.id = ? LIMIT 1`,
          [req.session.user.id]
        ),
      ]);
      const p = profileRows[0] || {};
      res.locals.currentYear = years[0] || null;
      res.locals.currentTerm = terms[0] || null;
      res.locals.unreadNotifications = Number(unread[0]?.total || 0);
      res.locals.currentUserAvatar = p.user_avatar
        || (req.session.user.role === 'student' ? p.student_photo : null)
        || (req.session.user.role === 'teacher' ? p.teacher_photo : null)
        || req.session.user.avatar || '';
    } else {
      res.locals.currentUserAvatar = '';
    }
    next();
  } catch (err) {
    next(err);
  }
}

function setFlash(req, type, message) {
  req.session.flash = { type, message };
}

module.exports = {
  isAuthenticated,
  requireRole,
  requirePermission,
  hasPermission,
  redirectIfAuthenticated,
  setViewLocals,
  setFlash,
  ROLE_LABELS,
  ROLE_HOME,
  PERMISSIONS,
};
