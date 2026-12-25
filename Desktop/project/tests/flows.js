/**
 * End-to-end POST/API flow coverage for all school modules.
 * Run: PORT=3200 node server.js  (in another terminal)
 *      BASE=http://[::1]:3200 node tests/flows.js
 * Test-created database rows are removed in the cleanup block.
 */
require('dotenv').config();
const mysql = require('mysql2/promise');

const BASE = process.env.BASE || 'http://127.0.0.1:3200';
let cookies = '', csrfToken = '';
let passed = 0, failed = 0;
const created = { years: [], terms: [], subjects: [], classes: [], exams: [], feeTypes: [], invoices: [], payments: [], buses: [], users: [], messages: [], announcements: [], reportCards: [], events: [] };

async function req(path, { method = 'GET', data = null, json = false } = {}) {
  const headers = {};
  if (cookies) headers.Cookie = cookies;
  let body;
  if (data !== null) {
    if (json) {
      headers['Content-Type'] = 'application/json';
      if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
      body = JSON.stringify(data);
    } else {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(data)) {
        if (Array.isArray(v)) v.forEach((x) => params.append(k, x));
        else if (v !== undefined && v !== null) params.set(k, String(v));
      }
      if (csrfToken && !params.has('_csrf')) params.set('_csrf', csrfToken);
      body = params.toString();
    }
  } else if (method !== 'GET' && csrfToken && !json) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams({ _csrf: csrfToken }).toString();
  }
  const res = await fetch(BASE + path, { method, headers, body, redirect: 'manual' });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookies = setCookie.split(';')[0];
  const text = await res.text();
  const match = text.match(/name="_csrf" value="([a-f0-9]{64})"/);
  if (match) csrfToken = match[1];
  return { status: res.status, location: res.headers.get('location'), body: text };
}

function assert(cond, label, detail = '') {
  if (cond) passed++;
  else { failed++; console.error('  FAIL  ' + label + (detail ? ' -> ' + detail : '')); }
}

const ok = (r) => r.status >= 200 && r.status < 400;
function expectOk(r, label) {
  const detail = r.status >= 400
    ? `${r.status} ${r.location || ''} ${(r.body.match(/<p[^>]*>([^<]+)/) || ['', ''])[1] || r.body.slice(0, 160).replace(/\s+/g, ' ')}`
    : '';
  assert(ok(r), label, detail);
}

