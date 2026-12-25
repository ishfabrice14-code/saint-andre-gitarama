const { query } = require('../config/database');
const Exam = require('./Exam');
const { calculateGrade } = require('./helpers');

const ASSESSMENT_TYPES = ['Examination', 'Assessment', 'Exercise', 'Test'];

async function getLookups() {
  const base = await Exam.getLookups();
  const [years, terms, classes] = await Promise.all([
    query('SELECT * FROM academic_years ORDER BY is_current DESC, id DESC'),
    query('SELECT * FROM terms ORDER BY is_current DESC, id DESC'),
    query(
      `SELECT c.*, (SELECT COUNT(*) FROM students s WHERE s.current_class_id = c.id AND s.status = 'Active') AS student_count
       FROM classes c ORDER BY c.name, c.section`
    ),
  ]);
  return { ...base, years: years[0], terms: terms[0], classes: classes[0] };
}

async function getClassStudents(classId) {
  const [rows] = await query(
    `SELECT s.id, s.student_no, s.first_name, s.last_name, s.current_class_id
     FROM students s
     WHERE s.current_class_id = ? AND s.status = 'Active'
     ORDER BY s.last_name, s.first_name`,
    [classId]
  );
  return rows;
}

async function getExistingMarks(examId, classId, subjectId) {
  const [rows] = await query(
    `SELECT student_id, score, max_score, grade, remark
     FROM marks
     WHERE exam_id = ? AND class_id = ? AND subject_id = ?`,
    [examId, classId, subjectId]
  );
  const map = new Map();
  rows.forEach((r) => map.set(Number(r.student_id), r));
  return map;
}

async function createAssessment(data) {
  const name = String(data.name || '').trim().slice(0, 80);
  if (!name) throw new Error('Assessment name is required.');
  const type = ASSESSMENT_TYPES.includes(data.exam_type) ? data.exam_type : 'Assessment';
  const termId = Number(data.term_id) || null;
  const yearId = Number(data.academic_year_id) || null;
  if (!termId || !yearId) throw new Error('Academic year and term are required.');
  const maxMarks = Number(data.max_marks);
  if (!Number.isFinite(maxMarks) || maxMarks <= 0 || maxMarks > 1000) {
    throw new Error('Maximum marks must be between 1 and 1000.');
  }
  const [r] = await query(
    `INSERT INTO exams (name, exam_type, term_id, academic_year_id, start_date, end_date, max_marks, is_published)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
    [name, type, termId, yearId, data.start_date || null, data.end_date || null, maxMarks]
  );
  return r.insertId;
}

/**
 * Save one or more student marks and notify parents of every changed mark.
 * entries: [{ student_id, score, remark }]
 */
async function saveBatch({ examId, classId, subjectId, entries, user, notifyParents = true }) {
  const exam = await Exam.findExam(examId);
  if (!exam) throw new Error('Select a valid examination, assessment or exercise.');
  if (!subjectId) throw new Error('Select a subject.');
  const students = classId ? await getClassStudents(classId) : [];
  const allowedIds = new Set(students.map((s) => Number(s.id)));
  const maxScore = Number(exam.max_marks) || 100;
  let saved = 0, notified = 0, unchanged = 0;
  const errors = [];

  for (const entry of entries) {
    const studentId = Number(entry.student_id);
    if (!studentId) continue;
    if (classId && !allowedIds.has(studentId)) {
      errors.push(`Student #${studentId} is not in the selected class.`);
      continue;
    }
    const raw = entry.score;
    if (raw === '' || raw == null) continue;
    try {
      const out = await Exam.saveMark({
        examId, studentId, subjectId, score: raw,
        remark: String(entry.remark || '').trim().slice(0, 120),
        enteredBy: user.id, sender: user, notifyParents,
      });
      saved++;
      if (out.changed) notified += out.notifications.length;
      else unchanged++;
    } catch (err) {
      errors.push(`${entry.student_no || 'Student #' + studentId}: ${err.message}`);
    }
  }
  return { exam, saved, notified, unchanged, errors, maxScore };
}

/**
 * Minimal CSV parser supporting quoted values, commas or semicolons and CRLF.
 * Expected columns: student_no (or student_id), score, remark.
 */
function parseCsv(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const delimiter = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ';' : ',';
  const parseLine = (line) => {
    const out = [];
    let field = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') { field += '"'; i++; }
        else quoted = !quoted;
      } else if (ch === delimiter && !quoted) {
        out.push(field.trim()); field = '';
      } else field += ch;
    }
    out.push(field.trim());
    return out;
  };
  const headers = parseLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, '_'));
  const noIdx = headers.findIndex((h) => ['student_no', 'student_number', 'admission_no'].includes(h));
  const idIdx = headers.findIndex((h) => ['student_id', 'id'].includes(h));
  const scoreIdx = headers.findIndex((h) => ['score', 'marks', 'mark'].includes(h));
  const remarkIdx = headers.findIndex((h) => ['remark', 'comment', 'remarks'].includes(h));
  if (scoreIdx < 0 || (noIdx < 0 && idIdx < 0)) {
    throw new Error('CSV must include student_no (or student_id) and score columns.');
  }
  return lines.slice(1).map((line) => {
    const cols = parseLine(line);
    return {
      student_no: noIdx >= 0 ? cols[noIdx] : '',
      student_id: idIdx >= 0 ? cols[idIdx] : '',
      score: cols[scoreIdx] ?? '',
      remark: remarkIdx >= 0 ? (cols[remarkIdx] || '') : '',
    };
  });
}

module.exports = {
  ASSESSMENT_TYPES, getLookups, getClassStudents, getExistingMarks,
  createAssessment, saveBatch, parseCsv, calculateGrade,
};
