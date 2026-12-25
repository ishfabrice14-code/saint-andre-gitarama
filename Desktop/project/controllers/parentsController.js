const Parent = require('../models/Parent');
const { setFlash } = require('../middleware/auth');
const { formatDate } = require('../models/helpers');

async function index(req, res, next) {
  try {
    const search = String(req.query.search || '').trim();
    const [{ rows, paging }, students] = await Promise.all([
      Parent.listParents({ search, page: req.query.page || 1 }),
      Parent.listLinkableStudents(),
    ]);
    res.render('parents/index', {
      title: 'Parents Directory', activeNav: 'parents',
      rows, paging, students, search, formatDate,
    });
  } catch (err) { next(err); }
}

async function link(req, res, next) {
  try {
    await Parent.linkStudent(req.body.parent_user_id, req.body.student_id, req.body.relationship || 'Parent');
    setFlash(req, 'success', 'Student linked to parent account.');
    res.redirect('/parents');
  } catch (err) {
    setFlash(req, 'error', err.message);
    res.redirect('/parents');
  }
}

async function unlink(req, res, next) {
  try {
    await Parent.unlinkStudent(req.params.userId, req.params.studentId);
    setFlash(req, 'success', 'Student unlinked from parent account.');
    res.redirect('/parents');
  } catch (err) { next(err); }
}

module.exports = { index, link, unlink };
