const bcrypt = require('bcrypt');
const { query, getConnection } = require('../config/database');
const Student = require('./Student');
const NotificationService = require('../services/NotificationService');

const ALLOWED_ROLES = ['student', 'parent', 'teacher'];

function splitName(fullName, first = '', last = '') {
  const f = String(first || '').trim();
  const l = String(last || '').trim();
  if (f && l) return { first_name: f, last_name: l };
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  return {
    first_name: f || parts[0] || 'Unknown',
    last_name: l || parts.slice(1).join(' ') || parts[0] || 'Student',
  };
}

async function generateStudentNoOnConn(conn) {
  const [years] = await conn.query('SELECT name FROM academic_years WHERE is_current = 1 LIMIT 1');
  const year = years[0]?.name?.slice(0, 4) || String(new Date().getFullYear());
  const prefix = `SAG-${year}-`;
  const [rows] = await conn.query(
    'SELECT student_no FROM students WHERE student_no LIKE ? ORDER BY student_no DESC LIMIT 1',
    [`${prefix}%`]
  );
  const lastNum = rows[0] ? parseInt(rows[0].student_no.split('-').pop(), 10) : 0;
  return prefix + String((Number.isNaN(lastNum) ? 0 : lastNum) + 1).padStart(4, '0');
}

async function generateEmployeeNo(conn) {
  const [rows] = await conn.query(
    "SELECT employee_no FROM teachers WHERE employee_no LIKE 'SAG-T-%' ORDER BY employee_no DESC LIMIT 1"
  );
  const year = new Date().getFullYear();
  const prefix = `SAG-T-${year}-`;
  const last = rows[0] ? parseInt(rows[0].employee_no.split('-').pop(), 10) : 0;
  return prefix + String((Number.isNaN(last) ? 0 : last) + 1).padStart(3, '0');
}