async function login(username, password) {
  cookies = ''; csrfToken = '';
  await req('/login');
  const r = await req('/login', { method: 'POST', data: { username, password } });
  assert(r.status === 302, `${username} login`, `${r.status} ${r.location}`);
  await req('/dashboard'); // refresh CSRF token after session regeneration
  return r;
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
  const today = new Date().toISOString().slice(0, 10);
  try {
    // Clear leftovers from any interrupted previous run
    const [staleClasses] = await db.query("SELECT id FROM classes WHERE name = 'Flow Class'");
    if (staleClasses.length) {
      const ids = staleClasses.map((x) => x.id);
      await db.query('DELETE FROM class_subjects WHERE class_id IN (?)', [ids]);
      await db.query('DELETE FROM student_classes WHERE class_id IN (?)', [ids]);
      await db.query('DELETE FROM enrollments WHERE class_id IN (?)', [ids]);
      await db.query('DELETE FROM classes WHERE id IN (?)', [ids]);
    }
    console.log('Testing POST / API flows at', BASE);
    await login('admin', 'Admin@123');

    // ---- Admin users & roles ----
    let r = await req('/users', { method: 'POST', data: {
      full_name: 'Flow Test Accountant', username: 'flow_tmp_user', email: 'flow_tmp_user@example.com',
      role: 'accountant', phone: '+250788999111', password: 'FlowPass@123',
    } });
    expectOk(r, 'create user via /users');
    const [fu] = await db.query('SELECT id FROM users WHERE username = ?', ['flow_tmp_user']);
    if (fu[0]) {
      created.users.push(fu[0].id);
      r = await req(`/users/${fu[0].id}/edit`, { method: 'POST', data: {
        full_name: 'Flow Test Updated', username: 'flow_tmp_user', email: 'flow_tmp_user@example.com',
        role: 'accountant', phone: '+250788999112', is_active: '1',
      } });
      expectOk(r, 'edit user via /users/:id/edit');
    } else assert(false, 'created user persisted');

    // ---- Notifications ----
    r = await req('/notifications/compose', { method: 'POST', data: {
      title: 'Flow Notice', body: 'Flow test body', roles: ['parent', 'student'],
    } });
    expectOk(r, 'compose notification');
    r = await req('/notifications/read-all', { method: 'POST' });
    expectOk(r, 'mark all notifications read');
    r = await req('/api/notifications/unread');
    assert(r.status === 200, 'notifications unread API');
    r = await req('/api/notifications/fcm-token', { method: 'POST', data: { token: 'flow-test-token', device_type: 'web' }, json: true });
    expectOk(r, 'register FCM token');
    await db.query('DELETE FROM fcm_tokens WHERE token = ?', ['flow-test-token']);

    // ---- Communication ----
    r = await req('/messages', { method: 'POST', data: {
      recipient_id: '8', student_id: '1', subject: 'Flow Message', body: 'Flow message body',
    } });
    expectOk(r, 'send message');
    const [fm] = await db.query("SELECT id FROM messages WHERE subject = 'Flow Message' ORDER BY id DESC LIMIT 1");
    if (fm[0]) {
      created.messages.push(fm[0].id);
      r = await req(`/messages/${fm[0].id}/read`, { method: 'POST' });
      expectOk(r, 'mark message read');
    }
    r = await req('/announcements', { method: 'POST', data: {
      title: 'Flow Announcement', body: 'Flow announcement body', audience: 'all', class_id: '',
    } });
    expectOk(r, 'create announcement');
    const [fa] = await db.query("SELECT id FROM announcements WHERE title = 'Flow Announcement' ORDER BY id DESC LIMIT 1");
    if (fa[0]) {
      created.announcements.push(fa[0].id);
      r = await req(`/announcements/${fa[0].id}/delete`, { method: 'POST' });
      expectOk(r, 'delete announcement');
    }

    // ---- Academic years, terms, subjects, classes ----
    r = await req('/classes/years', { method: 'POST', data: {
      name: '2099-2100', start_date: '2099-09-01', end_date: '2100-06-30',
    } });
    expectOk(r, 'create academic year');
    const [fy] = await db.query("SELECT id FROM academic_years WHERE name = '2099-2100'");
    if (fy[0]) created.years.push(fy[0].id);

    r = await req('/classes/terms', { method: 'POST', data: {
      academic_year_id: '1', name: 'Flow Term', start_date: '2026-11-01', end_date: '2026-12-20',
    } });
    expectOk(r, 'create term');
    const [ft] = await db.query("SELECT id FROM terms WHERE name = 'Flow Term'");
    if (ft[0]) created.terms.push(ft[0].id);

    r = await req('/classes/subjects', { method: 'POST', data: { code: 'FLOW', name: 'Flow Subject', level: 'All' } });
    expectOk(r, 'create subject');
    const [fs] = await db.query("SELECT id FROM subjects WHERE code = 'FLOW'");
    if (fs[0]) {
      created.subjects.push(fs[0].id);
      r = await req(`/classes/subjects/${fs[0].id}/edit`, { method: 'POST', data: {
        code: 'FLOW', name: 'Flow Subject Updated', level: 'All', is_active: '1',
      } });
      expectOk(r, 'edit subject');
    }

    r = await req('/classes', { method: 'POST', data: {
      name: 'Flow Class', section: 'A', level: 'Primary', academic_year_id: '1',
      class_teacher_id: '1', capacity: '30', room: 'F-9',
    } });
    expectOk(r, 'create class');
    const [fc] = await db.query("SELECT id FROM classes WHERE name = 'Flow Class' ORDER BY id DESC LIMIT 1");
    if (fc[0]) {
      created.classes.push(fc[0].id);
      r = await req(`/classes/${fc[0].id}/edit`, { method: 'POST', data: {
        name: 'Flow Class', section: 'B', level: 'Primary', class_teacher_id: '1',
        capacity: '30', room: 'F-9',
      } });
      expectOk(r, 'edit class');
      if (fs[0]) {
        r = await req(`/classes/${fc[0].id}/subjects`, { method: 'POST', data: { subject_id: String(fs[0].id), teacher_id: '1' } });
        expectOk(r, 'assign subject to class');
        const [cs] = await db.query('SELECT id FROM class_subjects WHERE class_id = ? AND subject_id = ?', [fc[0].id, fs[0].id]);
        if (cs[0]) {
          r = await req(`/classes/${fc[0].id}/subjects/${cs[0].id}/delete`, { method: 'POST' });
          expectOk(r, 'remove subject from class');
        }
      }
      r = await req(`/classes/${fc[0].id}/students`, { method: 'POST', data: { student_ids: ['4', '5'] } });
      expectOk(r, 'assign students to class');
      r = await req(`/classes/${fc[0].id}/delete`, { method: 'POST' });
      expectOk(r, 'delete class');
    } else assert(false, 'created class persisted');
    if (fs[0]) {
      r = await req(`/classes/subjects/${fs[0].id}/delete`, { method: 'POST' });
      expectOk(r, 'delete subject');
    }

    // ---- Attendance ----
    r = await req('/attendance/register', { method: 'POST', data: {
      date: today, class_id: '1', 'status[1]': 'Present', 'remark[1]': 'Flow check',
    } });
    expectOk(r, 'save attendance register');
    r = await req('/attendance/gate', { method: 'POST', data: {
      student_no: 'SAG-2026-0001', event_type: 'arrival', method: 'staff',
    } });
    expectOk(r, 'gate arrival event');
    r = await req('/api/attendance/gate', { method: 'POST', data: {
      student_no: 'SAG-2026-0001', event_type: 'departure', method: 'staff',
    }, json: true });
    expectOk(r, 'API gate departure event');
    r = await req('/api/attendance/qr/1');
    expectOk(r, 'generate QR token');

    // ---- Examinations & marks ----
    r = await req('/exams', { method: 'POST', data: {
      name: 'Flow Examination', exam_type: 'Examination', max_marks: '100',
      academic_year_id: '1', term_id: '1', start_date: today, end_date: today,
    } });
    expectOk(r, 'create examination');
    const [fe] = await db.query("SELECT id FROM exams WHERE name = 'Flow Examination'");
    if (fe[0]) {
      created.exams.push(fe[0].id);
      r = await req(`/exams/${fe[0].id}/marks`, { method: 'POST', data: {
        class_id: '1', entries: JSON.stringify([
          { student_id: 1, subject_id: 1, score: 88, remark: 'Good' },
          { student_id: 2, subject_id: 1, score: 74, remark: '' },
        ]),
      } });
      expectOk(r, 'save exam marks');
      r = await req(`/exams/${fe[0].id}/publish`, { method: 'POST' });
      expectOk(r, 'publish examination');
      r = await req(`/exams/${fe[0].id}/edit`, { method: 'POST', data: {
        name: 'Flow Examination Updated', exam_type: 'Examination', max_marks: '100',
        academic_year_id: '1', term_id: '1', start_date: today, end_date: today,
      } });
      expectOk(r, 'edit examination');
      r = await req(`/exams/${fe[0].id}/delete`, { method: 'POST' });
      expectOk(r, 'delete examination');
    } else assert(false, 'created exam persisted');

    // ---- Fees ----
    r = await req('/fees/fee-types', { method: 'POST', data: {
      name: 'Flow Fee Type', description: 'Test fee', amount: '5000', level: 'All',
    } });
    expectOk(r, 'create fee type');
    const [fft] = await db.query("SELECT id FROM fee_types WHERE name = 'Flow Fee Type'");
    if (fft[0]) {
      created.feeTypes.push(fft[0].id);
      r = await req(`/fees/fee-types/${fft[0].id}/edit`, { method: 'POST', data: {
        name: 'Flow Fee Type', description: 'Updated', amount: '5500', level: 'All', is_active: '1',
      } });
      expectOk(r, 'edit fee type');
      r = await req('/fees/invoices', { method: 'POST', data: {
        student_id: '4', fee_type_id: String(fft[0].id), amount_due: '5500',
        academic_year_id: '1', term_id: '1', due_date: today,
      } });
      expectOk(r, 'create invoice');
      const [fi] = await db.query('SELECT id FROM fee_invoices WHERE student_id = 4 AND fee_type_id = ? ORDER BY id DESC LIMIT 1', [fft[0].id]);
      if (fi[0]) {
        created.invoices.push(fi[0].id);
        r = await req('/fees/payments', { method: 'POST', data: {
          invoice_id: String(fi[0].id), amount: '5500', method: 'Cash', payment_date: today,
        } });
        expectOk(r, 'record payment');
        const [fp] = await db.query('SELECT id FROM payments WHERE invoice_id = ? ORDER BY id DESC LIMIT 1', [fi[0].id]);
        if (fp[0]) {
          created.payments.push(fp[0].id);
          r = await req(`/fees/receipts/${fp[0].id}/pdf`);
          expectOk(r, 'download payment receipt PDF');
        }
        r = await req('/fees/reminders', { method: 'POST', data: { invoice_ids: [String(fi[0].id)] } });
        expectOk(r, 'send fee reminders');
      }
    }
    const [beforeBulk] = await db.query('SELECT COALESCE(MAX(id), 0) AS maxId FROM fee_invoices');
    r = await req('/fees/bulk-generate', { method: 'POST', data: {
      academic_year_id: '1', term_id: '2', class_id: '1',
    } });
    expectOk(r, 'bulk-generate invoices');
    const [afterBulk] = await db.query('SELECT id FROM fee_invoices WHERE id > ?', [beforeBulk[0].maxId]);
    afterBulk.forEach((x) => created.invoices.push(x.id));
    r = await req('/fees/financial-report.xlsx');
    expectOk(r, 'financial report Excel');

    // ---- Report cards ----
    r = await req('/reports/generate', { method: 'POST', data: {
      academic_year_id: '1', term_id: '1', class_id: '1',
      class_teacher_comment: 'Keep up the good work.', head_teacher_comment: 'Well done.', publish: '1',
    } });
    expectOk(r, 'generate report cards');
    const [rcs] = await db.query('SELECT id FROM report_cards');
    rcs.forEach((x) => created.reportCards.push(x.id));
    if (rcs[0]) {
      r = await req(`/reports/${rcs[0].id}`);
      expectOk(r, 'view report card');
      r = await req(`/reports/${rcs[0].id}/pdf`);
      expectOk(r, 'download report card PDF');
      r = await req(`/reports/${rcs[0].id}/publish`, { method: 'POST' });
      expectOk(r, 'publish single report card');
    }
    r = await req('/reports/publish', { method: 'POST', data: { academic_year_id: '1', term_id: '1' } });
    expectOk(r, 'publish term report cards');

    // ---- Transport ----
    r = await req('/transport/buses', { method: 'POST', data: {
      plate_number: 'RF-FLOW-999', route_name: 'Flow Route', driver_name: 'Flow Driver',
      driver_phone: '+250788999222', capacity: '30',
    } });
    expectOk(r, 'create bus');
    const [fb] = await db.query("SELECT id FROM school_buses WHERE plate_number = 'RF-FLOW-999'");
    if (fb[0]) {
      created.buses.push(fb[0].id);
      r = await req(`/transport/buses/${fb[0].id}/location`, { method: 'POST', data: {
        latitude: '-2.07', longitude: '29.75', speed: '25', heading: '90',
      } });
      expectOk(r, 'update bus location');
      r = await req(`/api/transport/buses/${fb[0].id}/location`, { method: 'POST', data: {
        latitude: '-2.071', longitude: '29.751', speed: '30', heading: '95',
      }, json: true });
      expectOk(r, 'API update bus location');
      r = await req(`/api/transport/buses/${fb[0].id}/locations`);
      expectOk(r, 'bus locations API');
      r = await req(`/transport/buses/${fb[0].id}/events`, { method: 'POST', data: {
        event_type: 'departure', location: 'Gitarama', estimated_arrival: '', note: 'Flow',
      } });
      expectOk(r, 'create transport event');
      r = await req('/transport/access/grant', { method: 'POST', data: {
        bus_id: String(fb[0].id), parent_user_id: '8',
      } });
      expectOk(r, 'grant parent bus access');
      const [acc] = await db.query('SELECT id FROM bus_parent_access WHERE bus_id = ? AND parent_user_id = 8', [fb[0].id]);
      if (acc[0]) {
        r = await req('/transport/access/revoke', { method: 'POST', data: {
          bus_id: String(fb[0].id), parent_user_id: '8',
        } });
        expectOk(r, 'revoke parent bus access');
      }
    } else assert(false, 'created bus persisted');

    // ---- Exports ----
    for (const path of [
      '/exports/students.xlsx', '/exports/students.pdf', '/exports/attendance.xlsx',
      '/exports/results.xlsx', '/exports/notifications.xlsx',
    ]) expectOk(await req(path), `download ${path}`);

    // ---- Parent flows ----
    await login('parent1', 'Parent@123');
    r = await req('/parent/consent', { method: 'POST', data: { consent_transport: '1' } });
    expectOk(r, 'parent transport consent');
    r = await req('/messages', { method: 'POST', data: { recipient_id: '4', subject: 'Parent Flow', body: 'Hello teacher' } });
    expectOk(r, 'parent sends message');
    const [pm] = await db.query("SELECT id FROM messages WHERE subject = 'Parent Flow' ORDER BY id DESC LIMIT 1");
    if (pm[0]) created.messages.push(pm[0].id);
    for (const path of ['/attendance/my', '/exams/my', '/results/my', '/api/results', '/api/fees']) {
      expectOk(await req(path), `parent GET ${path}`);
    }

    // ---- Student flows ----
    await login('student1', 'Student@123');
    for (const path of ['/attendance/my', '/exams/my', '/results/my', '/api/results', '/api/notifications/unread']) {
      expectOk(await req(path), `student GET ${path}`);
    }

    // ---- Teacher flows ----
    await login('teacher1', 'Teacher@123');
    for (const path of ['/classes', '/classes/1', '/exams', '/exams/1', '/attendance', '/attendance/qr-sheet', '/reports', '/api/teachers']) {
      expectOk(await req(path), `teacher GET ${path}`);
    }

    console.log(`\nResults: ${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
  } finally {
    // Remove test-created rows
    if (created.reportCards.length) {
      await db.query('DELETE FROM report_card_details WHERE report_card_id IN (?)', [created.reportCards]);
      await db.query('DELETE FROM report_cards WHERE id IN (?)', [created.reportCards]);
    }
    if (created.payments.length) await db.query('DELETE FROM payments WHERE id IN (?)', [created.payments]);
    if (created.invoices.length) await db.query('DELETE FROM fee_invoices WHERE id IN (?)', [created.invoices]);
    if (created.feeTypes.length) await db.query('DELETE FROM fee_types WHERE id IN (?)', [created.feeTypes]);
    if (created.exams.length) {
      await db.query('DELETE FROM marks WHERE exam_id IN (?)', [created.exams]);
      await db.query('DELETE FROM exams WHERE id IN (?)', [created.exams]);
    }
    if (created.classes.length) {
      await db.query('DELETE FROM class_subjects WHERE class_id IN (?)', [created.classes]);
      await db.query('DELETE FROM student_classes WHERE class_id IN (?)', [created.classes]);
      await db.query('DELETE FROM enrollments WHERE class_id IN (?)', [created.classes]);
      await db.query('DELETE FROM classes WHERE id IN (?)', [created.classes]);
    }
    await db.query("DELETE FROM attendance WHERE remark = 'Flow check'");
    await db.query("DELETE FROM attendance_events WHERE student_id = 1 AND event_date = ?", [today]);
    await db.query('DELETE FROM qr_attendance_tokens WHERE student_id = 1 AND created_at >= ?', [today]);
    if (created.subjects.length) {
      await db.query('DELETE FROM class_subjects WHERE subject_id IN (?)', [created.subjects]);
      await db.query('DELETE FROM marks WHERE subject_id IN (?)', [created.subjects]);
      await db.query('DELETE FROM subjects WHERE id IN (?)', [created.subjects]);
    }
    if (created.buses.length) {
      await db.query('DELETE FROM bus_locations WHERE bus_id IN (?)', [created.buses]);
      await db.query('DELETE FROM bus_parent_access WHERE bus_id IN (?)', [created.buses]);
      await db.query('DELETE FROM transport_events WHERE bus_id IN (?)', [created.buses]);
      await db.query('DELETE FROM school_buses WHERE id IN (?)', [created.buses]);
    }
    if (created.messages.length) await db.query('DELETE FROM messages WHERE id IN (?)', [created.messages]);
    if (created.announcements.length) await db.query('DELETE FROM announcements WHERE id IN (?)', [created.announcements]);
    if (created.terms.length) await db.query('DELETE FROM terms WHERE id IN (?)', [created.terms]);
    if (created.years.length) await db.query('DELETE FROM academic_years WHERE id IN (?)', [created.years]);
    if (created.users.length) {
      await db.query('DELETE FROM notifications WHERE user_id IN (?)', [created.users]);
      await db.query('DELETE FROM audit_logs WHERE user_id IN (?)', [created.users]);
      await db.query('DELETE FROM users WHERE id IN (?)', [created.users]);
    }
    // Restore student class assignments changed by class assign test
    await db.query('UPDATE students SET current_class_id = 4 WHERE id IN (4, 5)');
    await db.end();
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
