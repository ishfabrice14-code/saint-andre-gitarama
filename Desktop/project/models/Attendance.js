const crypto = require('crypto');
const QRCode = require('qrcode');
const { query } = require('../config/database');
const { escapeLike } = require('./helpers');
const NotificationService = require('../services/NotificationService');

const REGISTER_SELECT = `
  SELECT s.id AS student_id, s.student_no, s.first_name, s.last_name, s.current_class_id,
         c.name AS class_name, c.section,
         a.id AS attendance_id, a.status, a.remark, a.attendance_date,
         ae.event_time AS arrival_time, de.event_time AS departure_time
  FROM students s
  LEFT JOIN classes c ON c.id = s.current_class_id
  LEFT JOIN attendance a ON a.student_id = s.id AND a.attendance_date = ?
  LEFT JOIN attendance_events ae ON ae.student_id = s.id AND ae.event_date = ? AND ae.event_type = 'arrival'
  LEFT JOIN attendance_events de ON de.student_id = s.id AND de.event_date = ? AND de.event_type = 'departure'
`;

async function getRegister({ date, classId = '', search = '', parentUserId = null } = {}) {
  const where = ["s.status = 'Active'"];
  const params = [date, date, date];
  if (classId) { where.push('s.current_class_id = ?'); params.push(classId); }
  if (parentUserId) {
    where.push('(s.parent_user_id = ? OR EXISTS (SELECT 1 FROM parent_students ps JOIN parents p ON p.id = ps.parent_id WHERE ps.student_id = s.id AND p.user_id = ?))');
    params.push(parentUserId, parentUserId);
  }
  if (search) {
    where.push('(s.first_name LIKE ? OR s.last_name LIKE ? OR s.student_no LIKE ?)');
    const like = `%${escapeLike(search)}%`;
    params.push(like, like, like);
  }
  const [rows] = await query(
    `${REGISTER_SELECT} WHERE ${where.join(' AND ')} ORDER BY c.name, c.section, s.last_name, s.first_name`,
    params
  );
  return rows;
}

async function upsertAttendance({ studentId, date, status, remark = '', classId = null, termId = null, recordedBy = null }) {
  if (!['Present', 'Absent', 'Late', 'Excused'].includes(status)) throw new Error('Invalid attendance status.');
  const [student] = await query(
    `SELECT s.*, c.name AS class_name, c.section FROM students s
     LEFT JOIN classes c ON c.id = s.current_class_id WHERE s.id = ? LIMIT 1`,
    [studentId]
  );
  if (!student[0]) throw new Error('Student not found.');
  const cls = classId || student[0].current_class_id;
  if (!cls) throw new Error('Student is not assigned to a class.');

  await query(
    `INSERT INTO attendance (student_id, class_id, term_id, attendance_date, status, remark, recorded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE status = VALUES(status), remark = VALUES(remark), recorded_by = VALUES(recorded_by)`,
    [studentId, cls, termId, date, status, remark || null, recordedBy]
  );

  if (status === 'Absent') {
    await NotificationService.notifyParentsOfStudent(studentId, {
      eventType: 'student_absence',
      title: 'Student Absence Notice',
      body: `SAINT ANDRÉ GITARAMA: ${student[0].first_name} ${student[0].last_name} was marked absent on ${date}. Please contact the class teacher if this is unexpected.`,
      dedupeKeyPrefix: `absence:${date}`,
      metadata: { student_id: studentId, date, class_id: cls },
    });
  }
  return { student: student[0], status };
}

async function bulkUpsert(items, meta) {
  let saved = 0;
  for (const item of items) {
    if (!item.student_id || !item.status) continue;
    await upsertAttendance({
      studentId: item.student_id,
      date: meta.date,
      status: item.status,
      remark: item.remark || '',
      classId: meta.classId || null,
      termId: meta.termId || null,
      recordedBy: meta.recordedBy,
    });
    saved++;
  }
  return saved;
}

