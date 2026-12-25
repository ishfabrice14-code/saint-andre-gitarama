const express = require('express');
const router = express.Router();
const { isAuthenticated, requireRole } = require('../middleware/auth');
const { uploadPhotoSafe } = require('../middleware/upload');
const c = require('../controllers/registrationsController');

const REVIEWERS = ['super_admin', 'school_admin', 'admin', 'head_teacher'];

router.use(isAuthenticated);
router.get('/', c.index);
router.get('/new', requireRole('student'), c.newForm);
router.post('/new', requireRole('student'), uploadPhotoSafe, c.create);
router.post('/:id/review', requireRole(...REVIEWERS), c.review);

module.exports = router;
