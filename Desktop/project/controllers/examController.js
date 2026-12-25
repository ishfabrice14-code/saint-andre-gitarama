const Exam = require('../models/Exam');
const { setFlash } = require('../middleware/auth');
const { formatDate } = require('../models/helpers');

async function index(req, res, next) {
  try {
    const yearId = req.query.year_id || '';
    const termId = req.query.term_id || '';
    const [rows, lookups] = await Promise.all([Exam.listExams({ yearId, termId }), Exam.getLookups()]);
    res.render('exams/index', { title: 'Examinations & Tests', activeNav: 'exams', rows, lookups, filters: { year_id: yearId, term_id: termId }, formatDate });
  } catch (err) { next(err); }
}

async function show(req, res, next) {
  try {
    const exam = await Exam.findExam(req.params.id);
    if (!exam) return res.status(404).render('error', { title: 'Exam Not Found', code: 404, message: 'This examination does not exist.' });
    const lookups = await Exam.getLookups();
    const classId = req.query.class_id || '';
    const marks = classId ? await Exam.listMarks({ examId: exam.id, classId }) : [];
    const results = classId ? await Exam.getClassResults(exam.id, classId) : null;
    res.render('exams/show', { title: exam.name, activeNav: 'exams', exam, lookups, classId, marks, results, formatDate });
  } catch (err) { next(err); }
}

async function create(req, res, next) {
  try {
    const id = await Exam.createExam(req.body);
    setFlash(req, 'success', `${req.body.name} created.`);
    res.redirect(`/exams/${id}`);
  } catch (err) {
    setFlash(req, 'error', err.code === 'ER_DUP_ENTRY' ? 'An exam with this name already exists for the term.' : err.message);
    res.redirect('/exams');
  }
}

async function update(req, res, next) {
  try {
    await Exam.updateExam(req.params.id, req.body);
    setFlash(req, 'success', 'Examination updated.');
    res.redirect(`/exams/${req.params.id}`);
  } catch (err) { next(err); }
}

async function remove(req, res, next) {
  try {
    await Exam.deleteExam(req.params.id);
    setFlash(req, 'success', 'Examination deleted.');
    res.redirect('/exams');
  } catch (err) { next(err); }
}

async function saveMarks(req, res, next) {
  try {
    let entries = [];
    if (req.body.entries) {
      entries = typeof req.body.entries === 'string' ? JSON.parse(req.body.entries) : req.body.entries;
    }
    let saved = 0, notifications = 0;
    for (const e of entries) {
      if (!e.student_id || !e.subject_id || e.score === '' || e.score == null) continue;
      const out = await Exam.saveMark({
        examId: req.params.id, studentId: e.student_id, subjectId: e.subject_id,
        score: e.score, remark: e.remark || '', enteredBy: req.session.user.id,
        sender: req.session.user, notifyParents: req.body.notify_parents !== '0',
      });
      saved++;
      notifications += out.notifications.length;
    }
    setFlash(req, 'success', `Saved ${saved} mark(s). Parents notified (${notifications} notification(s)).`);
    res.redirect(`/exams/${req.params.id}${req.body.class_id ? '?class_id=' + encodeURIComponent(req.body.class_id) : ''}`);
  } catch (err) {
    setFlash(req, 'error', err.message);
    res.redirect(`/exams/${req.params.id}`);
  }
}

async function publish(req, res, next) {
  try {
    const out = await Exam.publishExam(req.params.id);
    if (!out) return res.redirect('/exams');
    setFlash(req, 'success', `${out.exam.name} published. ${out.marks} mark(s) processed, ${out.notifications} parent notification(s) sent.`);
    res.redirect(`/exams/${out.exam.id}`);
  } catch (err) { next(err); }
}

// Student & parent results view
async function myResults(req, res, next) {
  try {
    let studentId = req.query.student_id;
    if (req.session.user.role === 'student') {
      const [rows] = await require('../config/database').query('SELECT id FROM students WHERE user_id = ? LIMIT 1', [req.session.user.id]);
      studentId = rows[0]?.id;
    } else {
      const [allowed] = await require('../config/database').query(
        `SELECT s.id FROM students s WHERE s.parent_user_id = ?
         UNION SELECT ps.student_id FROM parent_students ps JOIN parents p ON p.id = ps.parent_id WHERE p.user_id = ?`,
        [req.session.user.id, req.session.user.id]
      );
      if (!allowed.some((r) => String(r.id) === String(studentId))) studentId = allowed[0]?.id;
    }
    const [results, children, student] = await Promise.all([
      studentId ? Exam.getStudentResults(studentId) : [],
      require('../config/database').query(
        `SELECT s.id, s.student_no, s.first_name, s.last_name, c.name AS class_name, c.section
         FROM students s LEFT JOIN classes c ON c.id = s.current_class_id
         WHERE s.parent_user_id = ? OR EXISTS (
           SELECT 1 FROM parent_students ps JOIN parents p ON p.id = ps.parent_id
           WHERE ps.student_id = s.id AND p.user_id = ?)`,
        [req.session.user.id, req.session.user.id]
      ).then((r) => r[0]),
      studentId ? require('../config/database').query('SELECT * FROM students WHERE id = ?', [studentId]).then((r) => r[0]) : null,
    ]);
    res.render('exams/my-results', { title: 'Academic Results', activeNav: 'results', results, children, student, studentId, formatDate });
  } catch (err) { next(err); }
}

module.exports = { index, show, create, update, remove, saveMarks, publish, myResults };
