const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const { safeEqual } = require('./csrf');

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  },
});

function fileFilter(req, file, cb) {
  const allowed = ['.jpg', '.jpeg', '.png', '.webp'];
  const ext = path.extname(file.originalname).toLowerCase();
  if (!allowed.includes(ext)) {
    return cb(new Error('Only JPG, PNG and WEBP images are allowed.'));
  }
  cb(null, true);
}

const uploadPhoto = multer({
  storage,
  fileFilter,
  limits: { fileSize: 2 * 1024 * 1024 },
}).single('photo');

function deletePhoto(filename) {
  if (!filename) return;
  const target = path.join(UPLOAD_DIR, path.basename(filename));
  if (fs.existsSync(target)) fs.unlinkSync(target);
}

function uploadPhotoSafe(req, res, next) {
  uploadPhoto(req, res, (err) => {
    if (err) {
      const message = err.code === 'LIMIT_FILE_SIZE'
        ? 'Photo must be smaller than 2 MB.'
        : err.message;
      if (req.path.startsWith('/api/')) {
        return res.status(400).json({ success: false, message });
      }
      req.session = req.session || {};
      req.session.flash = { type: 'error', message };
      return res.redirect(req.get('Referrer') || '/dashboard');
    }
    // Multipart CSRF validation happens here, after multer populates req.body.
    if (req.is('multipart/form-data') && req.session?.user && !req.path.startsWith('/api/')) {
      const submitted = req.body?._csrf || req.get('X-CSRF-Token') || '';
      if (!safeEqual(submitted, req.session.csrfToken)) {
        if (req.file) deletePhoto(req.file.filename);
        req.session.flash = { type: 'error', message: 'Session expired. Please try again.' };
        return res.redirect(req.get('Referrer') || '/dashboard');
      }
    }
    return next();
  });
}

module.exports = { uploadPhoto, uploadPhotoSafe, deletePhoto, UPLOAD_DIR };
