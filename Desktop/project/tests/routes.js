/**
 * Route, role and API coverage tests against a running server.
 * Run: PORT=3200 node server.js  (in another terminal)
 *      BASE=http://[::1]:3200 node tests/routes.js
 */
const BASE = process.env.BASE || 'http://127.0.0.1:3200';

let cookies = '', csrfToken = '';
let passed = 0, failed = 0;

async function req(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (cookies) headers.Cookie = cookies;
  let body = options.body;
  const isWrite = options.method && !['GET', 'HEAD'].includes(options.method.toUpperCase());
  if (isWrite && csrfToken) {
    if (!body) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams({ _csrf: csrfToken }).toString();
    } else if (typeof body === 'string' && headers['Content-Type'] === 'application/x-www-form-urlencoded') {
      const params = new URLSearchParams(body);
      if (!params.has('_csrf')) params.set('_csrf', csrfToken);
      body = params.toString();
    }
  }
  const res = await fetch(BASE + path, { ...options, headers, body, redirect: 'manual' });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookies = setCookie.split(';')[0];
  const text = await res.text();
  const match = text.match(/name="_csrf" value="([a-f0-9]{64})"/);
  if (match) csrfToken = match[1];
  return { status: res.status, location: res.headers.get('location'), body: text };
}

function assert(cond, label, detail = '') {
  if (cond) { passed++; }
  else { failed++; console.error('  FAIL  ' + label + (detail ? ' -> ' + detail : '')); }
}

async function login(username, password) {
  cookies = ''; csrfToken = '';
  await req('/login');
  return req('/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username, password }).toString(),
  });
}

const ADMIN_PAGES = [
  '/dashboard', '/students', '/students/new', '/students/1', '/teachers', '/teachers/new',
  '/teachers/1', '/classes', '/classes/1', '/parents', '/attendance', '/attendance/history',
  '/attendance/qr-sheet', '/exams', '/exams/1', '/reports', '/fees', '/notifications',
  '/messages', '/announcements', '/transport', '/users', '/audit', '/exports',
];
const ADMIN_APIS = [
  '/api/students', '/api/teachers', '/api/notifications/unread',
  '/exports/students.xlsx', '/exports/students.pdf', '/exports/attendance.xlsx', '/exports/results.xlsx',
];

async function main() {
  console.log('Testing routes and roles at', BASE);

  // Admin (school_admin)
  let r = await login('admin', 'Admin@123');
  assert(r.status === 302 && r.location === '/dashboard', 'admin login');
  for (const path of ADMIN_PAGES) {
    r = await req(path);
    assert(r.status === 200, `admin GET ${path}`, `${r.status} ${(r.body.match(/<h[12][^>]*>([^<]+)/) || ['', ''])[1]}`);
  }
  for (const path of ADMIN_APIS) {
    r = await req(path);
    assert(r.status === 200, `admin GET ${path}`, `${r.status} ${r.body.slice(0, 120)}`);
  }
  r = await req('/dashboard');
  assert(r.body.includes("Today's Pulse") && r.body.includes('Quick Actions'), 'admin dashboard shows executive widgets');

  // Notifications: mark all read & compose (no selected roles => all)
  r = await req('/notifications/compose', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ title: 'Route Test Notice', body: 'Automated connectivity check' }).toString(),
  });
  assert(r.status === 302 && r.location === '/notifications', 'compose notification without role selection');

  // Messages & announcements
  r = await req('/messages', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ recipient_id: '8', subject: 'Route Test', body: 'Hello from tests' }).toString() });
  assert(r.status === 302 && r.location === '/messages?box=sent', 'send message to parent');
  r = await req('/announcements', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ title: 'Route Test Announcement', body: 'Testing', audience: 'staff' }).toString() });
  assert(r.status === 302 && r.location === '/announcements', 'create announcement');

  // Parents directory: link & unlink
  r = await req('/parents/link', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ parent_user_id: '8', student_id: '4', relationship: 'Parent' }).toString() });
  assert(r.status === 302 && r.location === '/parents', 'link student to parent');
  r = await req('/parents');
  assert(r.body.includes('SAG-2026-0004'), 'linked student visible in parents directory');
  r = await req('/parents/8/unlink/4', { method: 'POST' });
  assert(r.status === 302 && r.location === '/parents', 'unlink student from parent');

  // Student role
  r = await login('student1', 'Student@123');
  assert(r.status === 302, 'student login');
  for (const path of ['/dashboard', '/results/my', '/notifications', '/messages', '/announcements', '/reports']) {
    r = await req(path);
    assert(r.status === 200, `student GET ${path}`, `${r.status}`);
  }
  r = await req('/users');
  assert(r.status === 403, 'student blocked from /users');
  r = await req('/api/results');
  assert(r.status === 200 && Array.isArray(JSON.parse(r.body).data), 'student results API');
  r = await req('/dashboard');
  assert(r.body.includes('My Learning Dashboard') && r.body.includes('Aline'), 'student dashboard shows personal workspace');

  // Parent role
  r = await login('parent1', 'Parent@123');
  assert(r.status === 302, 'parent login');
  for (const path of ['/dashboard', '/parent', '/parent/child/1', '/results/my', '/fees', '/notifications',
    '/messages', '/announcements', '/transport', '/reports']) {
    r = await req(path);
    assert(r.status === 200, `parent GET ${path}`, `${r.status} ${(r.body.match(/<h[12][^>]*>([^<]+)/) || ['', ''])[1]}`);
  }
  r = await req('/parent/child/9999');
  assert(r.status === 403, 'parent cannot view unrelated student');
  r = await req('/parents');
  assert(r.status === 403, 'parent blocked from /parents');
  r = await req('/api/fees');
  assert(r.status === 200 && Array.isArray(JSON.parse(r.body).data), 'parent fees API');
  r = await req('/dashboard');
  assert(r.body.includes('Linked children') && r.body.includes('Combined Fee Balance'), 'parent dashboard shows children overview');

  // Teacher role
  r = await login('teacher1', 'Teacher@123');
  assert(r.status === 302, 'teacher login');
  for (const path of ['/dashboard', '/students', '/teachers', '/classes', '/parents', '/attendance', '/exams',
    '/reports', '/notifications', '/messages', '/announcements']) {
    r = await req(path);
    assert(r.status === 200, `teacher GET ${path}`, `${r.status}`);
  }
  r = await req('/users');
  assert(r.status === 403, 'teacher blocked from /users');
  r = await req('/dashboard');
  assert(r.body.includes('Teacher Workspace') && r.body.includes('My Classes'), 'teacher dashboard shows assigned classes');

  // Accountant & transport manager
  r = await login('accountant', 'Account@123');
  assert(r.status === 302, 'accountant login');
  for (const path of ['/dashboard', '/fees', '/exports', '/notifications', '/messages', '/announcements']) {
    r = await req(path);
    assert(r.status === 200, `accountant GET ${path}`, `${r.status}`);
  }
  r = await req('/dashboard');
  assert(r.body.includes('Finance Overview') && r.body.includes('Collection Rate'), 'accountant dashboard shows finance widgets');
  r = await login('transport', 'Transport@123');
  assert(r.status === 302, 'transport manager login');
  for (const path of ['/dashboard', '/attendance', '/transport', '/notifications', '/messages', '/announcements']) {
    r = await req(path);
    assert(r.status === 200, `transport manager GET ${path}`, `${r.status}`);
  }
  r = await req('/dashboard');
  assert(r.body.includes('Transport Overview') && r.body.includes('Bus Fleet'), 'transport dashboard shows fleet widgets');

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
