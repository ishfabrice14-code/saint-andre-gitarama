const { query, getConnection } = require('../config/database');
const NotificationService = require('../services/NotificationService');
const { escapeLike } = require('./helpers');

const INVOICE_SELECT = `
  SELECT fi.*, ft.name AS fee_name, t.name AS term_name, ay.name AS year_name,
         s.student_no, s.first_name, s.last_name, s.current_class_id,
         c.name AS class_name, c.section,
         COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = fi.id), 0) AS amount_paid,
         GREATEST(fi.amount_due - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = fi.id), 0), 0) AS balance
  FROM fee_invoices fi
  JOIN fee_types ft ON ft.id = fi.fee_type_id
  JOIN terms t ON t.id = fi.term_id
  JOIN academic_years ay ON ay.id = fi.academic_year_id
  JOIN students s ON s.id = fi.student_id
  LEFT JOIN classes c ON c.id = s.current_class_id
`;

async function listFeeTypes() {
  const [rows] = await query('SELECT * FROM fee_types ORDER BY is_active DESC, name');
  return rows;
}

async function createFeeType(data) {
  const [r] = await query(
    'INSERT INTO fee_types (name, description, amount, level) VALUES (?, ?, ?, ?)',
    [data.name, data.description || null, Number(data.amount), data.level || 'All']
  );
  return r.insertId;
}

async function updateFeeType(id, data) {
  const [r] = await query(
    'UPDATE fee_types SET name = ?, description = ?, amount = ?, level = ?, is_active = ? WHERE id = ?',
    [data.name, data.description || null, Number(data.amount), data.level || 'All', data.is_active ? 1 : 0, id]
  );
  return r.affectedRows > 0;
}

async function listInvoices({ studentId = '', classId = '', termId = '', yearId = '', status = '', parentUserId = null, search = '' } = {}) {
  const where = [], params = [];
  if (studentId) { where.push('fi.student_id = ?'); params.push(studentId); }
  if (classId) { where.push('s.current_class_id = ?'); params.push(classId); }
  if (termId) { where.push('fi.term_id = ?'); params.push(termId); }
  if (yearId) { where.push('fi.academic_year_id = ?'); params.push(yearId); }
  if (status) { where.push('fi.status = ?'); params.push(status); }
  if (parentUserId) {
    where.push('(s.parent_user_id = ? OR EXISTS (SELECT 1 FROM parent_students ps JOIN parents p ON p.id = ps.parent_id WHERE ps.student_id = s.id AND p.user_id = ?))');
    params.push(parentUserId, parentUserId);
  }
  if (search) {
    where.push('(s.first_name LIKE ? OR s.last_name LIKE ? OR s.student_no LIKE ? OR fi.invoice_no LIKE ?)');
    const like = `%${escapeLike(search)}%`;
    params.push(like, like, like, like);
  }
  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [rows] = await query(`${INVOICE_SELECT} ${clause} ORDER BY fi.id DESC`, params);
  return rows;
}

async function findInvoice(id) {
  const [rows] = await query(`${INVOICE_SELECT} WHERE fi.id = ? LIMIT 1`, [id]);
  return rows[0] || null;
}

async function nextInvoiceNo() {
  const [r] = await query('SELECT id FROM fee_invoices ORDER BY id DESC LIMIT 1');
  return `INV-${new Date().getFullYear()}-${String((r[0]?.id || 0) + 1).padStart(5, '0')}`;
}

async function nextReceiptNo() {
  const [r] = await query('SELECT id FROM payments ORDER BY id DESC LIMIT 1');
  return `RCP-${new Date().getFullYear()}-${String((r[0]?.id || 0) + 1).padStart(5, '0')}`;
}

