const { validationResult } = require('express-validator');

function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return next();

  const first = errors.array()[0];
  if (req.path.startsWith('/api/') || req.accepts('json') === 'json') {
    return res.status(400).json({
      success: false,
      message: first.msg,
      errors: errors.array().map((e) => ({ field: e.path, message: e.msg })),
    });
  }
  req.session = req.session || {};
  req.session.flash = { type: 'error', message: first.msg };
  return res.redirect(req.get('Referrer') || '/dashboard');
}

module.exports = { handleValidation };