async function createUser(conn, data, role, fullName) {
  const hash = await bcrypt.hash(data.password, 12);
  const [res] = await conn.query(
    `INSERT INTO users (username, email, password_hash, role, full_name, phone)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      String(data.username || '').trim().toLowerCase(),
      String(data.email || '').trim().toLowerCase(),
      hash, role, fullName, data.phone || null,
    ]
  );
  return res.insertId;
}

async function registerStudent(data, photo = null) {
  const conn = await getConnection();
  try {
    await conn.beginTransaction();
    const name = splitName(data.full_name, data.first_name, data.last_name);
    const fullName = `${name.first_name} ${name.last_name}`.trim();
    const userId = await createUser(conn, data, 'student', fullName);

    const studentNo = await generateStudentNoOnConn(conn);
    const [res] = await conn.query(
      `INSERT INTO students
        (user_id, student_no, first_name, last_name, gender, date_of_birth, place_of_birth,
         address, phone, email, guardian_name, guardian_phone, guardian_relation,
         current_class_id, admission_date, status, photo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURDATE(), 'Active', ?)`,
      [
        userId, studentNo, name.first_name, name.last_name,
        data.gender === 'Female' ? 'Female' : 'Male',
        data.date_of_birth || null, data.place_of_birth || null,
        data.address || null, data.phone || null, String(data.email || '').trim().toLowerCase(),
        data.guardian_name || fullName, data.guardian_phone || data.phone || '',
        data.guardian_relation || 'Parent',
        data.current_class_id || null, photo,
      ]
    );
    const studentId = res.insertId;
    if (data.current_class_id) {
      const [years] = await conn.query('SELECT id FROM academic_years WHERE is_current = 1 LIMIT 1');
      if (years[0]) {
        await conn.query(
          `INSERT INTO enrollments (student_id, class_id, academic_year_id, enrolled_at)
           VALUES (?, ?, ?, CURDATE())
           ON DUPLICATE KEY UPDATE class_id = VALUES(class_id), status = 'Active'`,
          [studentId, data.current_class_id, years[0].id]
        );
      }
    }
    await conn.commit();
    return { user_id: userId, student_id: studentId, student_no: studentNo, full_name: fullName };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function registerParent(data) {
  const conn = await getConnection();
  try {
    await conn.beginTransaction();
    const fullName = String(data.full_name || '').trim();
    const userId = await createUser(conn, data, 'parent', fullName);
    const language = ['English', 'Kinyarwanda', 'French'].includes(data.preferred_language)
      ? data.preferred_language : 'English';
    await conn.query(
      `INSERT INTO parents (user_id, relationship, occupation, address, whatsapp_phone, preferred_language)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [userId, data.relationship || 'Parent', data.occupation || null,
       data.address || null, data.whatsapp_phone || data.phone || null, language]
    );

    let linked = false;
    const studentNo = String(data.student_no || '').trim();
    if (studentNo) {
      const [students] = await conn.query(
        'SELECT id, parent_user_id FROM students WHERE student_no = ? LIMIT 1', [studentNo]
      );
      if (students[0] && !students[0].parent_user_id) {
        const [parentRows] = await conn.query('SELECT id FROM parents WHERE user_id = ? LIMIT 1', [userId]);
        await conn.query(
          `INSERT INTO parent_students (parent_id, student_id, relationship) VALUES (?, ?, ?)
           ON DUPLICATE KEY UPDATE relationship = VALUES(relationship)`,
          [parentRows[0].id, students[0].id, data.relationship || 'Parent']
        );
        await conn.query('UPDATE students SET parent_user_id = ? WHERE id = ?', [userId, students[0].id]);
        linked = true;
      }
    }
    await conn.commit();
    return { user_id: userId, full_name: fullName, linked };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function registerTeacher(data, photo = null) {
  const conn = await getConnection();
  try {
    await conn.beginTransaction();
    const name = splitName(data.full_name, data.first_name, data.last_name);
    const fullName = `${name.first_name} ${name.last_name}`.trim();
    const userId = await createUser(conn, data, 'teacher', fullName);
    const employeeNo = await generateEmployeeNo(conn);
    await conn.query(
      `INSERT INTO teachers
        (user_id, employee_no, first_name, last_name, gender, phone, email,
         address, qualification, specialization, hire_date, status, photo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURDATE(), 'Active', ?)`,
      [
        userId, employeeNo, name.first_name, name.last_name,
        data.gender === 'Female' ? 'Female' : 'Male',
        data.phone || null, String(data.email || '').trim().toLowerCase(),
        data.address || null, data.qualification || null, data.specialization || null, photo,
      ]
    );
    await conn.commit();
    return { user_id: userId, employee_no: employeeNo, full_name: fullName };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// ---- Student-initiated registration requests ----
async function createRequest(data, photo, userId) {
  const [res] = await query(
    `INSERT INTO registration_requests
      (submitted_by, first_name, last_name, gender, date_of_birth, guardian_name,
       guardian_phone, current_class_id, notes, photo, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending')`,
    [
      userId, String(data.first_name || '').trim(), String(data.last_name || '').trim(),
      data.gender === 'Female' ? 'Female' : 'Male', data.date_of_birth || null,
      String(data.guardian_name || '').trim(), String(data.guardian_phone || '').trim(),
      data.current_class_id || null, data.notes || null, photo,
    ]
  );
  return res.insertId;
}

async function listRequests(userId, role) {
  const isReviewer = ['super_admin', 'school_admin', 'admin', 'head_teacher'].includes(role);
  const [rows] = await query(
    `SELECT r.*, u.full_name AS submitted_by_name, u.username AS submitted_by_username,
            c.name AS class_name, c.section,
            rv.full_name AS reviewed_by_name
     FROM registration_requests r
     LEFT JOIN users u ON u.id = r.submitted_by
     LEFT JOIN classes c ON c.id = r.current_class_id
     LEFT JOIN users rv ON rv.id = r.reviewed_by
     ${isReviewer ? '' : 'WHERE r.submitted_by = ?'}
     ORDER BY r.status = 'Pending' DESC, r.id DESC
     LIMIT 100`,
    isReviewer ? [] : [userId]
  );
  return rows;
}

async function findRequest(id) {
  const [rows] = await query('SELECT * FROM registration_requests WHERE id = ? LIMIT 1', [id]);
  return rows[0] || null;
}

async function reviewRequest(id, decision, reviewer, reviewNote = '') {
  const reqRow = await findRequest(id);
  if (!reqRow) return null;
  if (reqRow.status !== 'Pending') return { alreadyReviewed: true };

  let student = null;
  if (decision === 'Approved') {
    student = await Student.create({
      first_name: reqRow.first_name,
      last_name: reqRow.last_name,
      gender: reqRow.gender,
      date_of_birth: reqRow.date_of_birth,
      guardian_name: reqRow.guardian_name,
      guardian_phone: reqRow.guardian_phone,
      current_class_id: reqRow.current_class_id,
      photo: reqRow.photo,
      status: 'Active',
    });
  }
  await query(
    `UPDATE registration_requests
     SET status = ?, reviewed_by = ?, review_note = ?, reviewed_at = NOW(), student_id = ?
     WHERE id = ?`,
    [decision, reviewer.id, reviewNote || null, student?.id || null, id]
  );
  if (student) {
    await NotificationService.notify({
      userId: reqRow.submitted_by,
      eventType: 'registration_update',
      title: 'Student Registration Approved',
      body: `${student.first_name} ${student.last_name} has been admitted to SAINT ANDRÉ GITARAMA with ID ${student.student_no}.`,
      metadata: { sender_id: reviewer.id, sender_name: reviewer.full_name, sender_role: reviewer.role },
    });
  } else if (decision === 'Rejected') {
    await NotificationService.notify({
      userId: reqRow.submitted_by,
      eventType: 'registration_update',
      title: 'Student Registration Update',
      body: `Your registration request for ${reqRow.first_name} ${reqRow.last_name} was not approved.${reviewNote ? ' Note: ' + reviewNote : ''}`,
      metadata: { sender_id: reviewer.id, sender_name: reviewer.full_name, sender_role: reviewer.role },
    });
  }
  return {
    status: decision,
    student: student ? { ...student, first_name: reqRow.first_name, last_name: reqRow.last_name } : null,
  };
}

module.exports = {
  ALLOWED_ROLES, splitName, registerStudent, registerParent, registerTeacher,
  createRequest, listRequests, findRequest, reviewRequest,
};
