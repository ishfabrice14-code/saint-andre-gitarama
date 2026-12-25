const { query } = require('../config/database');
const { calculateGrade, escapeLike } = require('./helpers');
const NotificationService = require('../services/NotificationService');

async function listExams({ yearId = '', termId = '' } = {}) {
  const where = [], params = [];
  if (yearId) { where.push('e.academic_year_id = ?'); params.push(yearId); }
  if (termId) { where.push('e.term_id = ?'); params.push(termId); }
  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [rows] = await query(
    `SELECT e.*, t.name AS term_name, ay.name AS year_name,
            (SELECT COUNT(*) FROM marks m WHERE m.exam_id = e.id) AS marks_count
     FROM exams e
     JOIN terms t ON t.id = e.term_id
     JOIN academic_years ay ON ay.id = e.academic_year_id
     ${clause}
     ORDER BY ay.id DESC, FIELD(t.name,'Term 1','Term 2','Term 3'), e.start_date DESC, e.id DESC`,
    params
  );
  return rows;
}

async function findExam(id) {
  const [rows] = await query(
    `SELECT e.*, t.name AS term_name, ay.name AS year_name
     FROM exams e JOIN terms t ON t.id = e.term_id JOIN academic_years ay ON ay.id = e.academic_year_id
     WHERE e.id = ? LIMIT 1`, [id]
  );
  return rows[0] || null;
}

