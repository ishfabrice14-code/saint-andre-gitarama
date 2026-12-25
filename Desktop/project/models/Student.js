const bcrypt = require('bcrypt');
const { query, getConnection } = require('../config/database');
const { escapeLike, buildPagination, fullName } = require('./helpers');

const BASE_SELECT = `
  SELECT s.*,
         c.name AS class_name, c.level AS class_level, c.section AS class_section,
         u.username AS account_username,
         pu.full_name AS parent_name
  FROM students s
  LEFT JOIN classes c ON c.id = s.current_class_id
  LEFT JOIN users u ON u.id = s.user_id
  LEFT JOIN users pu ON pu.id = s.parent_user_id
`;

async function generateStudentNo() {
  const [years] = await query('SELECT name FROM academic_years WHERE is_current = 1 LIMIT 1');
  const year = years[0]?.name?.slice(0, 4) || String(new Date().getFullYear());
  const prefix = `SAG-${year}-`;
  const [rows] = await query(
    'SELECT student_no FROM students WHERE student_no LIKE ? ORDER BY student_no DESC LIMIT 1',
    [`${prefix}%`]
  );
  const lastNum = rows[0] ? parseInt(rows[0].student_no.split('-').pop(), 10) : 0;
  return prefix + String((Number.isNaN(lastNum) ? 0 : lastNum) + 1).padStart(4, '0');
}

async function list({ search = '', classId = '', status = '', gender = '', page = 1, pageSize = 20 } = {}) {
  const where = [];
  const params = [];
  if (search) {
    where.push('(s.first_name LIKE ? OR s.last_name LIKE ? OR s.student_no LIKE ? OR s.guardian_name LIKE ?)');
    const like = `%${escapeLike(search)}%`;
    params.push(like, like, like, like);
  }
  if (classId) { where.push('s.current_class_id = ?'); params.push(classId); }
  if (status) { where.push('s.status = ?'); params.push(status); }
  if (gender) { where.push('s.gender = ?'); params.push(gender); }

  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [counts] = await query(`SELECT COUNT(*) AS total FROM students s ${clause}`, params);
  const paging = buildPagination(counts[0].total, page, pageSize);
  const [rows] = await query(
    `${BASE_SELECT} ${clause} ORDER BY s.student_no ASC LIMIT ? OFFSET ?`,
    [...params, paging.pageSize, paging.offset]
  );
  return { rows, paging };
}

async function findById(id) {
  const [rows] = await query(`${BASE_SELECT} WHERE s.id = ? LIMIT 1`, [id]);
  return rows[0] || null;
}

async function findByUserId(userId) {
  const [rows] = await query(`${BASE_SELECT} WHERE s.user_id = ? LIMIT 1`, [userId]);
  return rows[0] || null;
}

async function getLookups() {
  const [classes] = await query(`
    SELECT c.id, c.name, c.section, c.level
    FROM classes c JOIN academic_years ay ON ay.id = c.academic_year_id
    WHERE ay.is_current = 1 ORDER BY c.level, c.name
  `);
  const [parents] = await query(
    "SELECT id, full_name, email FROM users WHERE role = 'parent' AND is_active = 1 ORDER BY full_name"
  );
  const [years] = await query('SELECT id, name FROM academic_years WHERE is_current = 1 LIMIT 1');
  return { classes, parents, currentYear: years[0] || null };
}

