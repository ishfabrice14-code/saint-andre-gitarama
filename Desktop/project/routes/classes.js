const express = require('express');
const router = express.Router();
const { isAuthenticated, requireRole } = require('../middleware/auth');
const c = require('../controllers/classController');

router.use(isAuthenticated, requireRole('super_admin', 'school_admin', 'admin', 'head_teacher', 'teacher'));

router.get('/', c.index);
router.post('/', c.createClass);
router.get('/:id', c.show);
router.post('/:id/edit', c.updateClass);
router.post('/:id/delete', c.deleteClass);
router.post('/:id/students', c.assignStudents);
router.post('/:id/subjects', c.assignSubject);
router.post('/:id/subjects/:subjectId/delete', c.removeSubject);

router.post('/years', c.createYear);
router.post('/years/:id/current', c.setCurrentYear);
router.post('/terms', c.createTerm);
router.post('/terms/:id/current', c.setCurrentTerm);
router.post('/subjects', c.createSubject);
router.post('/subjects/:id/edit', c.updateSubject);
router.post('/subjects/:id/delete', c.deleteSubject);

module.exports = router;