async function listEvents({ date = '', search = '', studentId = null, parentUserId = null, limit = 100 } = {}) {
  const where = [], params = [];
  if (date) { where.push('e.event_date = ?'); params.push(date); }
  if (studentId) { where.push('e.student_id = ?'); params.push(studentId); }
  if (parentUserId) {
    where.push('(s.parent_user_id = ? OR EXISTS (SELECT 1 FROM parent_students ps JOIN parents p ON p.id = ps.parent_id WHERE ps.student_id = s.id AND p.user_id = ?))');
    params.push(parentUserId, parentUserId);
  }
  if (search) {
    where.push('(s.first_name LIKE ? OR s.last_name LIKE ? OR s.student_no LIKE ?)');
    const like = `%${escapeLike(search)}%`;
    params.push(like, like, like);
  }
  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [rows] = await query(
    `SELECT e.*, s.first_name, s.last_name, s.student_no, c.name AS class_name, c.section,
            u.full_name AS recorded_by_name
     FROM attendance_events e
     JOIN students s ON s.id = e.student_id
     LEFT JOIN classes c ON c.id = e.class_id
     LEFT JOIN users u ON u.id = e.recorded_by
     ${clause}
     ORDER BY e.event_time DESC, e.id DESC LIMIT ?`,
    [...params, limit]
  );
  return rows;
}

async function recordGateEvent({ studentId, studentNo, eventType, method = 'staff', qrToken = null, recordedBy = null, eventTime = null }) {
  if (!['arrival', 'departure'].includes(eventType)) throw new Error('Invalid event type.');
  let student = null;
  if (studentId) {
    const [r] = await query('SELECT * FROM students WHERE id = ? LIMIT 1', [studentId]);
    student = r[0];
  } else if (studentNo) {
    const [r] = await query('SELECT * FROM students WHERE student_no = ? LIMIT 1', [String(studentNo).trim().toUpperCase()]);
    student = r[0];
  }
  if (!student) throw new Error('Student not found for the provided ID.');

  const when = eventTime ? new Date(eventTime) : new Date();
  if (Number.isNaN(when.getTime())) throw new Error('Invalid event time.');
  const pad = (n) => String(n).padStart(2, '0');
  const dateStr = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}`;
  // Store local-server datetime (MySQL DATETIME) for exact arrival/departure time
  const mysqlTime = `${dateStr} ${pad(when.getHours())}:${pad(when.getMinutes())}:${pad(when.getSeconds())}`;

  try {
    await query(
      `INSERT INTO attendance_events (student_id, class_id, event_type, event_date, event_time, method, qr_token, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [student.id, student.current_class_id, eventType, dateStr, mysqlTime, method, qrToken, recordedBy]
    );
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return { duplicate: true, student, eventType, date: dateStr, time: mysqlTime };
    }
    throw err;
  }

  // Sync daily attendance register on arrival (late after 08:00)
  if (eventType === 'arrival' && student.current_class_id) {
    const hour = when.getHours() + when.getMinutes() / 60;
    const status = hour > 8 ? 'Late' : 'Present';
    await query(
      `INSERT INTO attendance (student_id, class_id, attendance_date, status, recorded_by)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE status = IF(status = 'Absent', VALUES(status), status)`,
      [student.id, student.current_class_id, dateStr, status, recordedBy]
    );
  }

  if (eventType === 'arrival') await NotificationService.notifyArrival(student, mysqlTime, method);
  else await NotificationService.notifyDeparture(student, mysqlTime, method);

  return { duplicate: false, student, eventType, date: dateStr, time: mysqlTime };
}

