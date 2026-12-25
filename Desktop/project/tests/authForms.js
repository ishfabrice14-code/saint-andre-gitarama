/**
 * Open role-based registration, per-role login forms, dashboard map &
 * student registration request tests.
 * Run: PORT=3200 node server.js  (in another terminal)
 *      BASE=http://[::1]:3200 node tests/authForms.js
 */
require('dotenv').config();
const mysql = require('mysql2/promise');

const BASE = process.env.BASE || 'http://127.0.0.1:3200';
let passed = 0, failed = 0;

function assert(cond, label, detail = '') {
  if (cond) { passed++; console.log('  PASS  ' + label); }
  else { failed++; console.error('  FAIL  ' + label + (detail ? ' -> ' + detail : '')); }
}

class Session {
  constructor() { this.cookies = ''; this.csrfToken = ''; }

  async req(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (this.cookies) headers.Cookie = this.cookies;
    let body = options.body;
    const isWrite = options.method && !['GET', 'HEAD'].includes(options.method.toUpperCase());
    if (isWrite && this.csrfToken) {
      if (!body) {
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
        body = new URLSearchParams({ _csrf: this.csrfToken }).toString();
      } else if (typeof body === 'string') {
        const params = new URLSearchParams(body);
        if (!params.has('_csrf')) params.set('_csrf', this.csrfToken);
        body = params.toString();
      }
    }
    const res = await fetch(BASE + path, { ...options, headers, body, redirect: 'manual' });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookies = setCookie.split(';')[0];
    const text = await res.text();
    const match = text.match(/name="_csrf" value="([a-f0-9]{64})"/);
    if (match) this.csrfToken = match[1];
    return { status: res.status, location: res.headers.get('location'), body: text };
  }

  get(path) { return this.req(path); }

  post(path, data) {
    return this.req(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(data).toString(),
    });
  }
}

