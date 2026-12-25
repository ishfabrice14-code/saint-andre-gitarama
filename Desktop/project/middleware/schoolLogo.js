const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');

const IMAGE_DIR = path.join(__dirname, '..', 'public', 'images');
if (!fs.existsSync(IMAGE_DIR)) fs.mkdirSync(IMAGE_DIR, { recursive: true });

const ALLOWED = ['.png', '.jpg', '.jpeg', '.webp', '.svg'];
const MAX_SIZE = 2 * 1024 * 1024;

function sanitizeSvg(filePath) {
  let content = fs.readFileSync(filePath, 'utf8');
  content = content
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(["']).*?\1/gi, '')
    .replace(/javascript:/gi, '');
  fs.writeFileSync(filePath, content, 'utf8');
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, IMAGE_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `school-logo-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_SIZE },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED.includes(ext)) {
      return cb(new Error('Only PNG, JPG, WEBP and SVG logo images are allowed.'));
    }
    cb(null, true);
  },
}).single('logo');

function uploadSchoolLogo(req, res, next) {
  upload(req, res, (err) => {
    if (err) {
      const message = err.code === 'LIMIT_FILE_SIZE'
        ? 'Logo image must be smaller than 2 MB.'
        : err.message;
      req.session = req.session || {};
      req.session.flash = { type: 'error', message };
      return res.redirect('/school');
    }
    if (req.file && path.extname(req.file.filename).toLowerCase() === '.svg') {
      sanitizeSvg(req.file.path);
    }
    return next();
  });
}

module.exports = { uploadSchoolLogo, IMAGE_DIR };
