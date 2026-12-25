const bcrypt = require('bcrypt');
const { query, getConnection } = require('../config/database');
const { escapeLike, buildPagination, fullName } = require('./helpers');

const BASE_SELECT = `
  SELECT t.*, u.username AS account_username,
         (SELECT COUNT(*) FROM class_subjects cs WHERE cs.teacher_id = t.id) AS subject_assignments,
         (SELECT COUNT(*) FROM classes c WHERE c.class_teacher_id = t.id) AS homeroom_classes
  FROM teachers t
  LEFT JOIN users u ON u.id = t.user_id
`;

async function list({ search = '', status = '', page = 1, pageSize = 20 } = {}) {
  const where = [];
  const params = [];
  if (search) {
    where.push('(t.first_name LIKE ? OR t.last_name LIKE ? OR t.employee_no LIKE ? OR t.specialization LIKE ?)');
    const like = `%${escapeLike(search)}%`;
    params.push(like, like, like, like);
  }
  if (status) { where.push('t.status = ?'); params.push(status); }
  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [counts] = await query(`SELECT COUNT(*) AS total FROM teachers t ${clause}`, params);
  const paging = buildPagination(counts[0].total, page, pageSize);
  const [rows] = await query(
    `${BASE_SELECT} ${clause} ORDER BY t.employee_no ASC LIMIT ? OFFSET ?`,
    [...params, paging.pageSize, paging.offset]
  );
  return { rows, paging };
}

async function findById(id) {
  const [rows] = await query(`${BASE_SELECT} WHERE t.id = ? LIMIT 1`, [id]);
  return rows[0] || null;
}

async function findByUserId(userId) {
  const [rows] = await query(`${BASE_SELECT} WHERE t.user_id = ? LIMIT 1`, [userId]);
  return rows[0] || null;
}

async function generateEmployeeNo() {
  const [rows] = await query('SELECT employee_no FROM teachers ORDER BY employee_no DESC LIMIT 1');
  const last = rows[0] ? parseInt(rows[0].employee_no.split('-').pop(), 10) : 0;
  return `SAG-T-${String((Number.isNaN(last) ? 0 : last) + 1).padStart(3, '0')}`;
}

async function getLookups() {
  const [classes] = await query(`
    SELECT c.id, c.name, c.section FROM classes c
    JOIN academic_years ay ON ay.id = c.academic_year_id WHERE ay.is_current = 1
    ORDER BY c.name
  `);
  const [subjects] = await query('SELECT id, code, name FROM subjects WHERE is_active = 1 ORDER BY name');
  const [years] = await query('SELECT id, name FROM academic_years WHERE is_current = 1 LIMIT 1');
  return { classes, subjects, currentYear: years[0] || null };
}

async function create(data) {
  const conn = await getConnection();
  try {
    await conn.beginTransaction();
    let userId = null;
    if (data.create_account && data.account_username && data.account_password) {
      const hash = await bcrypt.hash(data.account_password, 12);
      const [u] = await conn.query(
        `INSERT INTO users (username, email, password_hash, role, full_name, phone)
         VALUES (?, ?, ?, 'teacher', ?, ?)`,
        [data.account_username, data.account_email || null, hash,
         fullName(data), data.phone || null]
      );
      userId = u.insertId;
    }
    const employeeNo = await generateEmployeeNo();
    const [r] = await conn.query(
      `INSERT INTO teachers
        (user_id, employee_no, first_name, last_name, gender, date_of_birth, phone, email,
         address, qualification, specialization, hire_date, status, photo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId, employeeNo, data.first_name, data.last_name, data.gender,
        data.date_of_birth || null, data.phone || null, data.email || null,
        data.address || null, data.qualification || null, data.specialization || null,
        data.hire_date || new Date().toISOString().slice(0, 10),
        data.status || 'Active', data.photo || null,
      ]
    );
    await conn.commit();
    return { id: r.insertId, employee_no: employeeNo };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

const UPDATABLE = [
  'first_name', 'last_name', 'gender', 'date_of_birth', 'phone', 'email',
  'address', 'qualification', 'specialization', 'hire_date', 'status', 'photo',
];

async function update(id, data) {
  const sets = [], params = [];
  for (const field of UPDATABLE) {
    if (Object.prototype.hasOwnProperty.call(data, field)) {
      sets.push(`${field} = ?`);
      params.push(data[field] === '' ? null : data[field]);
    }
  }
  if (!sets.length) return false;
  params.push(id);
  const [r] = await query(`UPDATE teachers SET ${sets.join(', ')} WHERE id = ?`, params);
  return r.affectedRows > 0;
}

async function setStatus(id, status) {
  const [r] = await query('UPDATE teachers SET status = ? WHERE id = ?', [status, id]);
  return r.affectedRows > 0;
}

async function remove(id) {
  const [r] = await query('DELETE FROM teachers WHERE id = ?', [id]);
  return r.affectedRows > 0;
}

async function getAssignments(teacherId) {
  const [rows] = await query(
    `SELECT cs.id, c.name AS class_name, c.section, s.name AS subject_name, s.code, ay.name AS year_name
     FROM class_subjects cs
     JOIN classes c ON c.id = cs.class_id
     JOIN subjects s ON s.id = cs.subject_id
     JOIN academic_years ay ON ay.id = cs.academic_year_id
     WHERE cs.teacher_id = ? ORDER BY ay.id DESC, c.name, s.name`,
    [teacherId]
  );
  const [homerooms] = await query(
    `SELECT c.id, c.name, c.section, ay.name AS year_name
     FROM classes c JOIN academic_years ay ON ay.id = c.academic_year_id
     WHERE c.class_teacher_id = ? ORDER BY ay.id DESC`,
    [teacherId]
  );
  return { subjects: rows, homerooms };
}

async function assignSubject(classId, subjectId, teacherId, academicYearId) {
  const [r] = await query(
    `INSERT INTO class_subjects (class_id, subject_id, teacher_id, academic_year_id)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE teacher_id = VALUES(teacher_id)`,
    [classId, subjectId, teacherId || null, academicYearId]
  );
  return r.affectedRows > 0;
}

async function assignHomeroom(classId, teacherId) {
  const [r] = await query('UPDATE classes SET class_teacher_id = ? WHERE id = ?', [teacherId || null, classId]);
  return r.affectedRows > 0;
}

module.exports = {
  list, findById, findByUserId, generateEmployeeNo, getLookups,
  create, update, setStatus, remove, getAssignments, assignSubject, assignHomeroom,
};
