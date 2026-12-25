const { query, getConnection } = require('../config/database');
const { escapeLike } = require('./helpers');

const CLASS_SELECT = `
  SELECT c.*, ay.name AS year_name,
         CONCAT(t.first_name, ' ', t.last_name) AS class_teacher,
         (SELECT COUNT(*) FROM students s WHERE s.current_class_id = c.id AND s.status = 'Active') AS student_count,
         (SELECT COUNT(*) FROM class_subjects cs WHERE cs.class_id = c.id AND cs.academic_year_id = c.academic_year_id) AS subject_count
  FROM classes c
  JOIN academic_years ay ON ay.id = c.academic_year_id
  LEFT JOIN teachers t ON t.id = c.class_teacher_id
`;

async function listClasses({ yearId = '', level = '', search = '' } = {}) {
  const where = [], params = [];
  if (yearId) { where.push('c.academic_year_id = ?'); params.push(yearId); }
  if (level) { where.push('c.level = ?'); params.push(level); }
  if (search) {
    where.push('(c.name LIKE ? OR c.section LIKE ? OR c.room LIKE ?)');
    const like = `%${escapeLike(search)}%`;
    params.push(like, like, like);
  }
  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [rows] = await query(`${CLASS_SELECT} ${clause} ORDER BY ay.id DESC, FIELD(c.level,'Nursery','Primary','Secondary'), c.name, c.section`, params);
  return rows;
}

async function findClassById(id) {
  const [rows] = await query(`${CLASS_SELECT} WHERE c.id = ? LIMIT 1`, [id]);
  return rows[0] || null;
}

