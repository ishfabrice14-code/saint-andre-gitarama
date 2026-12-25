const express = require('express');
const router = express.Router();
const { isAuthenticated } = require('../middleware/auth');
const { uploadSchoolLogo } = require('../middleware/schoolLogo');
const c = require('../controllers/schoolController');

router.use(isAuthenticated);
router.get('/', c.index);
router.post('/edit', c.edit);
router.post('/logo', uploadSchoolLogo, c.uploadLogo);

module.exports = router;
