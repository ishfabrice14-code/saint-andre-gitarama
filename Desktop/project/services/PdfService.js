const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const SVGtoPDF = require('svg-to-pdfkit');

const NAVY = '#0B1F3A';
const GOLD = '#C9A227';
const MUTED = '#64748B';
const IMAGE_DIR = path.join(__dirname, '../public/images');
let LOGO = path.join(IMAGE_DIR, 'logo.svg');

function setLogoFile(filename) {
  const safe = path.basename(String(filename || ''));
  LOGO = safe ? path.join(IMAGE_DIR, safe) : path.join(IMAGE_DIR, 'logo.svg');
}

// Keep PDF branding in sync with the logo uploaded in /school after a restart.
require('../models/School').getSettings()
  .then((settings) => setLogoFile(settings.logo))
  .catch(() => {});

function baseDoc(res, filename) {
  const doc = new PDFDocument({ size: 'A4', margin: 42, bufferPages: true, info: { Title: filename, Author: 'SAINT ANDRÉ GITARAMA' } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  doc.pipe(res);
  return doc;
}

function drawBrand(doc) {
  if (fs.existsSync(LOGO)) {
    try {
      if (path.extname(LOGO).toLowerCase() === '.svg') {
        SVGtoPDF(doc, fs.readFileSync(LOGO, 'utf8'), 42, 36, { width: 62, height: 62 });
      } else {
        doc.image(LOGO, 42, 36, { width: 62, height: 62 });
      }
    } catch { /* fallback to text crest below */ }
  }
  doc.save().fillColor(NAVY).font('Helvetica-Bold').fontSize(17)
    .text('SAINT ANDRÉ GITARAMA', 116, 38, { continued: false });
  doc.font('Helvetica').fontSize(9).fillColor(MUTED)
    .text('SMART SCHOOL MANAGEMENT & PARENT NOTIFICATION SYSTEM', 116, 59);
  doc.fontSize(8.5).text('Gitarama, Rwanda  |  info@saintandre.rw', 116, 72);
  doc.moveTo(42, 106).lineTo(553, 106).lineWidth(2).strokeColor(GOLD).stroke();
  doc.restore();
}

function line(doc, label, value, x, y, width = 230) {
  doc.save()
    .font('Helvetica-Bold').fontSize(9).fillColor(MUTED).text(label, x, y, { width, continued: false })
    .font('Helvetica').fontSize(10).fillColor(NAVY).text(String(value ?? '—'), x, y + 12, { width });
  doc.restore();
}

function generateReportCardPdf(res, { card, details }) {
  const filename = `Report-${card.student_no}-${card.year_name}-${card.term_name}.pdf`.replace(/[^a-zA-Z0-9._-]/g, '-');
  const doc = baseDoc(res, filename);
  drawBrand(doc);

  doc.save().fillColor(NAVY).font('Helvetica-Bold').fontSize(14)
    .text('ACADEMIC TERM REPORT CARD', 42, 118, { align: 'center' });
  doc.font('Helvetica').fontSize(10).fillColor(MUTED)
    .text(`${card.year_name}  •  ${card.term_name}`, 42, 138, { align: 'center' });
  doc.restore();

  // Student info grid
  const top = 164;
  line(doc, 'STUDENT FULL NAME', `${card.first_name} ${card.last_name}`, 42, top, 230);
  line(doc, 'STUDENT ID', card.student_no, 292, top, 230);
  line(doc, 'CLASS', `${card.class_name} ${card.section} (${card.level})`, 42, top + 36, 230);
  line(doc, 'GENDER', card.gender, 292, top + 36, 230);
  line(doc, 'ACADEMIC YEAR', card.year_name, 42, top + 72, 230);
  line(doc, 'TERM', card.term_name, 292, top + 72, 230);

  // Subjects table
  let y = top + 116;
  doc.save().rect(42, y, 511, 24).fill(NAVY).restore();
  doc.save().fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9);
  doc.text('SUBJECT', 50, y + 7, { width: 185 });
  doc.text('MARKS', 245, y + 7, { width: 60, align: 'center' });
  doc.text('MAX', 310, y + 7, { width: 50, align: 'center' });
  doc.text('%', 370, y + 7, { width: 45, align: 'center' });
  doc.text('GRADE', 425, y + 7, { width: 50, align: 'center' });
  doc.text('REMARK', 480, y + 7, { width: 65, align: 'center' });
  doc.restore();
  y += 24;

  details.forEach((d, idx) => {
    if (idx % 2 === 0) { doc.save().rect(42, y, 511, 22).fill('#F8FAFC').restore(); }
    doc.save().fontSize(9).fillColor(NAVY)
      .font('Helvetica-Bold').text(d.subject_name, 50, y + 6, { width: 185 })
      .font('Helvetica').text(String(d.score), 245, y + 6, { width: 60, align: 'center' })
      .text(String(d.max_score), 310, y + 6, { width: 50, align: 'center' })
      .text(`${Number(d.percentage || (d.max_score ? (d.score / d.max_score) * 100 : 0)).toFixed(1)}%`, 370, y + 6, { width: 45, align: 'center' })
      .font('Helvetica-Bold').text(d.grade, 425, y + 6, { width: 50, align: 'center' })
      .font('Helvetica').fontSize(7.5).fillColor(MUTED).text(d.teacher_comment || '', 480, y + 6, { width: 65, align: 'center', height: 20, ellipsis: true });
    doc.restore();
    y += 22;
    if (y > 640) { doc.addPage(); drawBrand(doc); y = 120; }
  });

  y += 12;
  doc.save().rect(42, y, 511, 58).fill('#F1F5F9').restore();
  doc.save().font('Helvetica-Bold').fontSize(10).fillColor(NAVY)
    .text('TOTAL & PERFORMANCE SUMMARY', 52, y + 8)
    .font('Helvetica').fontSize(9.5)
    .text(`Total Marks: ${Number(card.total_marks).toFixed(1)} / ${Number(card.max_marks).toFixed(1)}`, 52, y + 25)
    .text(`Average: ${Number(card.average).toFixed(1)}   •   Percentage: ${Number(card.percentage).toFixed(1)}%   •   Overall Grade: ${card.grade}`, 52, y + 39)
    .text(`Class Position: ${card.class_position || '—'} of ${card.class_size}`, 330, y + 25)
    .text(`Promotion: ${card.promotion_status}`, 330, y + 39);
  doc.restore();
  y += 72;

  doc.save().font('Helvetica-Bold').fontSize(10).fillColor(NAVY).text('ATTENDANCE SUMMARY', 42, y);
  doc.font('Helvetica').fontSize(9).fillColor(MUTED)
    .text(`Present: ${card.attendance_present}   |   Absent: ${card.attendance_absent}   |   Late: ${card.attendance_late}   |   Attendance Rate: ${Number(card.attendance_rate).toFixed(1)}%`, 42, y + 15);
  doc.restore();
  y += 44;

  const commentBox = (title, text, yy) => {
    doc.save().font('Helvetica-Bold').fontSize(9.5).fillColor(NAVY).text(title, 42, yy);
    doc.rect(42, yy + 15, 511, 48).lineWidth(0.8).strokeColor('#CBD5E1').stroke();
    doc.font('Helvetica').fontSize(9).fillColor('#334155').text(text || '—', 50, yy + 22, { width: 495, height: 36, ellipsis: true });
    doc.restore();
  };
  commentBox('CLASS TEACHER COMMENTS', card.class_teacher_comment, y);
  y += 76;
  commentBox('HEAD TEACHER COMMENTS', card.head_teacher_comment, y);
  y += 82;

  doc.save().font('Helvetica-Bold').fontSize(9).fillColor(NAVY).text('OVERALL PERFORMANCE', 42, y);
  doc.font('Helvetica').fontSize(9).fillColor('#334155')
    .text(Number(card.percentage) >= 50 ? 'Passed — ' + card.promotion_status : 'Requires improvement — ' + card.promotion_status, 42, y + 14);
  doc.restore();

  doc.moveTo(42, 785).lineTo(553, 785).lineWidth(0.8).strokeColor('#CBD5E1').stroke();
  doc.save().font('Helvetica').fontSize(7.5).fillColor(MUTED)
    .text(`Generated by SAINT ANDRÉ GITARAMA Smart School Management System  •  Published: ${card.published_at ? new Date(card.published_at).toLocaleString('en-GB') : 'Draft'}`, 42, 792, { align: 'center' });
  doc.restore();

  doc.end();
}

function generateReceiptPdf(res, data) {
  const filename = `Receipt-${data.receipt_no}.pdf`.replace(/[^a-zA-Z0-9._-]/g, '-');
  const doc = baseDoc(res, filename);
  drawBrand(doc);

  doc.save().fillColor(NAVY).font('Helvetica-Bold').fontSize(16)
    .text('OFFICIAL PAYMENT RECEIPT', 42, 126, { align: 'center' });
  doc.font('Helvetica').fontSize(10).fillColor(MUTED)
    .text(`Receipt No: ${data.receipt_no}`, 42, 150, { align: 'center' });
  doc.restore();

  const y = 190;
  line(doc, 'STUDENT NAME', `${data.first_name} ${data.last_name}`, 42, y, 230);
  line(doc, 'STUDENT ID', data.student_no, 292, y, 230);
  line(doc, 'CLASS', `${data.class_name || '—'} ${data.section || ''}`, 42, y + 36, 230);
  line(doc, 'PAYMENT DATE', new Date(data.payment_date).toLocaleDateString('en-GB'), 292, y + 36, 230);
  line(doc, 'INVOICE NO.', data.invoice_no, 42, y + 72, 230);
  line(doc, 'PAYMENT METHOD', data.method, 292, y + 72, 230);
  line(doc, 'FEE TYPE', data.fee_name, 42, y + 108, 230);
  line(doc, 'REFERENCE NO.', data.reference_no || '—', 292, y + 108, 230);

  doc.save().rect(42, y + 158, 511, 50).fill(NAVY).restore();
  doc.save().fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(13)
    .text('AMOUNT PAID:', 56, y + 174)
    .text(`${Number(data.amount).toLocaleString('en-RW', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} RWF`, 300, y + 174, { width: 240, align: 'right' });
  doc.restore();

  doc.save().font('Helvetica-Bold').fontSize(9.5).fillColor(NAVY)
    .text('This is a computer-generated receipt from SAINT ANDRÉ GITARAMA.', 42, y + 232)
    .font('Helvetica').fontSize(8.5).fillColor(MUTED)
    .text(`Received by: ${data.received_by_name || 'School Accountant'}   •   ${cardFooter()}`, 42, y + 250);
  doc.restore();
  doc.end();
}

function cardFooter() {
  return 'Gitarama, Rwanda';
}

module.exports = { PDFDocument, setLogoFile, drawBrand, generateReportCardPdf, generateReceiptPdf };