async function createInvoice(data) {
  const invoiceNo = await nextInvoiceNo();
  const [r] = await query(
    `INSERT INTO fee_invoices (invoice_no, student_id, term_id, academic_year_id, fee_type_id, amount_due, due_date)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [invoiceNo, data.student_id, data.term_id, data.academic_year_id, data.fee_type_id,
     Number(data.amount_due), data.due_date || null]
  );
  return r.insertId;
}

async function bulkGenerateInvoices({ academicYearId, termId, classId }) {
  const conn = await getConnection();
  let created = 0;
  try {
    await conn.beginTransaction();
    const [fees] = await conn.query('SELECT * FROM fee_types WHERE is_active = 1');
    const [students] = await conn.query(
      `SELECT s.id, s.student_no, s.first_name, s.last_name, c.level
       FROM students s LEFT JOIN classes c ON c.id = s.current_class_id
       WHERE s.status = 'Active' ${classId ? 'AND s.current_class_id = ?' : ''}`,
      classId ? [classId] : []
    );
    const invoiceStmt = `INSERT IGNORE INTO fee_invoices
      (invoice_no, student_id, term_id, academic_year_id, fee_type_id, amount_due, due_date)
      VALUES (?, ?, ?, ?, ?, ?, NULL)`;
    for (const s of students) {
      let seq = 1;
      for (const ft of fees) {
        if (ft.level !== 'All' && ft.level !== s.level) continue;
        const no = await nextInvoiceNoInConn(conn, seq++);
        const [r] = await conn.query(invoiceStmt, [no, s.id, termId, academicYearId, ft.id, ft.amount]);
        created += r.affectedRows;
      }
    }
    await conn.commit();
    return created;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally { conn.release(); }
}

async function nextInvoiceNoInConn(conn, offset = 0) {
  const [r] = await conn.query('SELECT COALESCE(MAX(id), 0) AS maxId FROM fee_invoices');
  return `INV-${new Date().getFullYear()}-${String(Number(r[0].maxId) + 1 + offset).padStart(5, '0')}`;
}

async function recordPayment({ invoiceId, amount, method = 'Cash', referenceNo = '', paymentDate = null, receivedBy = null, note = '' }) {
  const invoice = await findInvoice(invoiceId);
  if (!invoice) throw new Error('Invoice not found.');
  const amt = Number(amount);
  if (Number.isNaN(amt) || amt <= 0) throw new Error('Payment amount must be greater than zero.');
  if (amt > Number(invoice.balance) + 0.01) throw new Error(`Amount exceeds outstanding balance (${Number(invoice.balance).toLocaleString('en-RW')} RWF).`);

  const receiptNo = await nextReceiptNo();
  const date = paymentDate || new Date().toISOString().slice(0, 10);
  await query(
    `INSERT INTO payments (receipt_no, invoice_id, student_id, amount, payment_date, method, reference_no, received_by, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [receiptNo, invoice.id, invoice.student_id, amt, date, method, referenceNo || null, receivedBy, note || null]
  );
  await refreshInvoiceStatus(invoice.id);
  await NotificationService.notifyFeePayment(
    { id: invoice.student_id, first_name: invoice.first_name, last_name: invoice.last_name },
    amt, receiptNo
  );
  return receiptNo;
}

async function refreshInvoiceStatus(invoiceId) {
  const [r] = await query(
    `SELECT fi.amount_due, COALESCE(SUM(p.amount),0) AS paid
     FROM fee_invoices fi LEFT JOIN payments p ON p.invoice_id = fi.id
     WHERE fi.id = ? GROUP BY fi.id`, [invoiceId]
  );
  if (!r[0]) return;
  const { amount_due, paid } = r[0];
  const status = paid >= amount_due ? 'Paid' : paid > 0 ? 'Partial' : 'Pending';
  await query('UPDATE fee_invoices SET status = ? WHERE id = ?', [status, invoiceId]);
}

async function listPayments({ studentId = '', search = '', from = '', to = '', parentUserId = null } = {}) {
  const where = [], params = [];
  if (studentId) { where.push('p.student_id = ?'); params.push(studentId); }
  if (parentUserId) {
    where.push('(s.parent_user_id = ? OR EXISTS (SELECT 1 FROM parent_students ps JOIN parents p ON p.id = ps.parent_id WHERE ps.student_id = s.id AND p.user_id = ?))');
    params.push(parentUserId, parentUserId);
  }
  if (from) { where.push('p.payment_date >= ?'); params.push(from); }
  if (to) { where.push('p.payment_date <= ?'); params.push(to); }
  if (search) {
    where.push('(p.receipt_no LIKE ? OR s.first_name LIKE ? OR s.last_name LIKE ? OR s.student_no LIKE ?)');
    const like = `%${escapeLike(search)}%`;
    params.push(like, like, like, like);
  }
  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [rows] = await query(
    `SELECT p.*, fi.invoice_no, ft.name AS fee_name, t.name AS term_name, ay.name AS year_name,
            s.student_no, s.first_name, s.last_name, c.name AS class_name, c.section,
            u.full_name AS received_by_name
     FROM payments p
     JOIN fee_invoices fi ON fi.id = p.invoice_id
     JOIN fee_types ft ON ft.id = fi.fee_type_id
     JOIN terms t ON t.id = fi.term_id
     JOIN academic_years ay ON ay.id = fi.academic_year_id
     JOIN students s ON s.id = p.student_id
     LEFT JOIN classes c ON c.id = s.current_class_id
     LEFT JOIN users u ON u.id = p.received_by
     ${clause} ORDER BY p.payment_date DESC, p.id DESC`, params
  );
  return rows;
}

async function getReceipt(id) {
  const [rows] = await query(
    `SELECT p.*, fi.invoice_no, ft.name AS fee_name, t.name AS term_name, ay.name AS year_name,
            s.student_no, s.first_name, s.last_name, c.name AS class_name, c.section,
            u.full_name AS received_by_name
     FROM payments p
     JOIN fee_invoices fi ON fi.id = p.invoice_id
     JOIN fee_types ft ON ft.id = fi.fee_type_id
     JOIN terms t ON t.id = fi.term_id
     JOIN academic_years ay ON ay.id = fi.academic_year_id
     JOIN students s ON s.id = p.student_id
     LEFT JOIN classes c ON c.id = s.current_class_id
     LEFT JOIN users u ON u.id = p.received_by
     WHERE p.id = ? LIMIT 1`, [id]
  );
  return rows[0] || null;
}

async function financialSummary({ yearId = '', termId = '' } = {}) {
  const where = [], params = [];
  if (yearId) { where.push('fi.academic_year_id = ?'); params.push(yearId); }
  if (termId) { where.push('fi.term_id = ?'); params.push(termId); }
  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [totals] = await query(
    `SELECT
       COALESCE(SUM(fi.amount_due), 0) AS billed,
       COALESCE(SUM(COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = fi.id), 0)), 0) AS collected,
       COALESCE(SUM(GREATEST(fi.amount_due - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = fi.id), 0), 0)), 0) AS outstanding,
       COUNT(*) AS invoice_count
     FROM fee_invoices fi ${clause}`, params
  );
  const [byMethod] = await query(
    `SELECT p.method, SUM(p.amount) AS total, COUNT(*) AS count
     FROM payments p JOIN fee_invoices fi ON fi.id = p.invoice_id ${clause}
     GROUP BY p.method ORDER BY total DESC`, params
  );
  const [monthly] = await query(
    `SELECT DATE_FORMAT(p.payment_date, '%Y-%m') AS ym, SUM(p.amount) AS total
     FROM payments p JOIN fee_invoices fi ON fi.id = p.invoice_id ${clause}
     GROUP BY ym ORDER BY ym`, params
  );
  return { ...totals[0], byMethod, monthly };
}

async function sendReminders(invoiceIds) {
  let sent = 0;
  for (const id of invoiceIds) {
    const inv = await findInvoice(id);
    if (!inv || Number(inv.balance) <= 0) continue;
    const date = new Date().toISOString().slice(0, 10);
    const results = await NotificationService.notifyParentsOfStudent(inv.student_id, {
      eventType: 'fee_reminder',
      title: 'Fee Payment Reminder',
      body: `SAINT ANDRÉ GITARAMA: Outstanding balance of ${Number(inv.balance).toLocaleString('en-RW')} RWF for ${inv.first_name} ${inv.last_name} (${inv.fee_name}, ${inv.invoice_no}). Please settle at your earliest convenience.`,
      dedupeKeyPrefix: `fee-reminder:${inv.id}:${date}`,
      metadata: { invoice_id: inv.id, balance: inv.balance, invoice_no: inv.invoice_no },
    });
    sent += results.length;
  }
  return sent;
}

module.exports = {
  listFeeTypes, createFeeType, updateFeeType, listInvoices, findInvoice,
  createInvoice, bulkGenerateInvoices, recordPayment, listPayments, getReceipt,
  financialSummary, sendReminders,
};
