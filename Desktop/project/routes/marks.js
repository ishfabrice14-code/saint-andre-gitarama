const express = require('express');
const router = express.Router();
const { requirePermission } = require('../middleware/auth');
const { uploadMarksCsv } = require('../middleware/csvUpload');
const c = require('../controllers/marksController');

router.use(requirePermission('marks.manage'));
router.get('/', c.index);
router.get('/template.csv', c.template);
router.post('/create', c.create);
router.post('/save', c.save);
router.post('/upload', uploadMarksCsv, c.upload);

module.exports = router;
