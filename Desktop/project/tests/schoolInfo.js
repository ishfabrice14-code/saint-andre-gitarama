/**
 * Verifies school information page, admin edit permissions and student photos.
 * Run: PORT=3200 node server.js  (in another terminal)
 *      BASE=http://[::1]:3200 node tests/schoolInfo.js
 */
const BASE = process.env.BASE || 'http://127.0.0.1:3200';
const ACCOUNTS = [
  ['admin', 'Admin@123'],
  ['superadmin', 'Super@123'],
  ['headteacher', 'Head@123'],
  ['teacher1', 'Teacher@123'],
  ['accountant', 'Account@123'],
  ['transport', 'Transport@123'],
  ['student1', 'Student@123'],
  ['parent1', 'Parent@123'],
];
const ADMINS = new Set(['admin', 'superadmin']);

let passed = 0, failed = 0;
function check(label, ok, detail = '') {
  if (ok) { passed++; }
  else { failed++; console.error(`  FAIL  ${label}${detail ? ' -> ' + detail : ''}`); }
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
  // The session is regenerated on login, so read the post-login CSRF token.
  return { cookies };
}

function csrfFrom(html) {
  return (html.match(/name="_csrf" value="([a-f0-9]{64})"/) || [])[1] || '';
}

async function main() {
  console.log('Testing school information & student photos at', BASE);
  const schoolFacts = [
    'SAINT ANDR\u00c9 GITARAMA', 'Excellence in Faith', 'Our Mission', 'Our Vision',
    'Gitarama, Rwanda', 'Gitarama, Muhanga District', 'info@saintandre.rw',
    'Nursery, Primary &amp; Secondary', 'Kinyarwanda, English &amp; French',
    'Academic Years', '2026-2027',
  ];

  for (const [username, password] of ACCOUNTS) {
    const { cookies } = await login(username, password);

    const dashRes = await fetch(BASE + '/dashboard', { headers: { Cookie: cookies } });
    const dashHtml = await dashRes.text();
    check(`${username} dashboard renders`, dashRes.status === 200, dashRes.status);
    check(`${username} dashboard shows school name`, dashHtml.includes('SAINT ANDR\u00c9 GITARAMA'));

    const photos = [...new Set([...dashHtml.matchAll(/src="(\/uploads\/[^"]+)"/g)].map((m) => m[1]))];
    for (const photo of photos) {
      const img = await fetch(BASE + photo);
      check(`${username} photo ${photo} loads`, img.status === 200, img.status);
    }
    if (['admin', 'superadmin', 'headteacher', 'teacher1', 'accountant', 'parent1'].includes(username)) {
      check(`${username} dashboard has student photos`, photos.length > 0);
    }

    const schoolRes = await fetch(BASE + '/school', { headers: { Cookie: cookies } });
    const schoolHtml = await schoolRes.text();
    check(`${username} /school renders`, schoolRes.status === 200, schoolRes.status);
    for (const fact of schoolFacts) {
      check(`${username} /school shows ${fact.slice(0, 32)}`, schoolHtml.includes(fact));
    }
    check(`${username} /school edit form visibility`, schoolHtml.includes('name="school_mission"') === ADMINS.has(username));
    const csrf = csrfFrom(schoolHtml);
    check(`${username} /school has CSRF token`, /^[a-f0-9]{64}$/.test(csrf));

    if (ADMINS.has(username)) {
      // Non-destructive edit round trip: change motto, verify, then restore.
      const original = (schoolHtml.match(/name="school_motto" class="form-control" value="([^"]*)"/) || [])[1] || '';
      const changed = 'Excellence in Faith and Learning';
      const patch = (value) => fetch(BASE + '/school/edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookies },
        body: new URLSearchParams({ _csrf: csrf, school_motto: value }).toString(),
        redirect: 'manual',
      });
      const setRes = await patch(changed);
      check(`${username} POST /school/edit redirects`, setRes.status === 302, setRes.status);
      const after = await (await fetch(BASE + '/school', { headers: { Cookie: cookies } })).text();
      check(`${username} motto persisted`, after.includes(`value="${changed}"`));
      await patch(original);
    } else {
      const res = await fetch(BASE + '/school/edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookies },
        body: new URLSearchParams({ _csrf: csrf, school_motto: 'Unauthorized change' }).toString(),
        redirect: 'manual',
      });
      check(`${username} blocked from /school/edit`, res.status === 403, res.status);
    }
  }

  const placeholder = await fetch(BASE + '/images/student-placeholder.svg');
  check('student placeholder image loads', placeholder.status === 200, placeholder.status);

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
