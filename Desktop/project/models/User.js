const bcrypt = require('bcrypt');
const { query } = require('../config/database');

const SAFE_FIELDS =
  'id, username, email, role, full_name, phone, avatar, is_active, last_login_at, created_at, updated_at';

async function findById(id) {
  const [rows] = await query(`SELECT ${SAFE_FIELDS} FROM users WHERE id = ? LIMIT 1`, [id]);
  return rows[0] || null;
}

async function findByIdWithPassword(id) {
  const [rows] = await query(`SELECT ${SAFE_FIELDS}, password_hash FROM users WHERE id = ? LIMIT 1`, [id]);
  return rows[0] || null;
}

async function findByLogin(identifier) {
  const [rows] = await query(
    `SELECT ${SAFE_FIELDS}, password_hash FROM users
     WHERE username = ? OR email = ? LIMIT 1`,
    [identifier, identifier]
  );
  return rows[0] || null;
}

async function hashPassword(plain) {
  return bcrypt.hash(plain, 12);
}

async function verifyPassword(plain, hash) {
  return bcrypt.compare(plain, hash);
}

async function updateLastLogin(id) {
  await query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [id]);
}

async function list(conditions = {}, limit = 100, offset = 0) {
  const where = [];
  const params = [];
  if (conditions.role) {
    where.push('role = ?');
    params.push(conditions.role);
  }
  if (conditions.search) {
    where.push('(username LIKE ? OR email LIKE ? OR full_name LIKE ?)');
    const like = `%${conditions.search}%`;
    params.push(like, like, like);
  }
  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [rows] = await query(
    `SELECT ${SAFE_FIELDS} FROM users ${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    [...params, Number(limit), Number(offset)]
  );
  return rows;
}

module.exports = {
  findById,
  findByIdWithPassword,
  findByLogin,
  hashPassword,
  verifyPassword,
  updateLastLogin,
  list,
};
