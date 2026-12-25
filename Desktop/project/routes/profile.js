const express = require('express');
const router = express.Router();
const { isAuthenticated } = require('../middleware/auth');
const { uploadPhotoSafe } = require('../middleware/upload');
const c = require('../controllers/profileController');

router.use(isAuthenticated);
router.get('/', c.show);
router.post('/', uploadPhotoSafe, c.update);

module.exports = router;
