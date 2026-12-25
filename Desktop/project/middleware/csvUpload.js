const multer = require('multer');
const { safeEqual } = require('./csrf');

const uploadCsv = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = (file.originalname || '').toLowerCase();
    if (!ext.endsWith('.csv') && !ext.endsWith('.txt')) {
      return cb(new Error('Please upload a CSV file (.csv or .txt).'));
    }
    cb(null, true);
  },
}).single('csv');

function uploadMarksCsv(req, res, next) {
  uploadCsv(req, res, (err) => {
    const fail = (message, status = 302) => {
      if (req.path.startsWith('/api/')) return res.status(status).json({ success: false, message });
      if (status === 403) return res.status(403).send('Invalid CSRF token.');
      req.session = req.session || {};
      req.session.flash = { type: 'error', message };
      return res.redirect('/marks');
    };
    if (err) return fail(err.code === 'LIMIT_FILE_SIZE' ? 'CSV file must be smaller than 1 MB.' : err.message);
    // Multipart CSRF check happens after multer parses req.body.
    if (req.session?.user && !req.path.startsWith('/api/')) {
      const submitted = req.body?._csrf || req.get('X-CSRF-Token') || '';
      if (!safeEqual(submitted, req.session.csrfToken)) return fail('Session expired. Please try again.', 403);
    }
    return next();
  });
}

module.exports = { uploadMarksCsv };
