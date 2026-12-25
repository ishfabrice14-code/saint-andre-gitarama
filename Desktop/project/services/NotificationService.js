const { query } = require('../config/database');
const { emitToUser, emitToRole } = require('../config/socket');

let firebaseApp = null;

function getFirebaseMessaging() {
  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;
  if (!serviceAccountJson && !(projectId && clientEmail && privateKey)) return null;
  try {
    if (!firebaseApp) {
      const admin = require('firebase-admin');
      const credential = serviceAccountJson
        ? admin.credential.cert(JSON.parse(serviceAccountJson))
        : admin.credential.cert({
            projectId,
            clientEmail,
            privateKey: privateKey.replace(/\\n/g, '\n'),
          });
      firebaseApp = admin.apps.length ? admin.app() : admin.initializeApp({ credential });
    }
    return firebaseApp.messaging();
  } catch (err) {
    console.error('[FCM] Initialization failed:', err.message);
    return null;
  }
}

async function sendFcm(userId, title, body, metadata) {
  const messaging = getFirebaseMessaging();
  if (!messaging) return 0;
  const [tokens] = await query(
    'SELECT token FROM fcm_tokens WHERE user_id = ? AND is_active = 1',
    [userId]
  );
  if (!tokens.length) return 0;
  let sent = 0;
  for (const { token } of tokens) {
    try {
      await messaging.send({
        token,
        notification: { title, body },
        data: Object.fromEntries(
          Object.entries(metadata || {}).map(([k, v]) => [k, String(v)])
        ),
        webpush: { fcmOptions: { link: process.env.APP_URL || '/' } },
      });
      sent++;
    } catch (err) {
      console.error('[FCM] Send failed:', err.message);
      if (err.code === 'messaging/registration-token-not-registered') {
        await query('UPDATE fcm_tokens SET is_active = 0 WHERE token = ?', [token]);
      }
    }
  }
  return sent;
}

async function sendSms(userId, title, body) {
  if (!process.env.SMS_API_URL) return;
  try {
    const [users] = await query('SELECT phone FROM users WHERE id = ? LIMIT 1', [userId]);
    if (!users[0]?.phone) return;
    await fetch(process.env.SMS_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.SMS_API_KEY ? { Authorization: `Bearer ${process.env.SMS_API_KEY}` } : {}),
      },
      body: JSON.stringify({ to: users[0].phone, message: `${title}: ${body}` }),
    });
  } catch (err) {
    console.error('[SMS] Send failed:', err.message);
  }
}

/**
 * Persist a notification with deduplication and dispatch via in-app Socket.IO, FCM and optional SMS.
 */
async function notify({ userId, studentId = null, eventType, title, body, dedupeKey = null, channel = 'in_app', metadata = {} }) {
  if (!userId) return null;
  try {
    const [res] = await query(
      `INSERT INTO notifications (user_id, student_id, event_type, title, body, channel, status, dedupe_key, metadata)
       VALUES (?, ?, ?, ?, ?, ?, 'sent', ?, ?)`,
      [userId, studentId, eventType, title, body, channel, dedupeKey, JSON.stringify(metadata)]
    );
    const notificationId = res.insertId;
    const payload = {
      id: notificationId,
      eventType, title, body, studentId,
      createdAt: new Date().toISOString(),
    };
    emitToUser(userId, 'notification:new', payload);
    // Fire-and-forget external channels
    sendFcm(userId, title, body, metadata).catch((e) => console.error('[FCM]', e.message));
    sendSms(userId, title, body).catch((e) => console.error('[SMS]', e.message));
    return payload;
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return null; // duplicate suppressed
    throw err;
  }
}

async function getParentsOfStudent(studentId) {
  const [rows] = await query(
    `SELECT DISTINCT u.id FROM parent_students ps
     JOIN parents p ON p.id = ps.parent_id
     JOIN users u ON u.id = p.user_id AND u.is_active = 1
     WHERE ps.student_id = ?
     UNION
     SELECT DISTINCT u.id FROM students s
     JOIN users u ON u.id = s.parent_user_id AND u.is_active = 1
     WHERE s.id = ?`,
    [studentId, studentId]
  );
  return rows.map((r) => r.id);
}

async function notifyParentsOfStudent(studentId, { eventType, title, body, dedupeKeyPrefix, metadata = {} }) {
  const parentIds = await getParentsOfStudent(studentId);
  const results = [];
  for (const userId of parentIds) {
    const dedupeKey = dedupeKeyPrefix ? `${dedupeKeyPrefix}:${studentId}:${userId}` : null;
    const n = await notify({ userId, studentId, eventType, title, body, dedupeKey, metadata });
    if (n) results.push(n);
  }
  return results;
}