const SUFFIX = Date.now().toString().slice(-7);
const USERS = {
  student: `reg_student_${SUFFIX}`,
  parent: `reg_parent_${SUFFIX}`,
  teacher: `reg_teacher_${SUFFIX}`,
  extraStudent: `reg_newstudent_${SUFFIX}`,
};
const EMAILS = Object.fromEntries(
  Object.entries(USERS).map(([k, u]) => [k, `${u}@example.com`])
);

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
    console.log('Testing open registration, role logins, map & requests at', BASE);
    const guest = new Session();

    // ---- Public registration forms ----
    let r = await guest.get('/register');
    assert(r.status === 200 && r.body.includes('Student Registration'), 'GET /register shows student form');
    for (const role of ['student', 'parent', 'teacher']) {
      const label = role[0].toUpperCase() + role.slice(1);
      r = await guest.get(`/register/${role}`);
      assert(r.status === 200 && r.body.includes(`${label} Registration`) && r.body.includes(`action="/register/${role}"`),
        `GET /register/${role} shows ${label} form`);
      r = await guest.get(`/${role}/login`);
      assert(r.status === 200 && r.body.includes(`${label} Sign In`) && r.body.includes(`action="/${role}/login"`),
        `GET /${role}/login shows dedicated ${label} login form`);
    }
    r = await guest.get('/login');
    assert(r.status === 200 && r.body.includes('href="/register"')
      && r.body.includes('href="/student/login"') && r.body.includes('href="/parent/login"')
      && r.body.includes('href="/teacher/login"'), 'Main login links to all role portals & registration');

    // ---- Role-login enforcement ----
    r = await guest.post('/student/login', { username: 'admin', password: 'Admin@123' });
    assert(r.status === 401 && r.body.includes('insufficient privileges'), 'Student login rejects admin');
    r = await guest.post('/parent/login', { username: 'teacher1', password: 'Teacher@123' });
    assert(r.status === 401, 'Parent login rejects teacher');
    r = await guest.post('/teacher/login', { username: 'student1', password: 'Student@123' });
    assert(r.status === 401, 'Teacher login rejects student');

    // ---- Admin login still restricted ----
    r = await guest.post('/admin/login', { username: 'student1', password: 'Student@123' });
    assert(r.status === 401, 'Admin login rejects student account');
    r = await guest.post('/admin/login', { username: 'admin', password: 'WrongPass' });
    assert(r.status === 401, 'Admin login rejects wrong password');
    const admin = new Session();
    r = await admin.post('/admin/login', { username: 'admin', password: 'Admin@123' });
    assert(r.status === 302 && r.location === '/dashboard', 'Admin login succeeds');
    r = await admin.get('/users');
    assert(r.status === 200, 'Admin login grants /users');
    r = await admin.post('/users', {
      full_name: 'Admin Created User', username: 'admin_created_tmp',
      email: 'admin_created_tmp@example.com', role: 'accountant', password: 'AdminMade@123',
    });
    assert(r.status === 302 && r.location === '/users', 'Admin can still create users via /users');
    r = await admin.get('/users');
    assert(r.body.includes('admin_created_tmp'), 'Admin-created user visible in Users & Roles');

    // ---- Open registration for Student, Parent and Teacher ----
    const student = new Session();
    r = await student.post('/register/student', {
      role: 'student', full_name: 'Reg Student Test', gender: 'Female',
      date_of_birth: '2012-05-10', guardian_name: 'Test Guardian',
      guardian_phone: '+250788000111', username: USERS.student,
      email: EMAILS.student, password: 'Student@123',
    });
    assert(r.status === 302 && r.location === '/dashboard', 'POST /register/student creates account & logs in', `${r.status} ${r.location}`);
    r = await student.get('/dashboard');
    assert(r.status === 200 && r.body.includes('Reg Student Test'), 'New student dashboard renders');
    assert(r.body.includes('maps.google.com') || r.body.includes('dashGoogleMap'), 'Student dashboard has Google Map visual');
    assert(r.body.includes('/notifications') && r.body.includes('Send'), 'Student dashboard has notification page link & composer');

    const parent = new Session();
    r = await parent.post('/register/parent', {
      role: 'parent', full_name: 'Reg Parent Test', relationship: 'Mother',
      preferred_language: 'English', phone: '+250788000222',
      username: USERS.parent, email: EMAILS.parent, password: 'Parent@123',
    });
    assert(r.status === 302 && r.location === '/dashboard', 'POST /register/parent creates account & logs in', `${r.status} ${r.location}`);
    r = await parent.get('/dashboard');
    assert(r.status === 200 && r.body.includes('Reg Parent Test'), 'New parent dashboard renders');
    assert(r.body.includes('maps.google.com') || r.body.includes('dashGoogleMap'), 'Parent dashboard has Google Map visual');
    assert(r.body.includes('/notifications'), 'Parent dashboard has notification page link');

    const teacher = new Session();
    r = await teacher.post('/register/teacher', {
      role: 'teacher', full_name: 'Reg Teacher Test', gender: 'Male',
      qualification: 'B.Ed.', specialization: 'Mathematics', phone: '+250788000333',
      username: USERS.teacher, email: EMAILS.teacher, password: 'Teacher@123',
    });
    assert(r.status === 302 && r.location === '/dashboard', 'POST /register/teacher creates account & logs in', `${r.status} ${r.location}`);
    r = await teacher.get('/dashboard');
    assert(r.status === 200 && r.body.includes('Reg Teacher Test'), 'New teacher dashboard renders');
    assert(r.body.includes('maps.google.com') || r.body.includes('dashGoogleMap'), 'Teacher dashboard has Google Map visual');
    assert(r.body.includes('/notifications'), 'Teacher dashboard has notification page link');

    // ---- Dedicated role login forms with newly registered accounts ----
    for (const [role, session, pass] of [
      ['student', student, 'Student@123'],
      ['parent', parent, 'Parent@123'],
      ['teacher', teacher, 'Teacher@123'],
    ]) {
      const s = new Session();
      r = await s.post(`/${role}/login`, { username: USERS[role], password: pass });
      assert(r.status === 302 && r.location === '/dashboard', `POST /${role}/login authenticates ${role}`);
      r = await s.get('/dashboard');
      assert(r.status === 200, `Dedicated ${role} login grants dashboard`);
    }

    // ---- Notifications between users ----
    r = await student.get('/notifications');
    assert(r.status === 200 && r.body.includes('Send Notice') && r.body.includes('recipient_ids'),
      'Student can open notification page with compose form');
    const [parentUser] = await db.query('SELECT id FROM users WHERE username = ?', [USERS.parent]);
    r = await student.post('/notifications/compose', {
      recipient_ids: String(parentUser[0].id),
      title: 'Hello from student', body: 'Testing peer notification delivery',
    });
    assert(r.status === 302 && r.location === '/notifications', 'Student sends notification to parent');
    r = await parent.get('/notifications');
    assert(r.body.includes('Hello from student') && r.body.includes('Reg Student Test'),
      'Parent receives notification with sender attribution');
    const [studentUser] = await db.query('SELECT id FROM users WHERE username = ?', [USERS.student]);
    r = await teacher.post('/notifications/compose', {
      recipient_ids: String(studentUser[0].id),
      title: 'Teacher notice', body: 'Please check your assignment',
    });
    assert(r.status === 302 && r.location === '/notifications', 'Teacher sends notification to student');
    r = await student.get('/notifications');
    assert(r.body.includes('Teacher notice') && r.body.includes('Reg Teacher Test'),
      'Student receives notification from teacher with sender attribution');

    // ---- Student registration request -> admin approval ----
    r = await student.get('/registrations/new');
    assert(r.status === 200 && r.body.includes('Register New Student'), 'Student can open registration request form');
    r = await student.post('/registrations/new', {
      first_name: 'Future', last_name: 'Scholar', gender: 'Female',
      date_of_birth: '2014-03-15', guardian_name: 'Test Guardian',
      guardian_phone: '+250788000111', notes: 'Sibling of current student',
    });
    assert(r.status === 302 && r.location === '/registrations', 'Student submits registration request');
    r = await student.get('/registrations');
    assert(r.body.includes('Future Scholar') && r.body.includes('Pending'), 'Student sees submitted request');

    r = await admin.get('/registrations');
    assert(r.status === 200 && r.body.includes('Future Scholar'), 'Admin sees registration requests');
    const [reqRows] = await db.query(
      "SELECT id FROM registration_requests WHERE first_name = 'Future' AND last_name = 'Scholar' ORDER BY id DESC LIMIT 1"
    );
    assert(reqRows.length === 1, 'Registration request saved in DB');
    r = await admin.post(`/registrations/${reqRows[0].id}/review`, { decision: 'Approved' });
    assert(r.status === 302 && r.location === '/registrations', 'Admin approves registration request');
    const [admitted] = await db.query("SELECT id, student_no FROM students WHERE first_name = 'Future' AND last_name = 'Scholar'");
    assert(admitted.length === 1 && /^SAG-\d{4}-\d{4}$/.test(admitted[0].student_no),
      'Approved request creates student with generated student number');
    r = await student.get('/notifications');
    assert(r.body.includes('Student Registration Approved'), 'Submitter receives approval notification');

    // ---- Rejection path ----
    r = await student.post('/registrations/new', {
      first_name: 'Rejected', last_name: 'Applicant', gender: 'Male',
      guardian_name: 'Test Guardian', guardian_phone: '+250788000111',
    });
    assert(r.status === 302, 'Student submits second request');
    const [rejRows] = await db.query(
      "SELECT id FROM registration_requests WHERE first_name = 'Rejected' AND last_name = 'Applicant' ORDER BY id DESC LIMIT 1"
    );
    r = await admin.post(`/registrations/${rejRows[0].id}/review`, { decision: 'Rejected', review_note: 'Incomplete documents' });
    assert(r.status === 302, 'Admin rejects registration request');
    const [rejCheck] = await db.query('SELECT status, review_note FROM registration_requests WHERE id = ?', [rejRows[0].id]);
    assert(rejCheck[0].status === 'Rejected' && rejCheck[0].review_note === 'Incomplete documents',
      'Rejection status & note stored');

    // ---- Admin dashboard map & notifications ----
    r = await admin.get('/dashboard');
    assert(r.status === 200 && (r.body.includes('maps.google.com') || r.body.includes('dashGoogleMap')),
      'Admin dashboard has Google Map visual');
    assert(r.body.includes('/notifications') && r.body.includes('notificationRecipients') === false
      || r.body.includes('Send to someone...'), 'Admin dashboard has notification composer');

    console.log(`\nResults: ${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
  } finally {
    const [rows] = await db.query('SELECT id FROM users WHERE username IN (?)',
      [Object.values(USERS).concat('admin_created_tmp')]);
    if (rows.length) {
      const ids = rows.map((x) => x.id);
      await db.query('DELETE FROM notifications WHERE user_id IN (?) OR metadata LIKE ?',
        [ids, `%Reg Student Test%`]);
      await db.query('DELETE FROM audit_logs WHERE user_id IN (?)', [ids]);
      await db.query('DELETE FROM registration_requests WHERE submitted_by IN (?) OR reviewed_by IN (?)',
        [ids, ids]);
      await db.query('DELETE FROM enrollments WHERE student_id IN (SELECT id FROM students WHERE user_id IN (?))', [ids]);
      await db.query('DELETE FROM students WHERE user_id IN (?) OR first_name IN (?, ?)',
        [ids, 'Future', 'Rejected']);
      await db.query('DELETE FROM parent_students WHERE parent_id IN (SELECT id FROM parents WHERE user_id IN (?))', [ids]);
      await db.query('DELETE FROM parents WHERE user_id IN (?)', [ids]);
      await db.query('DELETE FROM teachers WHERE user_id IN (?)', [ids]);
      await db.query('DELETE FROM users WHERE id IN (?)', [ids]);
    }
    await db.end();
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