async function createQrToken(studentId, createdBy, validityMinutes = 60) {
  const raw = crypto.randomBytes(24).toString('hex');
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  const validFrom = new Date();
  const validUntil = new Date(validFrom.getTime() + Number(validityMinutes || 60) * 60000);
  const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  await query(
    `INSERT INTO qr_attendance_tokens (student_id, token_hash, valid_from, valid_until, created_by)
     VALUES (?, ?, ?, ?, ?)`,
    [studentId, hash, fmt(validFrom), fmt(validUntil), createdBy]
  );
  const [student] = await query('SELECT student_no, first_name, last_name FROM students WHERE id = ?', [studentId]);
  const png = await QRCode.toDataURL(JSON.stringify({ s: student[0].student_no, t: raw, e: 'SAG' }), { width: 220, margin: 1 });
  return { png, token: raw, validUntil, student: student[0] };
}

async function verifyQrPayload(payload, eventType, recordedBy) {
  let parsed;
  try { parsed = typeof payload === 'string' ? JSON.parse(payload) : payload; }
  catch { throw new Error('Invalid QR code payload.'); }
  if (parsed.e !== 'SAG' || !parsed.t || !parsed.s) throw new Error('Unrecognized QR code.');
  const hash = crypto.createHash('sha256').update(String(parsed.t)).digest('hex');
  const [tokens] = await query(
    `SELECT * FROM qr_attendance_tokens WHERE token_hash = ? AND is_used = 0 AND valid_until >= NOW() LIMIT 1`,
    [hash]
  );
  if (!tokens[0]) throw new Error('QR code expired or already used.');
  await query('UPDATE qr_attendance_tokens SET is_used = 1, used_at = NOW() WHERE id = ?', [tokens[0].id]);
  return recordGateEvent({
    studentNo: parsed.s,
    eventType,
    method: 'qr',
    qrToken: hash,
    recordedBy,
  });
}

async function generateQrSheet(classId, createdBy) {
  const where = classId ? 'AND current_class_id = ?' : '';
  const params = classId ? [classId] : [];
  const [students] = await query(
    `SELECT id, student_no, first_name, last_name FROM students WHERE status = 'Active' ${where} ORDER BY student_no`,
    params
  );
  const sheet = [];
  for (const s of students) {
    const qr = await createQrToken(s.id, createdBy, 24 * 60 * 60);
    sheet.push({ ...s, png: qr.png });
  }
  return sheet;
}

async function summary(date) {
  const [counts] = await query(
    `SELECT status, COUNT(*) AS total FROM attendance WHERE attendance_date = ? GROUP BY status`, [date]
  );
  const [gate] = await query(
    `SELECT
       SUM(event_type = 'arrival') AS arrivals,
       SUM(event_type = 'departure') AS departures
     FROM attendance_events WHERE event_date = ?`, [date]
  );
  const result = { Present: 0, Absent: 0, Late: 0, Excused: 0, Marked: 0, arrivals: 0, departures: 0 };
  counts.forEach((c) => { result[c.status] = Number(c.total); result.Marked += Number(c.total); });
  result.arrivals = Number(gate[0]?.arrivals || 0);
  result.departures = Number(gate[0]?.departures || 0);
  return result;
}

async function studentHistory(studentId, startDate = null, endDate = null) {
  const where = ['student_id = ?'], params = [studentId];
  if (startDate) { where.push('attendance_date >= ?'); params.push(startDate); }
  if (endDate) { where.push('attendance_date <= ?'); params.push(endDate); }
  const [rows] = await query(
    `SELECT a.*, c.name AS class_name, c.section FROM attendance a
     LEFT JOIN classes c ON c.id = a.class_id
     WHERE ${where.join(' AND ')} ORDER BY a.attendance_date DESC`, params
  );
  const [events] = await query(
    `SELECT * FROM attendance_events WHERE student_id = ? ORDER BY event_time DESC LIMIT 60`, [studentId]
  );
  return { attendance: rows, events };
}

module.exports = {
  getRegister, upsertAttendance, bulkUpsert, listEvents, recordGateEvent,
  createQrToken, verifyQrPayload, generateQrSheet, summary, studentHistory,
};
