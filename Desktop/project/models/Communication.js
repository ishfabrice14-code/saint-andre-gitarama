const { query } = require('../config/database');
const NotificationService = require('../services/NotificationService');
const { escapeLike } = require('./helpers');

async function getChildrenOfParent(userId) {
  const [rows] = await query(
    `SELECT DISTINCT s.id, s.first_name, s.last_name, s.student_no, s.current_class_id, s.photo
     FROM students s WHERE s.parent_user_id = ?
     UNION
     SELECT DISTINCT s.id, s.first_name, s.last_name, s.student_no, s.current_class_id, s.photo
     FROM parent_students ps JOIN parents p ON p.id = ps.parent_id
     JOIN students s ON s.id = ps.student_id WHERE p.user_id = ?`,
    [userId, userId]
  );
  return rows;
}

async function getTeacherClassIds(teacherUserId) {
  const [rows] = await query(
    `SELECT DISTINCT c.id, c.name, c.section FROM classes c
     JOIN teachers t ON t.id = c.class_teacher_id WHERE t.user_id = ?
     UNION
     SELECT DISTINCT c.id, c.name, c.section FROM classes c
     JOIN class_subjects cs ON cs.class_id = c.id
     JOIN teachers t ON t.id = cs.teacher_id WHERE t.user_id = ?`,
    [teacherUserId, teacherUserId]
  );
  return rows;
}

async function getAllowedRecipients(user) {
  const [all] = await query(
    `SELECT u.id, u.full_name, u.role, u.email FROM users u WHERE u.is_active = 1 AND u.id <> ? ORDER BY u.full_name`,
    [user.id]
  );
  if (['super_admin', 'school_admin', 'admin', 'head_teacher'].includes(user.role)) return all;
  if (user.role === 'teacher') {
    const classes = await getTeacherClassIds(user.id);
    const ids = classes.map((c) => c.id);
    if (!ids.length) return all.filter((u) => ['head_teacher', 'school_admin', 'super_admin', 'teacher'].includes(u.role));
    const placeholders = ids.map(() => '?').join(',');
    const [parents] = await query(
      `SELECT DISTINCT u.id, u.full_name, u.role, u.email FROM users u
       JOIN students s ON s.parent_user_id = u.id
       WHERE s.current_class_id IN (${placeholders})
       UNION
       SELECT DISTINCT u.id, u.full_name, u.role, u.email FROM users u
       JOIN parents p ON p.user_id = u.id
       JOIN parent_students ps ON ps.parent_id = p.id
       JOIN students s ON s.id = ps.student_id
       WHERE s.current_class_id IN (${placeholders})`,
      [...ids, ...ids]
    );
    const staff = all.filter((u) => ['head_teacher', 'school_admin', 'super_admin', 'teacher', 'accountant', 'transport_manager'].includes(u.role));
    return [...parents, ...staff].sort((a, b) => a.full_name.localeCompare(b.full_name));
  }
  if (user.role === 'parent') {
    const children = await getChildrenOfParent(user.id);
    const ids = children.map((c) => c.id);
    if (!ids.length) return all.filter((u) => ['head_teacher', 'school_admin', 'super_admin'].includes(u.role));
    const placeholders = ids.map(() => '?').join(',');
    const [teachers] = await query(
      `SELECT DISTINCT u.id, u.full_name, u.role, u.email FROM users u
       JOIN teachers t ON t.user_id = u.id
       JOIN class_subjects cs ON cs.teacher_id = t.id
       WHERE cs.class_id IN (${placeholders})
       UNION
       SELECT DISTINCT u.id, u.full_name, u.role, u.email FROM users u
       JOIN teachers t ON t.user_id = u.id
       JOIN classes c ON c.class_teacher_id = t.id
       WHERE c.id IN (${placeholders})`,
      [...ids, ...ids]
    );
    const admin = all.filter((u) => ['head_teacher', 'school_admin', 'super_admin', 'accountant', 'transport_manager'].includes(u.role));
    return [...teachers, ...admin].sort((a, b) => a.full_name.localeCompare(b.full_name));
  }
  // student
  return all.filter((u) => ['head_teacher', 'school_admin', 'super_admin', 'teacher', 'accountant'].includes(u.role));
}

async function listMessages(userId, { box = 'inbox', search = '' } = {}) {
  const where = [];
  const params = [];
  if (box === 'sent') where.push('m.sender_id = ?');
  else if (box === 'unread') { where.push('m.recipient_id = ? AND m.is_read = 0'); }
  else where.push('m.recipient_id = ?');
  params.push(userId);
  if (search) {
    where.push('(m.subject LIKE ? OR m.body LIKE ? OR su.full_name LIKE ? OR ru.full_name LIKE ?)');
    const like = `%${escapeLike(search)}%`;
    params.push(like, like, like, like);
  }
  const [rows] = await query(
    `SELECT m.*, su.full_name AS sender_name, su.role AS sender_role,
            ru.full_name AS recipient_name, ru.role AS recipient_role,
            s.first_name AS student_first, s.last_name AS student_last
     FROM messages m
     JOIN users su ON su.id = m.sender_id
     JOIN users ru ON ru.id = m.recipient_id
     LEFT JOIN students s ON s.id = m.student_id
     WHERE ${where.join(' AND ')} ORDER BY m.created_at DESC, m.id DESC LIMIT 150`,
    params
  );
  return rows;
}

