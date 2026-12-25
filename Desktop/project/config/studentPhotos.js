/**
 * Generates clean, school-themed portrait placeholders for students who do not
 * yet have a photo. Existing photos (including real uploads) are never replaced.
 * Used by npm run db:seed so the demo school has visible student photos.
 */
const fs = require('fs');
const path = require('path');
const { query } = require('./database');

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');

const PALETTES = [
  ['#E8EEF7', '#C7D7EC', '#0B1F3A'],
  ['#FBF1D9', '#F0DDA9', '#143A6B'],
  ['#E6F4EC', '#C3E4D0', '#0B1F3A'],
  ['#F3E9F7', '#DFC8EC', '#143A6B'],
  ['#FCEBE7', '#F4CEC4', '#0B1F3A'],
  ['#E5F1FA', '#C2DEEF', '#143A6B'],
];
const SKIN = ['#F1C7A5', '#E7B58F', '#D8A07C', '#C78A66', '#F5D3B5'];

function esc(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  }[c]));
}

function portraitSvg(student, index) {
  const [bg1, bg2, uniform] = PALETTES[index % PALETTES.length];
  const skin = SKIN[index % SKIN.length];
  const female = String(student.gender || '').toLowerCase() === 'female';
  const initials = `${(student.first_name || '?')[0]}${(student.last_name || '')[0]}`.toUpperCase();
  const hairBack = female
    ? `<path d="M75 105 C75 58 165 58 165 105 L172 165 C160 178 80 178 68 165 Z" fill="#2B1F1A"/>`
    : `<path d="M80 100 C80 58 160 58 160 100 C160 92 150 78 120 78 C90 78 80 92 80 100 Z" fill="#2B1F1A"/>`;
  const hairFront = female
    ? `<path d="M78 100 C82 60 158 60 162 100 C150 90 142 84 120 84 C98 84 90 90 78 100 Z" fill="#2B1F1A"/>`
    : `<path d="M82 98 C84 62 156 62 158 98 C148 86 138 82 120 82 C102 82 92 86 82 98 Z" fill="#2B1F1A"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" role="img" aria-label="Portrait of ${esc(student.first_name)} ${esc(student.last_name)}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/>
    </linearGradient>
    <linearGradient id="badge" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#E5C561"/><stop offset="100%" stop-color="#B8891E"/>
    </linearGradient>
  </defs>
  <rect width="240" height="240" fill="url(#bg)"/>
  <circle cx="120" cy="112" r="88" fill="#FFFFFF" opacity="0.35"/>
  ${hairBack}
  <!-- Uniform shoulders -->
  <path d="M34 240 C40 190 72 172 120 172 C168 172 200 190 206 240 Z" fill="${uniform}"/>
  <path d="M98 174 L120 206 L142 174 L132 170 L120 186 L108 170 Z" fill="#FFFFFF"/>
  <path d="M115 190 L125 190 L128 226 L120 240 L112 226 Z" fill="#C9A227"/>
  <!-- Neck & face -->
  <rect x="108" y="148" width="24" height="30" rx="10" fill="${skin}"/>
  <ellipse cx="120" cy="116" rx="38" ry="45" fill="${skin}"/>
  ${hairFront}
  <circle cx="106" cy="116" r="3.2" fill="#2B1F1A"/>
  <circle cx="134" cy="116" r="3.2" fill="#2B1F1A"/>
  <path d="M110 138 Q120 146 130 138" fill="none" stroke="#A25B48" stroke-width="2.5" stroke-linecap="round"/>
  <!-- School identity band -->
  <rect x="0" y="208" width="240" height="32" fill="${uniform}"/>
  <circle cx="28" cy="224" r="11" fill="url(#badge)"/>
  <text x="28" y="228" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="9" font-weight="bold" fill="#0B1F3A">${esc(initials)}</text>
  <text x="48" y="228" font-family="Inter,Arial,sans-serif" font-size="11" font-weight="700" letter-spacing="0.6" fill="#FFFFFF">SAINT ANDRÉ GITARAMA</text>
</svg>`;
}

async function ensureStudentPhotos() {
  if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const [students] = await query('SELECT id, student_no, first_name, last_name, gender, photo FROM students ORDER BY id');
  let created = 0;
  for (let i = 0; i < students.length; i++) {
    const s = students[i];
    if (s.photo) continue;
    const slug = `${s.first_name}-${s.last_name}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const filename = `student-${s.id}-${slug}.svg`;
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), portraitSvg(s, i));
    await query('UPDATE students SET photo = ? WHERE id = ? AND photo IS NULL', [filename, s.id]);
    created++;
  }
  return created;
}

if (require.main === module) {
  ensureStudentPhotos()
    .then((n) => { console.log(`Generated ${n} student portrait placeholders.`); process.exit(0); })
    .catch((e) => { console.error(e); process.exit(1); });
}

module.exports = { ensureStudentPhotos, portraitSvg };
