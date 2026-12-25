const bcrypt = require('bcrypt');
const { query } = require('../config/database');
const { escapeLike, buildPagination } = require('./helpers');
const { ROLE_LABELS } = require('../middleware/auth');

async function listUsers({ role = '', search = '', page = 1, pageSize = 25 } = {}) {
  const where = [], params = [];
  if (role) { where.push('u.role = ?'); params.push(role); }
  if (search) {
    where.push('(u.full_name LIKE ? OR u.username LIKE ? OR u.email LIKE ?)');
    const like = `%${escapeLike(search)}%`;
    params.push(like, like, like);
  }
  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [counts] = await query(`SELECT COUNT(*) AS total FROM users u ${clause}`, params);
  const paging = buildPagination(counts[0].total, page, pageSize);
  const [rows] = await query(
    `SELECT u.id, u.username, u.email, u.role, u.full_name, u.phone, u.is_active,
            u.last_login_at, u.created_at
     FROM users u ${clause} ORDER BY u.role, u.full_name LIMIT ? OFFSET ?`,
    [...params, paging.pageSize, paging.offset]
  );
  return { rows, paging };
}

async function createUser(data) {
  const hash = await bcrypt.hash(data.password, 12);
  const [r] = await query(
    `INSERT INTO users (username, email, password_hash, role, full_name, phone)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [data.username.trim(), data.email.trim().toLowerCase(), hash, data.role, data.full_name.trim(), data.phone || null]
  );
  // Create linked parent record automatically for parent accounts
  if (data.role === 'parent') {
    await query('INSERT IGNORE INTO parents (user_id) VALUES (?)', [r.insertId]);
  }
  return r.insertId;
}

async function updateUser(id, data) {
  const sets = ['full_name = ?', 'email = ?', 'role = ?', 'phone = ?', 'is_active = ?'];
  const params = [data.full_name, data.email.trim().toLowerCase(), data.role, data.phone || null, data.is_active ? 1 : 0];
  if (data.password) {
    sets.push('password_hash = ?');
    params.push(await bcrypt.hash(data.password, 12));
  }
  params.push(id);
  const [r] = await query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, params);
  return r.affectedRows > 0;
}

async function findById(id) {
  const [rows] = await query(
    'SELECT id, username, email, role, full_name, phone, is_active, last_login_at, created_at FROM users WHERE id = ? LIMIT 1', [id]
  );
  return rows[0] || null;
}

async function listRoles() {
  const [roles] = await query('SELECT * FROM roles ORDER BY id');
  return roles.map((r) => ({ ...r, label: ROLE_LABELS[r.name] || r.display_name }));
}

async function listAuditLogs({ page = 1, search = '' } = {}) {
  const where = [], params = [];
  if (search) {
    where.push('(a.action LIKE ? OR u.full_name LIKE ? OR a.entity_type LIKE ?)');
    const like = `%${escapeLike(search)}%`;
    params.push(like, like, like);
  }
  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [counts] = await query(`SELECT COUNT(*) AS total FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id ${clause}`, params);
  const paging = buildPagination(counts[0].total, page, 40);
  const [rows] = await query(
    `SELECT a.*, u.full_name, u.username FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
     ${clause} ORDER BY a.id DESC LIMIT ? OFFSET ?`,
    [...params, paging.pageSize, paging.offset]
  );
  return { rows, paging };
}

module.exports = { listUsers, createUser, updateUser, findById, listRoles, listAuditLogs };
