/**
 * Verifies the official school logo upload in /school and its use across all
 * pages, login screens, sidebar, and PDF branding.
 * Run: PORT=3200 node server.js  (in another terminal)
 *      BASE=http://[::1]:3200 node tests/schoolLogo.js
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const PdfService = require('../services/PdfService');
const { IMAGE_DIR } = require('../middleware/schoolLogo');

const BASE = process.env.BASE || 'http://127.0.0.1:3200';
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
let passed = 0, failed = 0;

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

async function main() {
  const db = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'saint_andre_school',
    allowPublicKeyRetrieval: process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true',
  });
  let uploaded = '';
  try {
    console.log('Testing official school logo upload at', BASE);
    const [before] = await db.query("SELECT setting_value FROM settings WHERE setting_key='school_logo'");
    const original = before[0]?.setting_value || 'logo.svg';

    const loginHtml = await (await fetch(BASE + '/login')).text();
    assert(loginHtml.includes('/images/' + original), 'Login page uses current logo setting');

    const admin = await login('admin', 'Admin@123');
    const schoolPage = await fetch(BASE + '/school', { headers: { Cookie: admin } });
    const schoolHtml = await schoolPage.text();
    const csrf = schoolHtml.match(/name="_csrf" value="([a-f0-9]{64})"/)[1];
    assert(schoolHtml.includes('action="/school/logo"') && schoolHtml.includes('name="logo"'),
      'School Information shows official logo upload form');

    const student = await login('student1', 'Student@123');
    const studentCsrf = (await (await fetch(BASE + '/dashboard', { headers: { Cookie: student } })).text())
      .match(/name="_csrf" value="([a-f0-9]{64})"/)[1];
    const forbiddenForm = new FormData();
    forbiddenForm.append('_csrf', studentCsrf);
    forbiddenForm.append('logo', new Blob([TINY_PNG], { type: 'image/png' }), 'test.png');
    const forbidden = await fetch(BASE + '/school/logo', {
      method: 'POST', headers: { Cookie: student }, body: forbiddenForm, redirect: 'manual',
    });
    assert(forbidden.status === 403, 'Non-admin cannot upload school logo', `${forbidden.status}`);

    const form = new FormData();
    form.append('_csrf', csrf);
    form.append('logo', new Blob([TINY_PNG], { type: 'image/png' }), 'official-crest.png');
    const up = await fetch(BASE + '/school/logo', {
      method: 'POST', headers: { Cookie: admin }, body: form, redirect: 'manual',
    });
    assert(up.status === 302 && up.headers.get('location') === '/school',
      'Admin uploads official logo (multipart CSRF valid)', `${up.status} -> ${up.headers.get('location')}`);

    const [after] = await db.query("SELECT setting_value FROM settings WHERE setting_key='school_logo'");
    uploaded = after[0]?.setting_value || '';
    assert(/^school-logo-\d+-\w+\.png$/.test(uploaded), 'Logo filename stored in settings', uploaded);
    assert(fs.existsSync(path.join(IMAGE_DIR, uploaded)), 'Uploaded logo file saved in public/images');
    const img = await fetch(BASE + '/images/' + uploaded);
    assert(img.status === 200 && (img.headers.get('content-type') || '').includes('image/png'),
      'Uploaded logo is served over HTTP');

    for (const [label, url, cookie] of [
      ['dashboard', '/dashboard', admin],
      ['school', '/school', admin],
      ['student dashboard', '/dashboard', student],
      ['profile', '/profile', student],
    ]) {
      const html = await (await fetch(BASE + url, { headers: { Cookie: cookie } })).text();
      assert(html.includes('/images/' + uploaded), `${label} displays uploaded official logo`);
    }
    const newLogin = await (await fetch(BASE + '/login')).text();
    assert(newLogin.includes('/images/' + uploaded), 'Login page displays uploaded official logo');

    // Bad file type rejected without changing the logo
    const badForm = new FormData();
    badForm.append('_csrf', csrf);
    badForm.append('logo', new Blob(['hello'], { type: 'text/plain' }), 'notes.txt');
    const bad = await fetch(BASE + '/school/logo', {
      method: 'POST', headers: { Cookie: admin }, body: badForm, redirect: 'manual',
    });
    const [check] = await db.query("SELECT setting_value FROM settings WHERE setting_key='school_logo'");
    assert(bad.status === 302 && check[0].setting_value === uploaded,
      'Invalid file type rejected and logo unchanged');

    console.log(`\nResults: ${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
  } finally {
    await db.query("UPDATE settings SET setting_value = 'logo.svg' WHERE setting_key = 'school_logo'");
    PdfService.setLogoFile('logo.svg');
    if (uploaded) {
      const p = path.join(IMAGE_DIR, path.basename(uploaded));
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    await db.end();
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
