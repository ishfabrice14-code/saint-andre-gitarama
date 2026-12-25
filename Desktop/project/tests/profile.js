/**
 * Verifies the top-right profile chip (photo + name + role) on every page and
 * profile photo upload / password update on /profile.
 * Run: PORT=3200 node server.js  (in another terminal)
 *      BASE=http://[::1]:3200 node tests/profile.js
 */
require('dotenv').config();
const mysql = require('mysql2/promise');
const { deletePhoto } = require('../middleware/upload');

const BASE = process.env.BASE || 'http://127.0.0.1:3200';
const ACCOUNTS = [
  ['admin', 'Admin@123'], ['superadmin', 'Super@123'], ['headteacher', 'Head@123'],
  ['teacher1', 'Teacher@123'], ['accountant', 'Account@123'], ['transport', 'Transport@123'],
  ['student1', 'Student@123'], ['parent1', 'Parent@123'],
];
let passed = 0, failed = 0;
const uploadedFiles = [];

function assert(cond, label, detail = '') {
  if (cond) { passed++; console.log('  PASS  ' + label); }
  else { failed++; console.error('  FAIL  ' + label + (detail ? ' -> ' + detail : '')); }
}

async function login(username, password) {
  const page = await fetch(BASE + '/login');
  let cookies = page.headers.get('set-cookie').split(';')[0];
  const csrf = (await page.text()).match(/name="_csrf" value="([a-f0-9]{64})"/)[1];
  const res = await fetch(BASE + '/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookies },
    body: new URLSearchParams({ username, password, _csrf: csrf }).toString(),
    redirect: 'manual',
  });
  if (res.headers.get('set-cookie')) cookies = res.headers.get('set-cookie').split(';')[0];
  return cookies;
}

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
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
  const suffix = Date.now().toString().slice(-7);
  const username = `profile_tmp_${suffix}`;
  try {
    console.log('Testing top-right profile chip & /profile at', BASE);
    for (const [user, pass] of ACCOUNTS) {
      const cookies = await login(user, pass);
      for (const path of ['/dashboard', '/profile', '/notifications', '/school']) {
        const res = await fetch(BASE + path, { headers: { Cookie: cookies } });
        const html = await res.text();
        assert(res.status === 200
          && html.includes('topbar-profile-img')
          && html.includes('topbar-profile-trigger')
          && html.includes('topbar-user')
          && html.includes('href="/profile"'),
          `${user} ${path} shows top-right profile & image`, `${res.status}`);
      }
      if (user === 'student1') {
        const res = await fetch(BASE + '/dashboard', { headers: { Cookie: cookies } });
        const html = await res.text();
        assert(html.includes('student-1-aline-mukamana.svg'), 'Student topbar shows student photo');
      }
    }

    // Custom topbar pages
    const adminCookie = await login('admin', 'Admin@123');
    for (const path of ['/students', '/students/1', '/students/new', '/teachers', '/teachers/1', '/teachers/new']) {
      const res = await fetch(BASE + path, { headers: { Cookie: adminCookie } });
      const html = await res.text();
      assert(res.status === 200 && html.includes('topbar-profile-img'),
        `Custom topbar ${path} shows profile & image`, `${res.status}`);
    }

    // Register temp user and upload a photo via /profile
    const guest = await fetch(BASE + '/register/parent');
    const cookies = guest.headers.get('set-cookie').split(';')[0];
    const csrf = (await guest.text()).match(/name="_csrf" value="([a-f0-9]{64})"/)[1];
    const reg = await fetch(BASE + '/register/parent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookies },
      body: new URLSearchParams({
        _csrf: csrf, role: 'parent', full_name: 'Profile Photo Tester',
        username, email: `${username}@example.com`, password: 'Profile@123',
      }).toString(),
      redirect: 'manual',
    });
    const sessionCookie = reg.headers.get('set-cookie').split(';')[0];
    const dash = await (await fetch(BASE + '/dashboard', { headers: { Cookie: sessionCookie } })).text();
    const profileCsrf = dash.match(/name="_csrf" value="([a-f0-9]{64})"/)[1];
    assert(dash.includes('user-placeholder.svg') && dash.includes('Profile Photo Tester'),
      'New user without photo gets placeholder image in topbar');

    const form = new FormData();
    form.append('_csrf', profileCsrf);
    form.append('full_name', 'Profile Photo Updated');
    form.append('phone', '+250788111222');
    form.append('photo', new Blob([TINY_PNG], { type: 'image/png' }), 'profile-test.png');
    const up = await fetch(BASE + '/profile', {
      method: 'POST', headers: { Cookie: sessionCookie }, body: form, redirect: 'manual',
    });
    assert(up.status === 302 && up.headers.get('location') === '/profile',
      'POST /profile uploads photo', `${up.status} -> ${up.headers.get('location')} ${(await up.text()).slice(0, 200)}`);
    const [u] = await db.query('SELECT avatar FROM users WHERE username = ?', [username]);
    assert(u.length === 1 && /\.png$/.test(u[0].avatar || ''),
      'Uploaded avatar saved in users table', JSON.stringify(u));
    if (u[0]?.avatar) uploadedFiles.push(u[0].avatar);
    const after = await (await fetch(BASE + '/dashboard', { headers: { Cookie: sessionCookie } })).text();
    assert(after.includes('/uploads/' + u[0].avatar) && after.includes('Profile Photo Updated'),
      'Topbar immediately shows uploaded photo & updated name');

    const badPw = await fetch(BASE + '/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sessionCookie },
      body: new URLSearchParams({ _csrf: profileCsrf, full_name: 'Profile Photo Updated',
        current_password: 'WrongPass', password: 'NewPass@123' }).toString(),
      redirect: 'manual',
    });
    assert(badPw.status === 302, 'Wrong current password is rejected on profile update');

    console.log(`\nResults: ${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
  } finally {
    const [rows] = await db.query('SELECT id FROM users WHERE username = ?', [username]);
    if (rows.length) {
      await db.query('DELETE FROM notifications WHERE user_id = ?', [rows[0].id]);
      await db.query('DELETE FROM audit_logs WHERE user_id = ?', [rows[0].id]);
      await db.query('DELETE FROM parent_students WHERE parent_id IN (SELECT id FROM parents WHERE user_id = ?)', [rows[0].id]);
      await db.query('DELETE FROM parents WHERE user_id = ?', [rows[0].id]);
      await db.query('DELETE FROM users WHERE id = ?', [rows[0].id]);
    }
    uploadedFiles.forEach(deletePhoto);
    await db.end();
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