async function create(data) {
  const conn = await getConnection();
  try {
    await conn.beginTransaction();
    let userId = data.user_id || null;

    if (data.create_account && data.account_username && data.account_password) {
      const hash = await bcrypt.hash(data.account_password, 12);
      const [u] = await conn.query(
        `INSERT INTO users (username, email, password_hash, role, full_name, phone)
         VALUES (?, ?, ?, 'student', ?, ?)`,
        [data.account_username, data.account_email || null, hash,
         fullName(data), data.phone || null]
      );
      userId = u.insertId;
    }

    const studentNo = await generateStudentNo();
    const [result] = await conn.query(
      `INSERT INTO students
        (user_id, student_no, first_name, last_name, gender, date_of_birth, place_of_birth,
         address, phone, email, guardian_name, guardian_phone, guardian_relation,
         parent_user_id, current_class_id, admission_date, status, photo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId, studentNo, data.first_name, data.last_name, data.gender,
        data.date_of_birth || null, data.place_of_birth || null, data.address || null,
        data.phone || null, data.email || null,
        data.guardian_name, data.guardian_phone, data.guardian_relation || null,
        data.parent_user_id || null, data.current_class_id || null,
        data.admission_date || new Date().toISOString().slice(0, 10),
        data.status || 'Active', data.photo || null,
      ]
    );
    const studentId = result.insertId;

    if (data.current_class_id) {
      const [years] = await conn.query('SELECT id FROM academic_years WHERE is_current = 1 LIMIT 1');
      if (years[0]) {
        await conn.query(
          `INSERT INTO enrollments (student_id, class_id, academic_year_id, enrolled_at)
           VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE class_id = VALUES(class_id), status = 'Active'`,
          [studentId, data.current_class_id, years[0].id, data.admission_date || new Date().toISOString().slice(0, 10)]
        );
      }
    }
    await conn.commit();
    return { id: studentId, student_no: studentNo, user_id: userId };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

const UPDATABLE = [
  'first_name', 'last_name', 'gender', 'date_of_birth', 'place_of_birth', 'address',
  'phone', 'email', 'guardian_name', 'guardian_phone', 'guardian_relation',
  'parent_user_id', 'current_class_id', 'admission_date', 'status', 'photo',
];

async function update(id, data) {
  const sets = [];
  const params = [];
  for (const field of UPDATABLE) {
    if (Object.prototype.hasOwnProperty.call(data, field)) {
      sets.push(`${field} = ?`);
      params.push(data[field] === '' ? null : data[field]);
    }
  }
  if (!sets.length) return false;
  params.push(id);
  const [res] = await query(`UPDATE students SET ${sets.join(', ')} WHERE id = ?`, params);

  if (data.current_class_id) {
    const [years] = await query('SELECT id FROM academic_years WHERE is_current = 1 LIMIT 1');
    if (years[0]) {
      await query(
        `INSERT INTO enrollments (student_id, class_id, academic_year_id, enrolled_at)
         VALUES (?, ?, ?, CURDATE())
         ON DUPLICATE KEY UPDATE class_id = VALUES(class_id), status = 'Active'`,
        [id, data.current_class_id, years[0].id]
      );
    }
  }
  return res.affectedRows > 0;
}

async function setStatus(id, status) {
  const [res] = await query('UPDATE students SET status = ? WHERE id = ?', [status, id]);
  return res.affectedRows > 0;
}

async function remove(id) {
  const [res] = await query('DELETE FROM students WHERE id = ?', [id]);
  return res.affectedRows > 0;
}

async function getAttendanceSummary(studentId) {
  const [rows] = await query(
    `SELECT status, COUNT(*) AS count FROM attendance WHERE student_id = ? GROUP BY status`,
    [studentId]
  );
  const out = { Present: 0, Absent: 0, Late: 0, Excused: 0, total: 0 };
  rows.forEach((r) => { out[r.status] = Number(r.count); out.total += Number(r.count); });
  out.rate = out.total ? Math.round(((out.Present + out.Late) / out.total) * 1000) / 10 : 0;
  return out;
}

async function getMarks(studentId) {
  const [rows] = await query(
    `SELECT e.name AS exam_name, e.id AS exam_id, t.name AS term_name, ay.name AS year_name,
            s.name AS subject_name, s.code AS subject_code, m.score, m.max_score, m.grade, m.remark
     FROM marks m
     JOIN exams e ON e.id = m.exam_id
     JOIN terms t ON t.id = e.term_id
     JOIN academic_years ay ON ay.id = e.academic_year_id
     JOIN subjects s ON s.id = m.subject_id
     WHERE m.student_id = ?
     ORDER BY ay.id DESC, t.id DESC, e.id DESC, s.name ASC`,
    [studentId]
  );
  return rows;
}

async function getFeeSummary(studentId) {
  const [rows] = await query(
    `SELECT fi.id, fi.invoice_no, fi.amount_due, fi.status, fi.due_date,
            ft.name AS fee_type, t.name AS term_name, ay.name AS year_name,
            COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = fi.id), 0) AS paid
     FROM fee_invoices fi
     JOIN fee_types ft ON ft.id = fi.fee_type_id
     JOIN terms t ON t.id = fi.term_id
     JOIN academic_years ay ON ay.id = fi.academic_year_id
     WHERE fi.student_id = ?
     ORDER BY ay.id DESC, t.id DESC, ft.name ASC`,
    [studentId]
  );
  let due = 0, paid = 0;
  rows.forEach((r) => { due += Number(r.amount_due); paid += Number(r.paid); });
  return { invoices: rows, totalDue: due, totalPaid: paid, balance: due - paid };
}

module.exports = {
  generateStudentNo,
  list,
  findById,
  findByUserId,
  getLookups,
  create,
  update,
  setStatus,
  remove,
  getAttendanceSummary,
  getMarks,
  getFeeSummary,
};