async function createExam(data) {
  const [r] = await query(
    `INSERT INTO exams (name, exam_type, term_id, academic_year_id, start_date, end_date, max_marks, is_published)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [data.name, data.exam_type || 'Examination', data.term_id, data.academic_year_id,
     data.start_date || null, data.end_date || null, Number(data.max_marks) || 100, 0]
  );
  return r.insertId;
}

async function updateExam(id, data) {
  const [r] = await query(
    `UPDATE exams SET name = ?, exam_type = ?, start_date = ?, end_date = ?, max_marks = ? WHERE id = ?`,
    [data.name, data.exam_type || 'Examination', data.start_date || null, data.end_date || null,
     Number(data.max_marks) || 100, id]
  );
  return r.affectedRows > 0;
}

async function deleteExam(id) {
  const [r] = await query('DELETE FROM exams WHERE id = ?', [id]);
  return r.affectedRows > 0;
}

async function publishExam(id) {
  const exam = await findExam(id);
  if (!exam) return null;
  await query('UPDATE exams SET is_published = 1 WHERE id = ?', [id]);
  const [marks] = await query(
    `SELECT m.*, s.first_name, s.last_name, sub.name AS subject_name
     FROM marks m JOIN students s ON s.id = m.student_id JOIN subjects sub ON sub.id = m.subject_id
     WHERE m.exam_id = ?`, [id]
  );
  let notifications = 0;
  for (const m of marks) {
    const student = { id: m.student_id, first_name: m.first_name, last_name: m.last_name };
    const sent = await NotificationService.notifyParentsOfStudent(m.student_id, {
      eventType: 'marks_published',
      title: `New ${exam.exam_type.toLowerCase()} results published`,
      body: `New examination result available for your child (${student.first_name} ${student.last_name}) — ${exam.name}, ${m.subject_name}: ${m.score}/${m.max_score}.`,
      dedupeKeyPrefix: `marks:${exam.id}:${m.subject_id}`,
      metadata: { exam_id: exam.id, exam_name: exam.name, subject_name: m.subject_name, score: m.score, max_score: m.max_score },
    });
    notifications += sent.length;
  }
  return { exam, marks: marks.length, notifications };
}

async function saveMark({ examId, studentId, subjectId, score, remark = '', enteredBy = null, sender = null, notifyParents = true }) {
  const exam = await findExam(examId);
  if (!exam) throw new Error('Exam not found.');
  const [students] = await query('SELECT * FROM students WHERE id = ? LIMIT 1', [studentId]);
  if (!students[0]) throw new Error('Student not found.');
  const [subjects] = await query('SELECT * FROM subjects WHERE id = ? LIMIT 1', [subjectId]);
  if (!subjects[0]) throw new Error('Subject not found.');
  const maxScore = Number(exam.max_marks) || 100;
  const num = Number(score);
  if (Number.isNaN(num) || num < 0 || num > maxScore) throw new Error(`Score must be between 0 and ${maxScore}.`);
  const gradeInfo = calculateGrade(num, maxScore);
  const [existing] = await query(
    'SELECT score, remark FROM marks WHERE exam_id = ? AND student_id = ? AND subject_id = ? LIMIT 1',
    [examId, studentId, subjectId]
  );
  const previous = existing[0] || null;
  const changed = !previous || Number(previous.score) !== num || (previous.remark || '') !== (remark || '');
  await query(
    `INSERT INTO marks (exam_id, student_id, subject_id, class_id, score, max_score, grade, remark, entered_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE score = VALUES(score), max_score = VALUES(max_score), grade = VALUES(grade),
       remark = VALUES(remark), entered_by = VALUES(entered_by)`,
    [examId, studentId, subjectId, students[0].current_class_id, num, maxScore, gradeInfo.grade, remark || null, enteredBy]
  );

  let notifications = [];
  if (notifyParents && changed) {
    notifications = await NotificationService.notifyMarksEntered({
      student: students[0], exam, subject: subjects[0],
      score: num, maxScore, grade: gradeInfo.grade, teacher: sender,
    });
  }
  return {
    score: num, maxScore, grade: gradeInfo.grade, changed,
    student: students[0], subject: subjects[0], exam, notifications,
  };
}

async function listMarks({ examId, classId = '', subjectId = '', studentId = '' } = {}) {
  const where = ['m.exam_id = ?'], params = [examId];
  if (classId) { where.push('m.class_id = ?'); params.push(classId); }
  if (subjectId) { where.push('m.subject_id = ?'); params.push(subjectId); }
  if (studentId) { where.push('m.student_id = ?'); params.push(studentId); }
  const [rows] = await query(
    `SELECT m.*, s.student_no, s.first_name, s.last_name, sub.name AS subject_name, sub.code,
            c.name AS class_name, c.section, u.full_name AS entered_by_name
     FROM marks m
     JOIN students s ON s.id = m.student_id
     JOIN subjects sub ON sub.id = m.subject_id
     LEFT JOIN classes c ON c.id = m.class_id
     LEFT JOIN users u ON u.id = m.entered_by
     WHERE ${where.join(' AND ')}
     ORDER BY c.name, s.last_name, s.first_name, sub.name`,
    params
  );
  return rows;
}

async function getClassResults(examId, classId) {
  const exam = await findExam(examId);
  const [students] = await query(
    `SELECT s.id, s.student_no, s.first_name, s.last_name FROM students s
     WHERE s.current_class_id = ? AND s.status = 'Active' ORDER BY s.last_name, s.first_name`,
    [classId]
  );
  const marks = await listMarks({ examId, classId });
  const rowMap = new Map();
  for (const s of students) {
    const sm = marks.filter((m) => Number(m.student_id) === Number(s.id));
    const total = sm.reduce((a, m) => a + Number(m.score), 0);
    const max = sm.reduce((a, m) => a + Number(m.max_score), 0);
    const pct = max > 0 ? (total / max) * 100 : 0;
    rowMap.set(s.id, { ...s, marks: sm, total, max, average: max ? total / sm.length : 0, percentage: pct, grade: calculateGrade(pct, 100).grade, position: null });
  }
  const ranked = [...rowMap.values()].sort((a, b) => b.percentage - a.percentage);
  ranked.forEach((r, i) => { r.position = i + 1; });
  return { exam, results: ranked, classSize: ranked.length };
}

async function getStudentResults(studentId) {
  const [rows] = await query(
    `SELECT m.*, sub.name AS subject_name, sub.code, e.name AS exam_name, e.exam_type,
            e.is_published, e.start_date, t.name AS term_name, ay.name AS year_name
     FROM marks m
     JOIN subjects sub ON sub.id = m.subject_id
     JOIN exams e ON e.id = m.exam_id
     JOIN terms t ON t.id = e.term_id
     JOIN academic_years ay ON ay.id = e.academic_year_id
     WHERE m.student_id = ? AND e.is_published = 1
     ORDER BY ay.id DESC, FIELD(t.name,'Term 1','Term 2','Term 3'), e.id, sub.name`,
    [studentId]
  );
  const groups = new Map();
  for (const r of rows) {
    const key = `${r.exam_id}`;
    if (!groups.has(key)) {
      groups.set(key, {
        exam_id: r.exam_id, exam_name: r.exam_name, exam_type: r.exam_type,
        term_name: r.term_name, year_name: r.year_name, start_date: r.start_date,
        marks: [], total: 0, max: 0,
      });
    }
    const g = groups.get(key);
    g.marks.push(r);
    g.total += Number(r.score);
    g.max += Number(r.max_score);
  }
  const results = [...groups.values()].map((g) => ({
    ...g,
    percentage: g.max > 0 ? (g.total / g.max) * 100 : 0,
    average: g.marks.length ? g.total / g.marks.length : 0,
    grade: calculateGrade(g.max > 0 ? (g.total / g.max) * 100 : 0, 100).grade,
  }));
  return results;
}

async function getLookups() {
  const [years] = await query('SELECT * FROM academic_years ORDER BY name DESC');
  const [terms] = await query('SELECT * FROM terms ORDER BY academic_year_id DESC');
  const [classes] = await query('SELECT * FROM classes ORDER BY name');
  const [subjects] = await query('SELECT * FROM subjects WHERE is_active = 1 ORDER BY name');
  const [students] = await query("SELECT id, student_no, first_name, last_name, current_class_id FROM students WHERE status = 'Active' ORDER BY student_no");
  return { years, terms, classes, subjects, students };
}

async function searchStudents(term) {
  const like = `%${escapeLike(term)}%`;
  const [rows] = await query(
    `SELECT id, student_no, first_name, last_name, current_class_id FROM students
     WHERE student_no LIKE ? OR first_name LIKE ? OR last_name LIKE ? LIMIT 40`,
    [like, like, like]
  );
  return rows;
}

module.exports = {
  listExams, findExam, createExam, updateExam, deleteExam, publishExam,
  saveMark, listMarks, getClassResults, getStudentResults, getLookups, searchStudents,
};
