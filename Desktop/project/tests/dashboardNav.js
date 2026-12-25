/**
 * Verifies every sidebar / quick-action / topbar link rendered on each role's
 * dashboard resolves with a permitted HTTP status.
 * Run: PORT=3200 node server.js  (in another terminal)
 *      BASE=http://[::1]:3200 node tests/dashboardNav.js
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
  console.log('Testing dashboard navigation at', BASE);
  let passed = 0, failed = 0;
  for (const [username, password] of ACCOUNTS) {
    const cookies = await login(username, password);
    const res = await fetch(BASE + '/dashboard', { headers: { Cookie: cookies }, redirect: 'manual' });
    const html = await res.text();
    if (res.status !== 200) {
      failed++;
      console.error(`  FAIL  ${username} dashboard -> ${res.status}`);
      continue;
    }
    const hrefs = [...new Set([...html.matchAll(/<a\s[^>]*href="(\/[^"]*)"/g)].map((m) => m[1].split('#')[0]))];
    let roleFailed = 0;
    for (const href of hrefs) {
      const r = await fetch(BASE + href, { headers: { Cookie: cookies }, redirect: 'manual' });
      if (r.status >= 400) {
        roleFailed++;
        failed++;
        console.error(`  FAIL  ${username} GET ${href} -> ${r.status}`);
      } else {
        passed++;
      }
    }
    if (!roleFailed) console.log(`  PASS  ${username}: ${hrefs.length} dashboard links`);
  }
  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