async function createClass(data) {
  const [r] = await query(
    `INSERT INTO classes (name, level, section, academic_year_id, class_teacher_id, capacity, room)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [data.name, data.level, data.section || 'A', data.academic_year_id,
     data.class_teacher_id || null, data.capacity || 40, data.room || null]
  );
  return r.insertId;
}

async function updateClass(id, data) {
  const fields = ['name', 'level', 'section', 'academic_year_id', 'class_teacher_id', 'capacity', 'room'];
  const sets = [], params = [];
  for (const f of fields) {
    if (Object.prototype.hasOwnProperty.call(data, f)) {
      sets.push(`${f} = ?`);
      params.push(data[f] === '' ? null : data[f]);
    }
  }
  if (!sets.length) return false;
  params.push(id);
  const [r] = await query(`UPDATE classes SET ${sets.join(', ')} WHERE id = ?`, params);
  return r.affectedRows > 0;
}

async function deleteClass(id) {
  const [r] = await query('DELETE FROM classes WHERE id = ?', [id]);
  return r.affectedRows > 0;
}

async function getClassStudents(classId) {
  const [rows] = await query(
    `SELECT s.id, s.student_no, s.first_name, s.last_name, s.gender, s.status
     FROM students s WHERE s.current_class_id = ?
     ORDER BY s.last_name, s.first_name`,
    [classId]
  );
  return rows;
}

async function getClassSubjects(classId, academicYearId) {
  const [rows] = await query(
    `SELECT cs.id, cs.subject_id, cs.teacher_id, s.code, s.name AS subject_name,
            CONCAT(t.first_name, ' ', t.last_name) AS teacher_name
     FROM class_subjects cs
     JOIN subjects s ON s.id = cs.subject_id
     LEFT JOIN teachers t ON t.id = cs.teacher_id
     WHERE cs.class_id = ? AND cs.academic_year_id = ?
     ORDER BY s.name`,
    [classId, academicYearId]
  );
  return rows;
}

async function assignStudents(classId, studentIds, academicYearId) {
  const conn = await getConnection();
  try {
    await conn.beginTransaction();
    // Remove students previously in this class for this year (move to unassigned)
    await conn.query(
      'UPDATE students SET current_class_id = NULL WHERE current_class_id = ?',
      [classId]
    );
    await conn.query(
      `UPDATE enrollments SET status = 'Transferred' WHERE class_id = ? AND academic_year_id = ?`,
      [classId, academicYearId]
    );
    for (const sid of studentIds) {
      await conn.query('UPDATE students SET current_class_id = ? WHERE id = ?', [classId, sid]);
      await conn.query(
        `INSERT INTO enrollments (student_id, class_id, academic_year_id, enrolled_at)
         VALUES (?, ?, ?, CURDATE())
         ON DUPLICATE KEY UPDATE class_id = VALUES(class_id), status = 'Active'`,
        [sid, classId, academicYearId]
      );
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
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

async function removeClassSubject(id) {
  const [r] = await query('DELETE FROM class_subjects WHERE id = ?', [id]);
  return r.affectedRows > 0;
}

// ---- Academic years & terms ----
async function listYears() {
  const [rows] = await query('SELECT * FROM academic_years ORDER BY name DESC');
  return rows;
}

async function createYear(data) {
  const conn = await getConnection();
  try {
    await conn.beginTransaction();
    if (data.is_current) await conn.query('UPDATE academic_years SET is_current = 0');
    const [r] = await conn.query(
      'INSERT INTO academic_years (name, start_date, end_date, is_current) VALUES (?, ?, ?, ?)',
      [data.name, data.start_date, data.end_date, data.is_current ? 1 : 0]
    );
    await conn.commit();
    return r.insertId;
  } catch (err) { await conn.rollback(); throw err; } finally { conn.release(); }
}

async function setCurrentYear(id) {
  const conn = await getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('UPDATE academic_years SET is_current = 0');
    await conn.query('UPDATE academic_years SET is_current = 1 WHERE id = ?', [id]);
    await conn.commit();
  } catch (err) { await conn.rollback(); throw err; } finally { conn.release(); }
}

async function listTerms(yearId = null) {
  const [rows] = await query(
    `SELECT t.*, ay.name AS year_name FROM terms t
     JOIN academic_years ay ON ay.id = t.academic_year_id
     ${yearId ? 'WHERE t.academic_year_id = ?' : ''}
     ORDER BY ay.id DESC, FIELD(t.name, 'Term 1','Term 2','Term 3')`,
    yearId ? [yearId] : []
  );
  return rows;
}

async function createTerm(data) {
  const conn = await getConnection();
  try {
    await conn.beginTransaction();
    if (data.is_current) await conn.query('UPDATE terms SET is_current = 0');
    const [r] = await conn.query(
      'INSERT INTO terms (academic_year_id, name, start_date, end_date, is_current) VALUES (?, ?, ?, ?, ?)',
      [data.academic_year_id, data.name, data.start_date, data.end_date, data.is_current ? 1 : 0]
    );
    await conn.commit();
    return r.insertId;
  } catch (err) { await conn.rollback(); throw err; } finally { conn.release(); }
}

async function setCurrentTerm(id) {
  const conn = await getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('UPDATE terms SET is_current = 0');
    await conn.query('UPDATE terms SET is_current = 1 WHERE id = ?', [id]);
    await conn.commit();
  } catch (err) { await conn.rollback(); throw err; } finally { conn.release(); }
}

// ---- Subjects ----
async function listSubjects() {
  const [rows] = await query('SELECT * FROM subjects ORDER BY name');
  return rows;
}

async function createSubject(data) {
  const [r] = await query(
    'INSERT INTO subjects (code, name, level) VALUES (?, ?, ?)',
    [data.code.toUpperCase(), data.name, data.level || 'All']
  );
  return r.insertId;
}

async function updateSubject(id, data) {
  const [r] = await query(
    'UPDATE subjects SET code = ?, name = ?, level = ?, is_active = ? WHERE id = ?',
    [data.code.toUpperCase(), data.name, data.level || 'All', data.is_active ? 1 : 0, id]
  );
  return r.affectedRows > 0;
}

async function deleteSubject(id) {
  const [r] = await query('DELETE FROM subjects WHERE id = ?', [id]);
  return r.affectedRows > 0;
}

async function getLookups() {
  const [years] = await query('SELECT * FROM academic_years ORDER BY name DESC');
  const [terms] = await query('SELECT * FROM terms ORDER BY academic_year_id DESC');
  const [teachers] = await query("SELECT id, first_name, last_name FROM teachers WHERE status = 'Active' ORDER BY first_name");
  const [subjects] = await query('SELECT id, code, name, level FROM subjects WHERE is_active = 1 ORDER BY name');
  const [students] = await query("SELECT id, student_no, first_name, last_name, current_class_id FROM students WHERE status = 'Active' ORDER BY last_name, first_name");
  return { years, terms, teachers, subjects, students };
}

module.exports = {
  listClasses, findClassById, createClass, updateClass, deleteClass,
  getClassStudents, getClassSubjects, assignStudents, assignSubject, removeClassSubject,
  listYears, createYear, setCurrentYear, listTerms, createTerm, setCurrentTerm,
  listSubjects, createSubject, updateSubject, deleteSubject, getLookups,
};
