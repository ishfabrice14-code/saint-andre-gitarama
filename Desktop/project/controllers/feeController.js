const Fee = require('../models/Fee');
const ClassModel = require('../models/ClassModel');
const PdfService = require('../services/PdfService');
const { sendExcel, addBanner, styleHeader } = require('../services/ExcelService');
const { setFlash } = require('../middleware/auth');
const { formatMoney, formatDate } = require('../models/helpers');

async function getCommonLookups() {
  return Promise.all([ClassModel.getLookups(), Fee.listFeeTypes()]);
}

async function index(req, res, next) {
  try {
    const user = req.session.user;
    const [lookups, feeTypes] = await getCommonLookups();
    const filters = {
      year_id: req.query.year_id || String(lookups.years.find(y => y.is_current)?.id || ''),
      term_id: req.query.term_id || String(lookups.terms.find(t => t.is_current)?.id || ''),
      class_id: req.query.class_id || '', status: req.query.status || '', search: String(req.query.search || '').trim(),
    };
    const parentUserId = user.role === 'parent' ? user.id : null;
    if (user.role === 'parent') filters.student_id = req.query.student_id || '';

    const [invoices, payments, summary, classes] = await Promise.all([
      Fee.listInvoices({ ...filters, parentUserId }),
      Fee.listPayments({ search: filters.search, parentUserId }),
      Fee.financialSummary({ yearId: filters.year_id, termId: filters.term_id }),
      ClassModel.listClasses(),
    ]);
    const Communication = require('../models/Communication');
    const children = user.role === 'parent' ? await Communication.getChildrenOfParent(user.id) : [];
    res.render('fees/index', {
      title: 'School Fees & Payments', activeNav: 'fees', invoices, payments, summary,
      feeTypes, lookups, classes, filters, children, formatMoney, formatDate,
      canManage: ['super_admin', 'school_admin', 'admin', 'accountant'].includes(user.role),
    });
  } catch (err) { next(err); }
}

async function createFeeType(req, res, next) {
  try {
    await Fee.createFeeType(req.body);
    setFlash(req, 'success', 'Fee type registered.');
    res.redirect('/fees#fee-types');
  } catch (err) {
    setFlash(req, 'error', err.code === 'ER_DUP_ENTRY' ? 'A fee with this name already exists.' : err.message);
    res.redirect('/fees#fee-types');
  }
}

async function updateFeeType(req, res, next) {
  try {
    await Fee.updateFeeType(req.params.id, req.body);
    setFlash(req, 'success', 'Fee type updated.');
    res.redirect('/fees#fee-types');
  } catch (err) { next(err); }
}

async function createInvoice(req, res, next) {
  try {
    await Fee.createInvoice({
      student_id: req.body.student_id, term_id: req.body.term_id,
      academic_year_id: req.body.academic_year_id, fee_type_id: req.body.fee_type_id,
      amount_due: req.body.amount_due, due_date: req.body.due_date,
    });
    setFlash(req, 'success', 'Invoice created.');
    res.redirect('/fees');
  } catch (err) {
    setFlash(req, 'error', err.code === 'ER_DUP_ENTRY' ? 'Invoice already exists for this student, term and fee type.' : err.message);
    res.redirect('/fees');
  }
}

async function bulkGenerate(req, res, next) {
  try {
    const count = await Fee.bulkGenerateInvoices({
      academicYearId: req.body.academic_year_id, termId: req.body.term_id, classId: req.body.class_id || null,
    });
    setFlash(req, 'success', `${count} invoice(s) generated.`);
    res.redirect('/fees');
  } catch (err) { next(err); }
}

async function recordPayment(req, res, next) {
  try {
    const receiptNo = await Fee.recordPayment({
      invoiceId: req.body.invoice_id, amount: req.body.amount, method: req.body.method,
      referenceNo: req.body.reference_no || '', paymentDate: req.body.payment_date || null,
      receivedBy: req.session.user.id, note: req.body.note || '',
    });
    setFlash(req, 'success', `Payment recorded — Receipt ${receiptNo}, parent notified.`);
    res.redirect('/fees');
  } catch (err) {
    setFlash(req, 'error', err.message);
    res.redirect('/fees');
  }
}

async function receiptPdf(req, res, next) {
  try {
    const data = await Fee.getReceipt(req.params.id);
    if (!data) return res.status(404).send('Receipt not found.');
    if (req.session.user.role === 'parent') {
      const Communication = require('../models/Communication');
      const own = (await Communication.getChildrenOfParent(req.session.user.id)).some((c) => String(c.id) === String(data.student_id));
      if (!own) return res.status(403).send('Access denied.');
    }
    PdfService.generateReceiptPdf(res, data);
  } catch (err) { next(err); }
}

async function sendReminders(req, res, next) {
  try {
    const ids = req.body.invoice_ids
      ? (Array.isArray(req.body.invoice_ids) ? req.body.invoice_ids : [req.body.invoice_ids])
      : [];
    const list = ids.length ? ids : (await Fee.listInvoices({ status: 'Pending' })).map((i) => i.id);
    const sent = await Fee.sendReminders(list);
    setFlash(req, 'success', `${sent} fee reminder notification(s) sent to parents.`);
    res.redirect('/fees');
  } catch (err) { next(err); }
}

async function financialReportExcel(req, res, next) {
  try {
    const summary = await Fee.financialSummary({ yearId: req.query.year_id || '', termId: req.query.term_id || '' });
    const payments = await Fee.listPayments();
    await sendExcel(res, 'SAG-Financial-Report.xlsx', async (ws) => {
      addBanner(ws, 'FINANCIAL REPORT', 7);
      ws.addRow(['Metric', 'Amount (RWF)']);
      styleHeader(ws.getRow(3));
      ws.addRow(['Total Billed', summary.billed]);
      ws.addRow(['Total Collected', summary.collected]);
      ws.addRow(['Outstanding Balance', summary.outstanding]);
      ws.addRow(['Invoice Count', summary.invoice_count]);
      ws.addRow([]);
      ws.addRow(['Receipt No', 'Date', 'Student', 'Class', 'Fee', 'Method', 'Amount (RWF)']);
      styleHeader(ws.getRow(9));
      payments.forEach((p) => ws.addRow([p.receipt_no, p.payment_date, `${p.first_name} ${p.last_name}`, `${p.class_name || ''} ${p.section || ''}`, p.fee_name, p.method, p.amount]));
      ws.columns = [{ width: 18 }, { width: 14 }, { width: 26 }, { width: 18 }, { width: 24 }, { width: 16 }, { width: 18 }];
    });
  } catch (err) { next(err); }
}

module.exports = {
  index, createFeeType, updateFeeType, createInvoice, bulkGenerate,
  recordPayment, receiptPdf, sendReminders, financialReportExcel,
};
