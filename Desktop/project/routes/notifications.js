const express = require('express');
const router = express.Router();
const { isAuthenticated, requirePermission } = require('../middleware/auth');
const c = require('../controllers/notificationController');

router.use(isAuthenticated);
router.get('/', c.index);
router.post('/read-all', c.markAllRead);
router.post('/:id/read', c.markRead);
router.post('/compose', requirePermission('notifications.send'), c.compose);

module.exports = router;