async function notifyRole(role, { eventType, title, body, metadata = {} }) {
  const [users] = await query('SELECT id FROM users WHERE role = ? AND is_active = 1', [role]);
  for (const u of users) {
    await notify({ userId: u.id, eventType, title, body, metadata });
  }
  emitToRole(role, 'announcement:new', { title, body });
}

// ----- Domain event helpers -----
async function notifyArrival(student, time, method) {
  const formatted = new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return notifyParentsOfStudent(student.id, {
    eventType: 'student_arrival',
    title: 'Student Arrival',
    body: `SAINT ANDRÉ GITARAMA: Your child ${student.first_name} ${student.last_name} has arrived at school successfully at ${formatted}.`,
    dedupeKeyPrefix: `arrival:${new Date(time).toISOString().slice(0, 10)}`,
    metadata: { student_id: student.id, arrival_time: time, method },
  });
}

async function notifyDeparture(student, time, method) {
  const formatted = new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return notifyParentsOfStudent(student.id, {
    eventType: 'student_departure',
    title: 'Student Departure',
    body: `Your child ${student.first_name} ${student.last_name} has left SAINT ANDRÉ GITARAMA at ${formatted}.`,
    dedupeKeyPrefix: `departure:${new Date(time).toISOString().slice(0, 10)}`,
    metadata: { student_id: student.id, departure_time: time, method },
  });
}

async function notifyMarksPublished(student, examName, subjectName, score, maxScore) {
  return notifyParentsOfStudent(student.id, {
    eventType: 'marks_published',
    title: 'New Examination Result',
    body: `New examination result available for your child (${student.first_name} ${student.last_name}) — ${examName}, ${subjectName}: ${score}/${maxScore}.`,
    dedupeKeyPrefix: `marks:${examName}:${subjectName}`,
    metadata: { student_id: student.id, exam_name: examName, subject_name: subjectName, score, max_score: maxScore },
  });
}

/**
 * Notify the parents of a student as soon as a teacher/admin uploads marks for
 * an Examination, Assessment or Exercise, with the sender's name and role.
 */
async function notifyMarksEntered({ student, exam, subject, score, maxScore, grade, teacher }) {
  const typeLabel = exam.exam_type || 'Examination';
  const senderName = teacher?.full_name || 'School Administration';
  const senderRole = teacher?.role || 'admin';
  const studentName = `${student.first_name} ${student.last_name}`;
  const uploadId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return notifyParentsOfStudent(student.id, {
    eventType: 'marks_uploaded',
    title: `New ${typeLabel} Marks Uploaded`,
    body: `${senderName} uploaded ${typeLabel.toLowerCase()} marks for ${studentName} — ${exam.name}, ${subject.name}: ${score}/${maxScore} (Grade ${grade}).`,
    dedupeKeyPrefix: `marks_upload:${exam.id}:${subject.id}:${uploadId}`,
    metadata: {
      student_id: student.id,
      student_name: studentName,
      exam_id: exam.id,
      exam_name: exam.name,
      assessment_type: typeLabel,
      subject_id: subject.id,
      subject_name: subject.name,
      score,
      max_score: maxScore,
      grade,
      sender_id: teacher?.id || null,
      sender_name: senderName,
      sender_role: senderRole,
      entered_by: teacher?.id || null,
    },
  });
}

async function notifyReportPublished(student, yearName, termName) {
  return notifyParentsOfStudent(student.id, {
    eventType: 'report_published',
    title: 'Term Report Card Published',
    body: `${yearName} ${termName} report card for ${student.first_name} ${student.last_name} is now available to download from SAINT ANDRÉ GITARAMA.`,
    dedupeKeyPrefix: `report:${yearName}:${termName}`,
    metadata: { student_id: student.id, year: yearName, term: termName },
  });
}

async function notifyFeePayment(student, amount, receiptNo) {
  return notifyParentsOfStudent(student.id, {
    eventType: 'fee_payment',
    title: 'Fee Payment Confirmation',
    body: `Payment of ${Number(amount).toLocaleString('en-RW')} RWF received for ${student.first_name} ${student.last_name}. Receipt: ${receiptNo}.`,
    dedupeKeyPrefix: `payment:${receiptNo}`,
    metadata: { student_id: student.id, amount, receipt_no: receiptNo },
  });
}

module.exports = {
  notify, notifyParentsOfStudent, notifyRole, getParentsOfStudent,
  notifyArrival, notifyDeparture, notifyMarksPublished, notifyMarksEntered,
  notifyReportPublished, notifyFeePayment,
  getFirebaseMessaging,
};
