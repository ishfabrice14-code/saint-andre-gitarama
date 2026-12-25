// Repair CSRF hidden inputs inserted inside EJS expressions in form tags
const fs = require('fs');

const files = [
  'views/teachers/show.ejs',
  'views/teachers/form.ejs',
  'views/students/show.ejs',
  'views/students/form.ejs',
];

const marker = '\n        <input type="hidden" name="_csrf" value="<%= csrfToken %>">';

for (const p of files) {
  let s = fs.readFileSync(p, 'utf8');
  s = s.split(marker).join('');
  // Insert token after the real end of each opening <form ...> tag,
  // skipping > characters inside <% ... %> blocks.
  let out = '';
  let i = 0;
  while (i < s.length) {
    const start = s.indexOf('<form ', i);
    if (start === -1) { out += s.slice(i); break; }
    out += s.slice(i, start);
    let j = start + 6;
    let inEjs = false;
    while (j < s.length) {
      if (!inEjs && s.startsWith('<%', j)) { inEjs = true; j += 2; continue; }
      if (inEjs && s.startsWith('%>', j)) { inEjs = false; j += 2; continue; }
      if (!inEjs && s[j] === '>') { j++; break; }
      j++;
    }
    out += s.slice(start, j) + marker;
    i = j;
  }
  fs.writeFileSync(p, out, 'utf8');
  console.log('fixed:', p);
}
