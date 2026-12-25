const express = require('express');
const router = express.Router();
const { isAuthenticated, requireRole, requirePermission } = require('../middleware/auth');
const c = require('../controllers/feeController');

router.use(isAuthenticated, requireRole('super_admin', 'school_admin', 'admin', 'accountant', 'head_teacher', 'parent'));

router.get('/', c.index);
router.get('/financial-report.xlsx', requirePermission('fees.manage'), c.financialReportExcel);
router.get('/receipts/:id/pdf', c.receiptPdf);

router.post('/fee-types', requirePermission('fees.manage'), c.createFeeType);
router.post('/fee-types/:id/edit', requirePermission('fees.manage'), c.updateFeeType);
router.post('/invoices', requirePermission('fees.manage'), c.createInvoice);
router.post('/bulk-generate', requirePermission('fees.manage'), c.bulkGenerate);
router.post('/payments', requirePermission('fees.manage'), c.recordPayment);
router.post('/reminders', requirePermission('fees.manage'), c.sendReminders);

module.exports = router;
