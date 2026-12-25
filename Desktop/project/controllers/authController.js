const User = require('../models/User');
const { setFlash, ROLE_HOME, ROLE_LABELS } = require('../middleware/auth');
const { newToken } = require('../middleware/csrf');

async function establishSession(req, user) {
  // Session fixation protection
  await new Promise((resolve, reject) =>
    req.session.regenerate((err) => (err ? reject(err) : resolve()))
  );
  req.session.user = {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    role_label: ROLE_LABELS[user.role] || user.role,
    full_name: user.full_name,
    avatar: user.avatar,
  };
  req.session.csrfToken = newToken();
  await User.updateLastLogin(user.id);
}

function showLogin(req, res) {
  if (req.session?.user) return res.redirect('/dashboard');
  res.render('auth/login', { title: 'Sign In', layout: false, error: null });
}

async function login(req, res, next) {
  try {
    const identifier = String(req.body.username || '').trim();
    const password = String(req.body.password || '');

    if (!identifier || !password) {
      return res.status(400).render('auth/login', {
        title: 'Sign In',
        layout: false,
        error: 'Please enter your username/email and password.',
        identifier,
      });
    }

    const user = await User.findByLogin(identifier);
    const valid = user && user.is_active && (await User.verifyPassword(password, user.password_hash));
    if (!valid) {
      return res.status(401).render('auth/login', {
        title: 'Sign In',
        layout: false,
        error: 'Invalid credentials or inactive account.',
        identifier,
      });
    }

    await establishSession(req, user);
    setFlash(req, 'success', `Welcome back, ${user.full_name}!`);
    return res.redirect(ROLE_HOME[user.role] || '/dashboard');
  } catch (err) {
    return next(err);
  }
}

async function logout(req, res, next) {
  try {
    if (!req.session) return res.redirect('/login');
    await new Promise((resolve, reject) =>
      req.session.destroy((err) => (err ? reject(err) : resolve()))
    );
    res.clearCookie('sag.sid');
    return res.redirect('/login');
  } catch (err) {
    return next(err);
  }
}

module.exports = { showLogin, login, logout, establishSession };
