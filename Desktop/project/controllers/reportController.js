const ReportCard = require('../models/ReportCard');
const ClassModel = require('../models/ClassModel');
const PdfService = require('../services/PdfService');
const { setFlash } = require('../middleware/auth');

function defaultPeriods() {
  return { currentYear: null, currentTerm: null };
}

async function index(req, res, next) {
  try {
    const user = req.session.user;
    let studentId = req.query.student_id || '';
    const lookups = await ClassModel.getLookups();
    const [years, terms, classes] = await Promise.all([
      ClassModel.listYears(), ClassModel.listTerms(), ClassModel.listClasses(),
    ]);
    const filters = {
      academicYearId: req.query.academic_year_id || String(lookups.years.find(y => y.is_current)?.id || ''),
      termId: req.query.term_id || String(lookups.terms.find(t => t.is_current)?.id || ''),
      classId: req.query.class_id || '', studentId,
    };

    if (user.role === 'parent' || user.role === 'student') {
      const Communication = require('../models/Communication');
      const children = user.role === 'parent' ? await Communication.getChildrenOfParent(user.id) : [];
      if (user.role === 'student') {
        const [s] = await require('../config/database').query('SELECT id FROM students WHERE user_id = ? LIMIT 1', [user.id]);
        studentId = String(s[0]?.id || '');
      } else if (!children.some((c) => String(c.id) === String(studentId))) {
        studentId = String(children[0]?.id || '');
      }
      const cards = studentId ? await ReportCard.getStudentCards(studentId) : [];
      return res.render('reports/parent', {
        title: 'Report Cards', activeNav: 'reports', cards, children, studentId, canGenerate: false, filters, lookups,
      });
    }

    const rows = await ReportCard.listReports({
      academicYearId: filters.academicYearId, termId: filters.termId,
      classId: filters.classId, studentId: filters.studentId,
      search: String(req.query.search || '').trim(),
    });
    res.render('reports/index', {
      title: 'Automatic Term Reports', activeNav: 'reports', rows, years, terms, classes, filters,
    });
  } catch (err) { next(err); }
}

async function generate(req, res, next) {
  try {
    const { academic_year_id, term_id, class_id, class_teacher_comment, head_teacher_comment, publish } = req.body;
    const out = await ReportCard.generateForClass({
      academicYearId: academic_year_id, termId: term_id, classId: class_id,
      classTeacherComment: class_teacher_comment || '', headTeacherComment: head_teacher_comment || '',
      publish: publish === '1',
    });
    setFlash(req, 'success', `Generated ${out.generated} report card(s)${publish === '1' ? ` and sent ${out.published} parent notification(s)` : ''}.`);
    res.redirect('/reports');
  } catch (err) { next(err); }
}

async function publish(req, res, next) {
  try {
    if (req.params.id) {
      await ReportCard.publishReport(req.params.id);
      setFlash(req, 'success', 'Report card published and parent notified.');
    } else {
      const count = await ReportCard.publishForTerm(req.body.academic_year_id, req.body.term_id);
      setFlash(req, 'success', `Published ${count} report card(s) and notified parents.`);
    }
    res.redirect('/reports');
  } catch (err) { next(err); }
}

async function downloadPdf(req, res, next) {
  try {
    const report = await ReportCard.getReportWithDetails(req.params.id);
    if (!report) return res.status(404).send('Report card not found.');
    // Authorization: parents/students only for their own children
    if (['parent', 'student'].includes(req.session.user.role)) {
      const Communication = require('../models/Communication');
      const own = req.session.user.role === 'parent'
        ? (await Communication.getChildrenOfParent(req.session.user.id)).some((c) => String(c.id) === String(report.card.student_id))
        : String(report.card.student_id) === String((await require('../config/database').query('SELECT id FROM students WHERE user_id = ?', [req.session.user.id]))[0][0]?.id);
      if (!own) return res.status(403).send('Access denied.');
      if (!report.card.published_at) return res.status(403).send('Report not yet published.');
    }
    PdfService.generateReportCardPdf(res, report);
  } catch (err) { next(err); }
}

async function view(req, res, next) {
  try {
    const report = await ReportCard.getReportWithDetails(req.params.id);
    if (!report) return res.status(404).render('error', { title: 'Not Found', code: 404, message: 'Report card not found.' });
    if (['parent', 'student'].includes(req.session.user.role)) {
      if (!report.card.published_at) return res.status(403).render('error', { title: 'Access Denied', code: 403, message: 'This report has not been published yet.' });
    }
    res.render('reports/card', { title: `Report — ${report.card.first_name} ${report.card.last_name}`, activeNav: 'reports', ...report });
  } catch (err) { next(err); }
}

module.exports = { index, generate, publish, downloadPdf, view };
