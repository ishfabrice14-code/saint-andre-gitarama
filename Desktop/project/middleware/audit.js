const { query } = require('../config/database');

function auditLogger(req, res, next) {
  const method = req.method.toUpperCase();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return next();

  res.on('finish', () => {
    if (res.statusCode >= 400) return;
    const user = req.session?.user;
    const details = { ...req.body };
    delete details.password;
    delete details.account_password;
    delete details._csrf;
    query(
      `INSERT INTO audit_logs (user_id, action, entity_type, ip_address, user_agent, details)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        user?.id || null,
        `${method} ${req.baseUrl}${req.path}`,
        req.baseUrl.replace(/^\//, '') || 'system',
        req.ip || req.socket?.remoteAddress || null,
        (req.get('User-Agent') || '').slice(0, 255),
        JSON.stringify(details).slice(0, 4000),
      ]
    ).catch((err) => console.error('[AUDIT]', err.message));
  });
  return next();
}

module.exports = { auditLogger };
