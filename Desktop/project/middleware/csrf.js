const crypto = require('crypto');

function newToken() {
  return crypto.randomBytes(32).toString('hex');
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function csrfProtect(req, res, next) {
  if (!req.session) return next();
  if (!req.session.csrfToken) req.session.csrfToken = newToken();
  res.locals.csrfToken = req.session.csrfToken;

  const method = req.method.toUpperCase();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return next();

  // Login is unauthenticated and uses a fresh session; protected once authenticated
  if (!req.session.user || req.path === '/login') return next();

  // Multipart bodies are not parsed until multer runs in the route; uploadPhotoSafe
  // validates the CSRF field right after multer populates req.body.
  if (req.is('multipart/form-data') && !req.path.startsWith('/api/')) return next();

  const submitted = req.body?._csrf || req.get('X-CSRF-Token') || '';
  if (!safeEqual(submitted, req.session.csrfToken)) {
    if (req.path.startsWith('/api/') || req.accepts('json') === 'json') {
      return res.status(403).json({ success: false, message: 'Invalid CSRF token.' });
    }
    req.session.flash = { type: 'error', message: 'Session expired. Please try again.' };
    return res.redirect(req.get('Referrer') || '/dashboard');
  }
  return next();
}

module.exports = { csrfProtect, newToken, safeEqual };
