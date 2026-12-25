const { query } = require('../config/database');
const { escapeLike, buildPagination } = require('./helpers');

async function listParents({ search = '', page = 1, pageSize = 25 } = {}) {
  const where = ["u.role = 'parent'"], params = [];
  if (search) {
    where.push('(u.full_name LIKE ? OR u.username LIKE ? OR u.email LIKE ? OR p.whatsapp_phone LIKE ?)');
    const like = `%${escapeLike(search)}%`;
    params.push(like, like, like, like);
  }
  const clause = 'WHERE ' + where.join(' AND ');
  const [counts] = await query(
    `SELECT COUNT(*) AS total FROM users u LEFT JOIN parents p ON p.user_id = u.id ${clause}`, params
  );
  const paging = buildPagination(counts[0].total, page, pageSize);
  const [rows] = await query(
    `SELECT u.id, u.username, u.email, u.full_name, u.phone, u.is_active, u.last_login_at,
            p.id AS parent_id, p.relationship, p.occupation, p.address, p.whatsapp_phone,
            p.preferred_language, p.consent_transport, p.consent_date
     FROM users u LEFT JOIN parents p ON p.user_id = u.id
     ${clause} ORDER BY u.full_name LIMIT ? OFFSET ?`,
    [...params, paging.pageSize, paging.offset]
  );

  // Linked children from both direct link and parent_students table
  const [children] = await query(
    `SELECT s.id AS student_id, s.student_no, s.first_name, s.last_name, s.parent_user_id,
            p.user_id AS linked_user_id, c.name AS class_name, c.section
     FROM students s
     LEFT JOIN classes c ON c.id = s.current_class_id
     LEFT JOIN parent_students ps ON ps.student_id = s.id
     LEFT JOIN parents p ON p.id = ps.parent_id
     WHERE s.parent_user_id IS NOT NULL OR ps.id IS NOT NULL
     ORDER BY s.student_no`
  );
  const byParent = new Map();
  for (const ch of children) {
    const uid = ch.parent_user_id || ch.linked_user_id;
    if (!uid) continue;
    if (!byParent.has(uid)) byParent.set(uid, []);
    byParent.get(uid).push({
      id: ch.student_id, student_no: ch.student_no,
      name: `${ch.first_name} ${ch.last_name}`,
      class_name: ch.class_name, section: ch.section,
      direct: Boolean(ch.parent_user_id),
    });
  }
  rows.forEach((r) => {
    const list = byParent.get(r.id) || [];
    r.children = list.filter((c, i, arr) => arr.findIndex((x) => x.id === c.id) === i);
  });
  return { rows, paging };
}

async function listLinkableStudents() {
  const [rows] = await query(
    `SELECT s.id, s.student_no, s.first_name, s.last_name, s.parent_user_id,
            c.name AS class_name, c.section, u.full_name AS linked_parent
     FROM students s
     LEFT JOIN classes c ON c.id = s.current_class_id
     LEFT JOIN users u ON u.id = s.parent_user_id
     ORDER BY s.student_no`
  );
  return rows;
}

async function linkStudent(parentUserId, studentId, relationship = 'Parent') {
  const [u] = await query('SELECT id FROM users WHERE id = ? AND role = ? LIMIT 1', [parentUserId, 'parent']);
  if (!u.length) throw new Error('Parent account not found.');
  const [s] = await query('SELECT id FROM students WHERE id = ? LIMIT 1', [studentId]);
  if (!s.length) throw new Error('Student not found.');
  await query('INSERT IGNORE INTO parents (user_id, relationship) VALUES (?, ?)', [parentUserId, relationship || 'Parent']);
  const [p] = await query('SELECT id FROM parents WHERE user_id = ? LIMIT 1', [parentUserId]);
  await query(
    `INSERT INTO parent_students (parent_id, student_id, relationship) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE relationship = VALUES(relationship)`,
    [p[0].id, studentId, relationship || 'Parent']
  );
  await query('UPDATE students SET parent_user_id = ? WHERE id = ?', [parentUserId, studentId]);
}

async function unlinkStudent(parentUserId, studentId) {
  const [p] = await query('SELECT id FROM parents WHERE user_id = ? LIMIT 1', [parentUserId]);
  if (p[0]) {
    await query('DELETE FROM parent_students WHERE parent_id = ? AND student_id = ?', [p[0].id, studentId]);
  }
  await query('UPDATE students SET parent_user_id = NULL WHERE id = ? AND parent_user_id = ?', [studentId, parentUserId]);
}

module.exports = { listParents, listLinkableStudents, linkStudent, unlinkStudent };
