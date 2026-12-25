const { body } = require('express-validator');
const ClassModel = require('../models/ClassModel');
const { handleValidation } = require('../middleware/validate');
const { setFlash } = require('../middleware/auth');
const { formatDate } = require('../models/helpers');

async function index(req, res, next) {
  try {
    const yearId = req.query.year_id || '';
    const level = req.query.level || '';
    const search = String(req.query.search || '').trim();
    const lookups = await ClassModel.getLookups();
    const rows = await ClassModel.listClasses({ yearId, level, search });
    const terms = await ClassModel.listTerms();
    const subjects = await ClassModel.listSubjects();
    res.render('classes/index', {
      title: 'Classes & Subjects', activeNav: 'classes', rows, lookups, terms, subjects,
      filters: { year_id: yearId, level, search }, formatDate,
    });
  } catch (err) { next(err); }
}

async function show(req, res, next) {
  try {
    const cls = await ClassModel.findClassById(req.params.id);
    if (!cls) return res.status(404).render('error', { title: 'Class Not Found', code: 404, message: 'This class does not exist.' });
    const [students, subjects, lookups] = await Promise.all([
      ClassModel.getClassStudents(cls.id),
      ClassModel.getClassSubjects(cls.id, cls.academic_year_id),
      ClassModel.getLookups(),
    ]);
    res.render('classes/show', {
      title: `${cls.name} ${cls.section}`, activeNav: 'classes', cls, students, subjects, lookups, formatDate,
    });
  } catch (err) { next(err); }
}

async function createClass(req, res, next) {
  try {
    const id = await ClassModel.createClass(req.body);
    setFlash(req, 'success', 'Class created successfully.');
    res.redirect(`/classes/${id}`);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      setFlash(req, 'error', 'A class with that name, section and academic year already exists.');
      return res.redirect('/classes');
    }
    next(err);
  }
}

async function updateClass(req, res, next) {
  try {
    await ClassModel.updateClass(req.params.id, req.body);
    setFlash(req, 'success', 'Class details updated.');
    res.redirect(`/classes/${req.params.id}`);
  } catch (err) { next(err); }
}

async function deleteClass(req, res, next) {
  try {
    await ClassModel.deleteClass(req.params.id);
    setFlash(req, 'success', 'Class deleted.');
    res.redirect('/classes');
  } catch (err) {
    if (err.code === 'ER_ROW_IS_REFERENCED_2') {
      setFlash(req, 'error', 'Cannot delete a class with students, marks or invoices linked to it.');
      return res.redirect('/classes');
    }
    next(err);
  }
}

async function assignStudents(req, res, next) {
  try {
    const cls = await ClassModel.findClassById(req.params.id);
    if (!cls) return res.redirect('/classes');
    const ids = Array.isArray(req.body.student_ids) ? req.body.student_ids
      : req.body.student_ids ? [req.body.student_ids] : [];
    await ClassModel.assignStudents(cls.id, ids, cls.academic_year_id);
    setFlash(req, 'success', `${ids.length} student(s) assigned to ${cls.name} ${cls.section}.`);
    res.redirect(`/classes/${cls.id}`);
  } catch (err) { next(err); }
}

async function assignSubject(req, res, next) {
  try {
    const cls = await ClassModel.findClassById(req.params.id);
    if (!cls) return res.redirect('/classes');
    await ClassModel.assignSubject(cls.id, req.body.subject_id, req.body.teacher_id, cls.academic_year_id);
    setFlash(req, 'success', 'Subject assignment saved.');
    res.redirect(`/classes/${cls.id}`);
  } catch (err) { next(err); }
}

async function removeSubject(req, res, next) {
  try {
    const cls = await ClassModel.findClassById(req.params.id);
    await ClassModel.removeClassSubject(req.params.subjectId);
    setFlash(req, 'success', 'Subject removed from class.');
    res.redirect(`/classes/${cls?.id || ''}`);
  } catch (err) { next(err); }
}

// Academic years & terms
async function createYear(req, res, next) {
  try {
    await ClassModel.createYear(req.body);
    setFlash(req, 'success', 'Academic year created.');
    res.redirect('/classes#calendar');
  } catch (err) {
    setFlash(req, 'error', 'Could not create academic year (check name uniqueness and dates).');
    res.redirect('/classes#calendar');
  }
}

async function setCurrentYear(req, res, next) {
  try {
    await ClassModel.setCurrentYear(req.params.id);
    setFlash(req, 'success', 'Current academic year updated.');
    res.redirect('/classes#calendar');
  } catch (err) { next(err); }
}

async function createTerm(req, res, next) {
  try {
    await ClassModel.createTerm(req.body);
    setFlash(req, 'success', 'Term created.');
    res.redirect('/classes#calendar');
  } catch (err) {
    setFlash(req, 'error', 'Could not create term (check duplicate name for the year).');
    res.redirect('/classes#calendar');
  }
}

async function setCurrentTerm(req, res, next) {
  try {
    await ClassModel.setCurrentTerm(req.params.id);
    setFlash(req, 'success', 'Current term updated.');
    res.redirect('/classes#calendar');
  } catch (err) { next(err); }
}

// Subjects
const validateSubject = [
  body('code').trim().notEmpty().withMessage('Subject code is required.').isLength({ max: 20 }),
  body('name').trim().notEmpty().withMessage('Subject name is required.').isLength({ max: 100 }),
];

async function createSubject(req, res, next) {
  try {
    await ClassModel.createSubject(req.body);
    setFlash(req, 'success', 'Subject created.');
    res.redirect('/classes#subjects');
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') setFlash(req, 'error', 'Subject code already exists.');
    else next(err);
    res.redirect('/classes#subjects');
  }
}

async function updateSubject(req, res, next) {
  try {
    await ClassModel.updateSubject(req.params.id, req.body);
    setFlash(req, 'success', 'Subject updated.');
    res.redirect('/classes#subjects');
  } catch (err) { next(err); }
}

async function deleteSubject(req, res, next) {
  try {
    await ClassModel.deleteSubject(req.params.id);
    setFlash(req, 'success', 'Subject deleted.');
    res.redirect('/classes#subjects');
  } catch (err) {
    setFlash(req, 'error', 'Subject is in use and cannot be deleted.');
    res.redirect('/classes#subjects');
  }
}

async function apiList(req, res, next) {
  try {
    const rows = await ClassModel.listClasses({ yearId: req.query.year_id || '' });
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

module.exports = {
  index, show, createClass, updateClass, deleteClass, assignStudents, assignSubject, removeSubject,
  createYear, setCurrentYear, createTerm, setCurrentTerm,
  createSubject: [validateSubject, handleValidation, createSubject],
  updateSubject: [validateSubject, handleValidation, updateSubject],
  deleteSubject, apiList,
};
