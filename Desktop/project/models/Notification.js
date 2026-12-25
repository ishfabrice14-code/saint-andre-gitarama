const { query } = require('../config/database');
const NotificationService = require('../services/NotificationService');
const { buildPagination } = require('./helpers');

async function listForUser(userId, { page = 1, pageSize = 30, unreadOnly = false } = {}) {
  const where = ['n.user_id = ?'], params = [userId];
  if (unreadOnly) where.push('n.read_at IS NULL');
  const [counts] = await query(`SELECT COUNT(*) AS total FROM notifications n WHERE ${where.join(' AND ')}`, params);
  const paging = buildPagination(counts[0].total, page, pageSize);
  const [rows] = await query(
    `SELECT n.*, s.first_name, s.last_name, s.student_no,
            JSON_UNQUOTE(JSON_EXTRACT(n.metadata, '$.sender_name')) AS sender_name,
            JSON_UNQUOTE(JSON_EXTRACT(n.metadata, '$.sender_role')) AS sender_role
     FROM notifications n LEFT JOIN students s ON s.id = n.student_id
     WHERE ${where.join(' AND ')} ORDER BY n.created_at DESC, n.id DESC LIMIT ? OFFSET ?`,
    [...params, paging.pageSize, paging.offset]
  );
  return { rows, paging };
}

async function markRead(userId, id) {
  const [r] = await query(
    'UPDATE notifications SET read_at = NOW() WHERE id = ? AND user_id = ? AND read_at IS NULL', [id, userId]
  );
  return r.affectedRows > 0;
}

async function markAllRead(userId) {
  const [r] = await query('UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL', [userId]);
  return r.affectedRows;
}

async function sendToRoles(roles, { title, body, eventType = 'school_notice' }) {
  let sent = 0;
  for (const role of roles) {
    const [users] = await query('SELECT id FROM users WHERE role = ? AND is_active = 1', [role]);
    for (const u of users) {
      const n = await NotificationService.notify({
        userId: u.id, eventType, title, body,
        dedupeKey: `custom:${eventType}:${title}:${u.id}:${new Date().toISOString().slice(0, 16)}`,
      });
      if (n) sent++;
    }
  }
  return sent;
}

async function getRecipients(excludeUserId) {
  const [rows] = await query(
    `SELECT id, full_name, username, role FROM users
     WHERE is_active = 1 AND id <> ? ORDER BY role, full_name`,
    [excludeUserId || 0]
  );
  return rows;
}

/**
 * Send a custom user-to-user or role-based notification with sender attribution.
 */
async function sendCustom({ sender, recipientIds = [], roles = [], title, body, eventType = 'school_notice' }) {
  const targets = new Set();
  const ids = Array.isArray(recipientIds) ? recipientIds : (recipientIds ? [recipientIds] : []);
  for (const raw of ids) {
    const id = Number(raw);
    if (Number.isInteger(id) && id > 0) targets.add(id);
  }
  const selectedRoles = Array.isArray(roles) ? roles : (roles ? [roles] : []);
  const validRoles = Object.keys(require('../middleware/auth').ROLE_LABELS);
  const cleanRoles = selectedRoles.filter((r) => validRoles.includes(r));
  if (targets.size === 0) {
    const roleList = cleanRoles.length ? cleanRoles : validRoles;
    for (const role of roleList) {
      const [users] = await query('SELECT id FROM users WHERE role = ? AND is_active = 1', [role]);
      users.forEach((u) => targets.add(u.id));
    }
  } else if (cleanRoles.length) {
    for (const role of cleanRoles) {
      const [users] = await query('SELECT id FROM users WHERE role = ? AND is_active = 1', [role]);
      users.forEach((u) => targets.add(u.id));
    }
  }
  const metadata = {
    sender_id: sender.id,
    sender_name: sender.full_name,
    sender_role: sender.role,
  };
  let sent = 0;
  for (const userId of targets) {
    const n = await NotificationService.notify({
      userId, eventType, title, body, metadata,
    });
    if (n) sent++;
  }
  return sent;
}

async function registerFcmToken(userId, token, deviceType = 'web') {
  const [r] = await query(
    `INSERT INTO fcm_tokens (user_id, token, device_type) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE is_active = 1, updated_at = NOW()`,
    [userId, String(token).slice(0, 300), String(deviceType).slice(0, 30)]
  );
  return r.affectedRows > 0;
}

async function deliveryStats() {
  const [rows] = await query(
    `SELECT event_type, COUNT(*) AS total,
            SUM(read_at IS NOT NULL) AS read_count,
            SUM(status = 'sent') AS sent_count,
            SUM(status = 'delivered') AS delivered_count,
            SUM(status = 'failed') AS failed_count
     FROM notifications GROUP BY event_type ORDER BY total DESC`
  );
  return rows;
}

module.exports = { listForUser, markRead, markAllRead, sendToRoles, sendCustom, getRecipients, registerFcmToken, deliveryStats };
