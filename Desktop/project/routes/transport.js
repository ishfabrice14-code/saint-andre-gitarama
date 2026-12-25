const express = require('express');
const router = express.Router();
const { isAuthenticated, requireRole, requirePermission } = require('../middleware/auth');
const c = require('../controllers/transportController');

router.use(isAuthenticated, requireRole('super_admin', 'school_admin', 'admin', 'transport_manager', 'head_teacher', 'parent'));

router.get('/', c.index);
router.post('/buses', requirePermission('transport.manage'), c.createBus);
router.post('/buses/:id/location', requirePermission('transport.manage'), c.updateLocation);
router.post('/buses/:id/events', requirePermission('transport.manage'), c.createEvent);
router.post('/access/grant', requirePermission('transport.manage'), c.grantAccess);
router.post('/access/revoke', requirePermission('transport.manage'), c.revokeAccess);

module.exports = router;
