/**
 * End-to-end HTTP smoke tests against a running server.
 * Run: DB_PORT=3307 PORT=3100 node server.js  (in another terminal)
 *      BASE=http://127.0.0.1:3100 node tests/smoke.js
 */
const BASE = process.env.BASE || 'http://127.0.0.1:3100';

let cookies = '';
let csrfToken = '';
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
    } else if (typeof body === 'object' && !(body instanceof URLSearchParams)) {
      body = { ...body, _csrf: csrfToken };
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
  if (cond) { passed++; console.log('  PASS  ' + label); }
  else { failed++; console.error('  FAIL  ' + label + (detail ? ' -> ' + detail : '')); }
}

async function login(username, password) {
  cookies = '';
  const r = await req('/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username, password }).toString(),
  });
  return r;
}

async function main() {
  console.log('Testing', BASE);

  // Unauthenticated
  let r = await req('/dashboard');
  assert(r.status === 302 && r.location === '/login', 'Unauthenticated redirect to /login');
  r = await req('/login');
  assert(r.status === 200 && r.body.includes('SAINT ANDRÉ'), 'Login page renders school brand');

  r = await login('admin', 'WrongPass');
  assert(r.status === 401 && r.body.includes('Invalid credentials'), 'Bad password rejected');

  r = await login('admin', 'Admin@123');
  assert(r.status === 302 && r.location === '/dashboard', 'Admin login succeeds');

  r = await req('/dashboard');
  assert(r.status === 200 && r.body.includes('School Overview'), 'Admin dashboard renders');
  assert(r.body.includes('SAG-2026-0001') || r.body.includes('Fees Collected'), 'Dashboard shows live stats');

  r = await req('/students');
  assert(r.status === 200 && r.body.includes('SAG-2026-0001'), 'Student list shows seeded students');
  r = await req('/students?search=Aline');
  assert(r.status === 200 && r.body.includes('Aline'), 'Student search works');
  r = await req('/students/1');
  assert(r.status === 200 && r.body.includes('Aline'), 'Student profile renders');

  // Create student
  r = await req('/students/new', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      first_name: 'Test', last_name: 'Student', gender: 'Male',
      guardian_name: 'Test Guardian', guardian_phone: '+250788111222',
      current_class_id: '1', admission_date: '2026-09-01',
    }).toString(),
  });
  assert(r.status === 302 && /^\/students\/\d+$/.test(r.location), 'Create student redirects to profile', r.location);
  const newId = r.location.split('/').pop();

  r = await req('/students/' + newId);
  assert(r.status === 200 && r.body.includes('Test Student') && r.body.includes('SAG-2026-'), 'New student profile shows generated ID');

  r = await req('/students/' + newId + '/edit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      first_name: 'Test', last_name: 'Updated', gender: 'Male',
      guardian_name: 'Updated Guardian', guardian_phone: '+250788111333',
      current_class_id: '2', status: 'Active', admission_date: '2026-09-01',
    }).toString(),
  });
  assert(r.status === 302 && r.location === '/students/' + newId, 'Update student succeeds');
  r = await req('/students/' + newId);
  assert(r.body.includes('Test Updated') && r.body.includes('Updated Guardian'), 'Updated fields persisted');

  r = await req('/api/students?search=Updated');
  assert(r.status === 200 && JSON.parse(r.body).data.some((s) => s.first_name === 'Test'), 'API student search works');

  r = await req('/students/' + newId + '/status', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ status: 'Inactive' }).toString(),
  });
  assert(r.status === 302, 'Status update succeeds');
  r = await req('/students/' + newId);
  assert(r.body.includes('badge-inactive'), 'Inactive status visible');

  r = await req('/students/' + newId + '/delete', { method: 'POST' });
  assert(r.status === 302 && r.location === '/students', 'Delete student succeeds');

  // RBAC checks
  r = await login('student1', 'Student@123');
  assert(r.status === 302, 'Student login succeeds');
  r = await req('/dashboard');
  assert(r.status === 200 && r.body.includes('Aline'), 'Student dashboard shows context');
  r = await req('/students');
  assert(r.status === 403, 'Student blocked from /students');

  r = await login('parent1', 'Parent@123');
  assert(r.status === 302, 'Parent login succeeds');
  r = await req('/dashboard');
  assert(r.status === 200 && r.body.includes('Linked children'), 'Parent dashboard shows children');
  r = await req('/students/new');
  assert(r.status === 403, 'Parent blocked from creating students');

  r = await login('accountant', 'Account@123');
  assert(r.status === 302, 'Accountant login succeeds');
  r = await req('/dashboard');
  assert(r.status === 200, 'Accountant dashboard renders');

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