async function sendMessage({ senderId, recipientId, studentId = null, subject, body }) {
  const [rec] = await query('SELECT id, full_name, role FROM users WHERE id = ? AND is_active = 1 LIMIT 1', [recipientId]);
  if (!rec[0]) throw new Error('Recipient not found.');
  const [r] = await query(
    'INSERT INTO messages (sender_id, recipient_id, student_id, subject, body) VALUES (?, ?, ?, ?, ?)',
    [senderId, recipientId, studentId || null, subject, body]
  );
  await NotificationService.notify({
    userId: recipientId, studentId: studentId || null,
    eventType: 'message_received',
    title: `New message: ${subject}`,
    body: String(body).slice(0, 180),
    dedupeKey: `message:${r.insertId}:${recipientId}`,
    metadata: { message_id: r.insertId, sender_id: senderId },
  });
  return r.insertId;
}

async function markMessageRead(userId, id) {
  const [r] = await query('UPDATE messages SET is_read = 1, read_at = NOW() WHERE id = ? AND recipient_id = ?', [id, userId]);
  return r.affectedRows > 0;
}

async function listAnnouncements(user) {
  const where = ['a.published_at <= NOW()'];
  const params = [];
  const role = user.role;
  if (role === 'parent') {
    where.push(`(a.audience IN ('all','parents') OR (a.class_id IS NOT NULL AND a.class_id IN (
      SELECT s.current_class_id FROM students s WHERE s.parent_user_id = ?
      UNION SELECT s.current_class_id FROM parent_students ps JOIN parents p ON p.id = ps.parent_id JOIN students s ON s.id = ps.student_id WHERE p.user_id = ?
    )))`);
    params.push(user.id, user.id);
  } else if (role === 'student') {
    where.push("(a.audience IN ('all','students') OR (a.class_id IS NOT NULL AND a.class_id IN (SELECT current_class_id FROM students WHERE user_id = ?)))");
    params.push(user.id);
  } else if (role === 'teacher') {
    where.push("(a.audience IN ('all','teachers','staff') OR (a.class_id IS NOT NULL AND (a.class_id IN (SELECT class_id FROM class_subjects cs JOIN teachers t ON t.id = cs.teacher_id WHERE t.user_id = ?) OR a.class_id IN (SELECT c2.id FROM classes c2 JOIN teachers t2 ON t2.id = c2.class_teacher_id WHERE t2.user_id = ?))))");
    params.push(user.id, user.id);
  } else if (role === 'accountant' || role === 'transport_manager') {
    where.push("a.audience IN ('all','staff')");
  }

  const [rows] = await query(
    `SELECT a.*, u.full_name AS published_by_name, c.name AS class_name, c.section
     FROM announcements a
     LEFT JOIN users u ON u.id = a.published_by
     LEFT JOIN classes c ON c.id = a.class_id
     WHERE ${where.join(' AND ')}
     ORDER BY a.pinned DESC, a.published_at DESC LIMIT 100`, params
  );
  return rows;
}

async function createAnnouncement({ title, body, audience = 'all', classId = null, pinned = false, publishedBy }) {
  const [r] = await query(
    `INSERT INTO announcements (title, body, audience, class_id, published_by, pinned, published_at)
     VALUES (?, ?, ?, ?, ?, ?, NOW())`,
    [title, body, audience, classId || null, publishedBy, pinned ? 1 : 0]
  );
  const id = r.insertId;
  // Target recipients by audience
  const roles = audience === 'parents' ? ['parent']
    : audience === 'teachers' ? ['teacher']
    : audience === 'students' ? ['student']
    : audience === 'staff' ? ['super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher', 'accountant', 'transport_manager']
    : ['super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher', 'accountant', 'student', 'parent', 'transport_manager'];
  let sent = 0;
  for (const role of roles) {
    const [users] = await query('SELECT id FROM users WHERE role = ? AND is_active = 1', [role]);
    for (const u of users) {
      if (classId && role === 'parent') {
        const [ok] = await query(
          `SELECT 1 FROM students s WHERE s.current_class_id = ? AND
           (s.parent_user_id = ? OR EXISTS (SELECT 1 FROM parent_students ps JOIN parents p ON p.id = ps.parent_id WHERE ps.student_id = s.id AND p.user_id = ?)) LIMIT 1`,
          [classId, u.id, u.id]
        );
        if (!ok.length) continue;
      }
      const n = await NotificationService.notify({
        userId: u.id, eventType: 'announcement',
        title, body: String(body).slice(0, 200),
        dedupeKey: `announcement:${id}:${u.id}`,
        metadata: { announcement_id: id },
      });
      if (n) sent++;
    }
  }
  return { id, sent };
}

async function deleteAnnouncement(id) {
  const [r] = await query('DELETE FROM announcements WHERE id = ?', [id]);
  return r.affectedRows > 0;
}

module.exports = {
  getChildrenOfParent, getTeacherClassIds, getAllowedRecipients,
  listMessages, sendMessage, markMessageRead,
  listAnnouncements, createAnnouncement, deleteAnnouncement,
};
