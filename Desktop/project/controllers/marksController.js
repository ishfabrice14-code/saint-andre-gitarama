const { query } = require('../config/database');
const Exam = require('../models/Exam');
const Marks = require('../models/Marks');
const { setFlash } = require('../middleware/auth');

function backUrl(examId, classId, subjectId) {
  const p = new URLSearchParams();
  if (examId) p.set('exam_id', examId);
  if (classId) p.set('class_id', classId);
  if (subjectId) p.set('subject_id', subjectId);
  return '/marks' + (p.toString() ? '?' + p.toString() : '');
}

async function index(req, res, next) {
  try {
    const [assessments, lookups] = await Promise.all([Exam.listExams({}), Marks.getLookups()]);
    const examId = String(req.query.exam_id || assessments[0]?.id || '');
    const classId = String(req.query.class_id || lookups.classes.find((c) => c.student_count > 0)?.id || lookups.classes[0]?.id || '');
    const subjectId = String(req.query.subject_id || lookups.subjects[0]?.id || '');
    const exam = assessments.find((e) => String(e.id) === examId) || assessments[0] || null;
    const [students, existing] = exam && classId && subjectId
      ? await Promise.all([
        Marks.getClassStudents(classId),
        Marks.getExistingMarks(exam.id, classId, subjectId),
      ])
      : [[], new Map()];
    res.render('marks/index', {
      title: 'Marks & Assessments',
      activeNav: 'marks',
      assessments,
      lookups,
      selected: {
        exam_id: exam ? String(exam.id) : '',
        class_id: classId,
        subject_id: subjectId,
      },
      exam,
      students,
      existing,
      types: Marks.ASSESSMENT_TYPES,
    });
  } catch (err) { next(err); }
}

async function create(req, res, next) {
  try {
    const id = await Marks.createAssessment(req.body);
    setFlash(req, 'success', `${req.body.name.trim()} (${req.body.exam_type}) created. Now enter marks for every student.`);
    return res.redirect(backUrl(id, req.body.class_id, req.body.subject_id));
  } catch (err) {
    setFlash(req, 'error', err.code === 'ER_DUP_ENTRY'
      ? 'An assessment with this name already exists for the selected term.'
      : err.message);
    return res.redirect('/marks');
  }
}

function extractEntries(body) {
  if (body.entries) {
    const parsed = typeof body.entries === 'string' ? JSON.parse(body.entries) : body.entries;
    return Array.isArray(parsed) ? parsed : [];
  }
  // express.urlencoded({ extended: false }) keeps names like scores[12] flat.
  const scores = {}, remarks = {};
  Object.keys(body).forEach((key) => {
    const scoreMatch = key.match(/^scores\[(\d+)\]$/);
    if (scoreMatch) { scores[scoreMatch[1]] = body[key]; return; }
    const remarkMatch = key.match(/^remarks\[(\d+)\]$/);
    if (remarkMatch) remarks[remarkMatch[1]] = body[key];
  });
  if (body.scores && typeof body.scores === 'object') Object.assign(scores, body.scores);
  if (body.remarks && typeof body.remarks === 'object') Object.assign(remarks, body.remarks);
  return Object.keys(scores).map((studentId) => ({
    student_id: studentId,
    score: scores[studentId],
    remark: remarks[studentId] || '',
  }));
}

async function save(req, res, next) {
  const examId = req.body.exam_id;
  const classId = req.body.class_id || '';
  const subjectId = req.body.subject_id || '';
  try {
    const entries = extractEntries(req.body || {});
    if (!entries.length) {
      setFlash(req, 'error', 'No marks were entered.');
      return res.redirect(backUrl(examId, classId, subjectId));
    }
    const out = await Marks.saveBatch({
      examId, classId, subjectId, entries,
      user: req.session.user,
      notifyParents: req.body.notify_parents !== '0',
    });
    const msg = `Saved ${out.saved} mark(s) for ${out.exam.exam_type.toLowerCase()} "${out.exam.name}". `
      + `${out.notified} parent notification(s) sent with your name.`
      + (out.errors.length ? ` Issues: ${out.errors.slice(0, 3).join('; ')}` : '');
    setFlash(req, out.errors.length && !out.saved ? 'error' : 'success', msg);
    return res.redirect(backUrl(examId, classId, subjectId));
  } catch (err) {
    setFlash(req, 'error', err.message);
    return res.redirect(backUrl(examId, classId, subjectId));
  }
}

async function upload(req, res, next) {
  const examId = req.body.exam_id;
  const classId = req.body.class_id || '';
  const subjectId = req.body.subject_id || '';
  try {
    if (!req.file?.buffer) {
      setFlash(req, 'error', 'Please choose a CSV file containing student_no and score columns.');
      return res.redirect(backUrl(examId, classId, subjectId));
    }
    const parsed = Marks.parseCsv(req.file.buffer.toString('utf8'));
    if (!parsed.length) {
      setFlash(req, 'error', 'The CSV file has no mark rows.');
      return res.redirect(backUrl(examId, classId, subjectId));
    }
    const [students] = await query(
      classId
        ? "SELECT id, student_no FROM students WHERE current_class_id = ? AND status = 'Active'"
        : "SELECT id, student_no FROM students WHERE status = 'Active'",
      classId ? [classId] : []
    );
    const byNo = new Map(students.map((s) => [String(s.student_no).trim().toUpperCase(), s.id]));
    const byId = new Set(students.map((s) => Number(s.id)));
    const unresolved = [];
    const entries = [];
    for (const row of parsed) {
      const id = row.student_id ? Number(row.student_id) : byNo.get(String(row.student_no).trim().toUpperCase());
      if (!id || (byId.size && !byId.has(Number(id)))) {
        unresolved.push(row.student_no || row.student_id);
        continue;
      }
      entries.push({ student_id: id, student_no: row.student_no, score: row.score, remark: row.remark });
    }
    if (!entries.length) {
      setFlash(req, 'error', 'No students in the CSV matched the selected class. '
        + (unresolved.length ? `Unmatched: ${unresolved.slice(0, 5).join(', ')}` : ''));
      return res.redirect(backUrl(examId, classId, subjectId));
    }
    const out = await Marks.saveBatch({
      examId, classId, subjectId, entries,
      user: req.session.user,
      notifyParents: req.body.notify_parents !== '0',
    });
    const parts = [`Uploaded ${out.saved} mark(s) from CSV`, `${out.notified} parent notification(s) sent`];
    if (unresolved.length) parts.push(`${unresolved.length} row(s) skipped (unmatched student)`);
    if (out.errors.length) parts.push(out.errors.slice(0, 3).join('; '));
    setFlash(req, out.saved ? 'success' : 'error', parts.join('. ') + '.');
    return res.redirect(backUrl(examId, classId, subjectId));
  } catch (err) {
    setFlash(req, 'error', err.message);
    return res.redirect(backUrl(examId, classId, subjectId));
  }
}

async function template(req, res, next) {
  try {
    const classId = req.query.class_id || '';
    const students = classId ? await Marks.getClassStudents(classId) : [];
    const lines = ['student_no,score,remark'];
    if (students.length) {
      students.forEach((s) => lines.push(`${s.student_no},,`));
    } else {
      lines.push('SAG-2026-0001,85,Good work');
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="sag-marks-template.csv"');
    return res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
  } catch (err) { return next(err); }
}

module.exports = { index, create, save, upload, template };
