/**
 * Verifies teacher/admin marks entry for every student across Examination,
 * Assessment and Exercise types, CSV bulk upload and parent notifications.
 * Run: PORT=3200 node server.js  (in another terminal)
 *      BASE=http://[::1]:3200 node tests/marks.js
 */
require('dotenv').config();
const mysql = require('mysql2/promise');

const BASE = process.env.BASE || 'http://127.0.0.1:3200';
let passed = 0, failed = 0;
const createdExamIds = [];
let maxNotifId = 0;

function assert(cond, label, detail = '') {
  if (cond) { passed++; console.log('  PASS  ' + label); }
  else { failed++; console.error('  FAIL  ' + label + (detail ? ' -> ' + detail : '')); }
}

async function login(username, password) {
  const page = await fetch(BASE + '/login');
  let cookies = page.headers.get('set-cookie').split(';')[0];
  const csrf = (await page.text()).match(/name="_csrf" value="([a-f0-9]{64})\"/)[1];
  const res = await fetch(BASE + '/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookies },
    body: new URLSearchParams({ username, password, _csrf: csrf }).toString(),
    redirect: 'manual',
  });
  if (res.headers.get('set-cookie')) cookies = res.headers.get('set-cookie').split(';')[0];
  return cookies;
}

function csrfOf(html) {
  return html.match(/name="_csrf" value="([a-f0-9]{64})"/)[1];
}

async function postForm(url, cookie, csrf, fields) {
  const params = new URLSearchParams({ _csrf: csrf, ...fields });
  return fetch(BASE + url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
    body: params.toString(),
    redirect: 'manual',
  });
}

