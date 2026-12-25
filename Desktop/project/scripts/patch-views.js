// One-time utility: insert CSRF token into every POST form in EJS views
const fs = require('fs');
const path = require('path');

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (p.endsWith('.ejs')) {
      const src = fs.readFileSync(p, 'utf8');
      const out = src.replace(/(<form[^>]*method="POST"[^>]*>)(?![\s\S]*?name="_csrf")/g,
        '$1\n        <input type="hidden" name="_csrf" value="<%= csrfToken %>">');
      if (out !== src) {
        fs.writeFileSync(p, out, 'utf8');
        console.log('csrf added:', p);
      }
    }
  }
}
walk('views');