async function main() {
  const db = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'saint_andre_school',
    allowPublicKeyRetrieval: process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true',
  });
  try {
    console.log('Testing teacher/admin marks & parent notifications at', BASE);
    const [[maxNotif]] = await db.query('SELECT COALESCE(MAX(id),0) AS max_id FROM notifications');
    const startNotifId = maxNotif.max_id;
    maxNotifId = startNotifId;
    const suffix = Date.now().toString().slice(-8);

    const [[year]] = await db.query('SELECT id FROM academic_years WHERE is_current = 1 LIMIT 1');
    const [[term]] = await db.query('SELECT id FROM terms WHERE is_current = 1 LIMIT 1');
    const [[subject]] = await db.query('SELECT id FROM subjects ORDER BY id LIMIT 1');
    const [[teacher]] = await db.query("SELECT id, full_name FROM users WHERE username = 'teacher1'");
    const [[parent]] = await db.query("SELECT id, full_name FROM users WHERE username = 'parent1'");
    const [classes] = await db.query(
      `SELECT s.current_class_id AS class_id, COUNT(*) AS n
       FROM students s WHERE s.status = 'Active' AND s.parent_user_id = ?
       GROUP BY s.current_class_id ORDER BY n DESC LIMIT 1`, [parent.id]
    );
    const classId = classes[0].class_id;
    const [students] = await db.query(
      "SELECT id, student_no, first_name, last_name, parent_user_id FROM students WHERE current_class_id = ? AND status = 'Active' ORDER BY id",
      [classId]
    );
    assert(students.length >= 2 && students.some((s) => Number(s.parent_user_id) === parent.id),
      `Selected class ${classId} has ${students.length} active students including parent1's child`);

    const teacherCookie = await login('teacher1', 'Teacher@123');
    const adminCookie = await login('admin', 'Admin@123');
    const parentCookie = await login('parent1', 'Parent@123');
    const studentCookie = await login('student1', 'Student@123');

    const page = await fetch(BASE + '/marks', { headers: { Cookie: teacherCookie } });
    const html = await page.text();
    const csrf = csrfOf(html);
    assert(page.status === 200
      && html.includes('Marks &amp; Assessments')
      && html.includes('<option>Examination</option>')
      && html.includes('<option>Assessment</option>')
      && html.includes('<option>Exercise</option>')
      && html.includes('action="/marks/upload"')
      && html.includes('topbar-profile-img'),
      'Teacher /marks page offers Examination, Assessment, Exercise, CSV upload and topbar profile', `${page.status}`);

    assert((await fetch(BASE + '/marks', { headers: { Cookie: adminCookie } })).status === 200,
      'Admin can open /marks');
    assert((await fetch(BASE + '/marks', { headers: { Cookie: parentCookie } })).status === 403,
      'Parent cannot open /marks');
    assert((await fetch(BASE + '/marks', { headers: { Cookie: studentCookie } })).status === 403,
      'Student cannot open /marks');

    // Create an Exercise, an Assessment and an Examination as teacher
    for (const [type, name, max] of [
      ['Exercise', `Exercise 1 ${suffix}`, 20],
      ['Assessment', `Continuous Assessment ${suffix}`, 50],
      ['Examination', `Unit Examination ${suffix}`, 100],
    ]) {
      const r = await postForm('/marks/create', teacherCookie, csrf, {
        name, exam_type: type, max_marks: max,
        academic_year_id: year.id, term_id: term.id,
        class_id: classId, subject_id: subject.id,
      });
      assert(r.status === 302, `Teacher creates ${type}`, `${r.status}`);
      const [found] = await db.query('SELECT id, exam_type, max_marks FROM exams WHERE name = ?', [name]);
      if (found[0]) createdExamIds.push(found[0].id);
      assert(found.length === 1 && found[0].exam_type === type && Number(found[0].max_marks) === max,
        `${type} persisted in exams table with max ${max}`);
    }

    const [exercise] = await db.query("SELECT id FROM exams WHERE name = ?", [`Exercise 1 ${suffix}`]);
    const examId = exercise[0].id;
    const entryUrl = `/marks?exam_id=${examId}&class_id=${classId}&subject_id=${subject.id}`;
    const entryPage = await (await fetch(BASE + entryUrl, { headers: { Cookie: teacherCookie } })).text();
    assert(students.every((s) => entryPage.includes(`${s.first_name} ${s.last_name}`) && entryPage.includes(`name="scores[${s.id}]"`)),
      'Mark sheet lists every student in the class with a score field');

    // Save marks for every student via the grid
    const scoreFields = {};
    const remarkFields = {};
    const scores = {};
    students.forEach((s, i) => {
      const v = 10 + i;
      scores[s.id] = v;
      scoreFields[`scores[${s.id}]`] = v;
      remarkFields[`remarks[${s.id}]`] = 'Well done';
    });
    const save = await postForm('/marks/save', teacherCookie, csrf, {
      exam_id: examId, class_id: classId, subject_id: subject.id,
      notify_parents: '1', ...scoreFields, ...remarkFields,
    });
    assert(save.status === 302, 'Teacher saves marks for all students', `${save.status}`);

    const [marks] = await db.query('SELECT student_id, score, grade, entered_by FROM marks WHERE exam_id = ?', [examId]);
    assert(marks.length === students.length
      && students.every((s) => marks.some((m) => Number(m.student_id) === s.id && Number(m.score) === scores[s.id] && m.entered_by === teacher.id)),
      `All ${students.length} student marks saved with teacher attribution & automatic grade`);
    assert(marks.every((m) => ['A','B','C','D','E','F'].includes(m.grade)), 'Grades calculated for every mark');

    const [notifs] = await db.query(
      `SELECT id, user_id, student_id, event_type, title, body, metadata
       FROM notifications WHERE id > ? AND event_type = 'marks_uploaded' ORDER BY id`, [maxNotifId]
    );
    const parentNotifs = notifs.filter((n) => n.user_id === parent.id);
    assert(parentNotifs.length === students.filter((s) => s.parent_user_id === parent.id).length,
      `Parent received ${parentNotifs.length} mark notification(s)`, `total=${notifs.length}`);
    assert(parentNotifs.every((n) => {
      const meta = JSON.parse(n.metadata || '{}');
      return meta.sender_name === teacher.full_name
        && meta.sender_role === 'teacher'
        && meta.assessment_type === 'Exercise'
        && meta.exam_name === `Exercise 1 ${suffix}`
        && meta.subject_name
        && Number(meta.score) === scores[n.student_id];
    }), 'Notifications carry teacher name/role, assessment type, subject and score');

    const parentNotificationsPage = await (await fetch(BASE + '/notifications', { headers: { Cookie: parentCookie } })).text();
    assert(parentNotificationsPage.includes('Exercise Marks Uploaded')
      && parentNotificationsPage.includes(`From ${teacher.full_name} (Teacher)`),
      'Parent notification page shows Exercise marks from the teacher');
    const parentDash = await (await fetch(BASE + '/dashboard', { headers: { Cookie: parentCookie } })).text();
    assert(parentDash.includes('Exercise Marks Uploaded') && parentDash.includes(teacher.full_name),
      'Parent dashboard shows the teacher mark notification');

    // CSV bulk upload updates marks & sends fresh parent notifications
    maxNotifId = (await db.query('SELECT COALESCE(MAX(id),0) AS max_id FROM notifications'))[0][0].max_id;
    const csvLines = ['student_no,score,remark'];
    students.forEach((s, i) => csvLines.push(`${s.student_no},${15 + i},CSV upload`));
    const form = new FormData();
    form.append('_csrf', csrf);
    form.append('exam_id', examId);
    form.append('class_id', classId);
    form.append('subject_id', subject.id);
    form.append('notify_parents', '1');
    form.append('csv', new Blob([csvLines.join('\r\n')], { type: 'text/csv' }), 'marks.csv');
    const up = await fetch(BASE + '/marks/upload', {
      method: 'POST', headers: { Cookie: teacherCookie }, body: form, redirect: 'manual',
    });
    assert(up.status === 302, 'Teacher uploads marks CSV', `${up.status}`);
    const [afterCsv] = await db.query('SELECT student_id, score, remark FROM marks WHERE exam_id = ?', [examId]);
    assert(afterCsv.length === students.length
      && students.every((s, i) => Number(afterCsv.find((m) => Number(m.student_id) === s.id)?.score) === 15 + i),
      'CSV upload updated every student mark');
    const [csvNotifs] = await db.query(
      "SELECT id, user_id, metadata FROM notifications WHERE id > ? AND event_type = 'marks_uploaded'", [maxNotifId]
    );
    assert(csvNotifs.some((n) => n.user_id === parent.id
      && JSON.parse(n.metadata || '{}').sender_name === teacher.full_name),
      'CSV upload sent new parent notification from the teacher');

    // Admin can also save marks on the /exams page and notify parents
    const examPage = await (await fetch(BASE + `/exams/${examId}?class_id=${classId}`, { headers: { Cookie: adminCookie } })).text();
    const examCsrf = csrfOf(examPage);
    maxNotifId = (await db.query('SELECT COALESCE(MAX(id),0) AS max_id FROM notifications'))[0][0].max_id;
    const entries = students.map((s) => ({ student_id: s.id, subject_id: subject.id, score: 12 }));
    const examSave = await postForm(`/exams/${examId}/marks`, adminCookie, examCsrf, {
      class_id: classId, notify_parents: '1', entries: JSON.stringify(entries),
    });
    assert(examSave.status === 302, 'Admin saves marks via /exams/:id/marks', `${examSave.status}`);
    const [examNotifs] = await db.query(
      "SELECT id, metadata FROM notifications WHERE id > ? AND event_type = 'marks_uploaded'", [maxNotifId]
    );
    assert(examNotifs.some((n) => JSON.parse(n.metadata || '{}').sender_role === 'admin'),
      'Exam mark save also notifies parents with admin attribution');

    console.log(`\nResults: ${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
  } finally {
    if (createdExamIds.length) {
      await db.query(`DELETE FROM notifications WHERE event_type = 'marks_uploaded' AND id > ?`, [startNotifId]);
      await db.query(`DELETE FROM exams WHERE id IN (${createdExamIds.map(() => '?').join(',')})`, createdExamIds);
    }
    await db.end();
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
