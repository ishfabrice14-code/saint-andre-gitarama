const { query } = require('../config/database');
const { calculateGrade, escapeLike } = require('./helpers');
const NotificationService = require('../services/NotificationService');

async function getTermContext(termId, academicYearId) {
  const [rows] = await query(
    `SELECT t.*, ay.name AS year_name FROM terms t JOIN academic_years ay ON ay.id = t.academic_year_id
     WHERE t.id = ? AND ay.id = ? LIMIT 1`, [termId, academicYearId]
  );
  return rows[0] || null;
}

async function getAttendanceSummary(studentId, term) {
  const [rows] = await query(
    `SELECT status, COUNT(*) AS total FROM attendance
     WHERE student_id = ? AND attendance_date >= ? AND attendance_date <= ?
     GROUP BY status`,
    [studentId, term.start_date, term.end_date]
  );
  const out = { Present: 0, Absent: 0, Late: 0, Excused: 0 };
  rows.forEach((r) => { if (r.status in out) out[r.status] = Number(r.total); });
  const total = Object.values(out).reduce((a, b) => a + b, 0);
  out.total = total;
  out.rate = total ? ((out.Present + out.Late) / total) * 100 : 100;
  return out;
}

async function buildStudentReport(student, term, academicYearId, classTeacherComment, headTeacherComment) {
  const [marks] = await query(
    `SELECT m.*, sub.name AS subject_name, sub.code, e.name AS exam_name, m.remark
     FROM marks m
     JOIN exams e ON e.id = m.exam_id AND e.is_published = 1
     JOIN subjects sub ON sub.id = m.subject_id
     WHERE m.student_id = ? AND e.academic_year_id = ? AND e.term_id = ?
     ORDER BY sub.name`,
    [student.id, academicYearId, term.id]
  );
  const bySubject = new Map();
  for (const m of marks) {
    if (!bySubject.has(m.subject_id)) {
      bySubject.set(m.subject_id, { subject_id: m.subject_id, name: m.subject_name, code: m.code, obtained: 0, max: 0, remarks: [] });
    }
    const entry = bySubject.get(m.subject_id);
    entry.obtained += Number(m.score);
    entry.max += Number(m.max_score);
    if (m.remark) entry.remarks.push(`${m.exam_name}: ${m.remark}`);
  }
  const details = [...bySubject.values()].map((d) => {
    const pct = d.max ? (d.obtained / d.max) * 100 : 0;
    const g = calculateGrade(pct, 100);
    return {
      subject_id: d.subject_id, name: d.name, code: d.code,
      score: Number(d.obtained.toFixed(2)), max_score: Number(d.max.toFixed(2)),
      percentage: Number(pct.toFixed(2)), grade: g.grade,
      teacher_comment: d.remarks.slice(0, 2).join(' | ') || g.remark,
    };
  });
  const totalMarks = details.reduce((a, d) => a + d.score, 0);
  const maxMarks = details.reduce((a, d) => a + d.max_score, 0);
  const percentage = maxMarks ? (totalMarks / maxMarks) * 100 : 0;
  const overallGrade = calculateGrade(percentage, 100);
  const att = await getAttendanceSummary(student.id, term);
  const promotionStatus = percentage >= 50 ? 'Promoted' : 'Not Promoted';
  const [studentClass] = await query('SELECT class_teacher_id FROM classes WHERE id = ?', [student.current_class_id]);

  return {
    student, term, details, totalMarks, maxMarks,
    average: details.length ? totalMarks / details.length : 0,
    percentage: Number(percentage.toFixed(2)), grade: overallGrade.grade,
    attendance: att, classTeacherComment: classTeacherComment || overallGrade.remark,
    headTeacherComment: headTeacherComment || (percentage >= 50 ? 'Satisfactory progress. Keep up the good work.' : 'Needs additional support and revision.'),
    promotionStatus,
    classId: student.current_class_id,
    classTeacherId: studentClass[0]?.class_teacher_id || null,
  };
}

async function generateForClass({ academicYearId, termId, classId, classTeacherComment = '', headTeacherComment = '', publish = false }) {
  const term = await getTermContext(termId, academicYearId);
  if (!term) throw new Error('Academic year / term not found.');
  const [students] = await query(
    "SELECT * FROM students WHERE current_class_id = ? AND status = 'Active' ORDER BY last_name, first_name",
    [classId]
  );
  if (!students.length) return { generated: 0, published: 0, students: [] };

  const built = [];
  for (const s of students) {
    built.push(await buildStudentReport(s, term, academicYearId, classTeacherComment, headTeacherComment));
  }

  // Compute class positions by percentage
  const ranked = [...built].sort((a, b) => b.percentage - a.percentage);
  const positionMap = new Map();
  ranked.forEach((b, idx) => positionMap.set(b.student.id, idx + 1));

  const conn = require('../config/database').getConnection;
  const connection = await conn();
  try {
    await connection.beginTransaction();
    for (const b of built) {
      const [r] = await connection.query(
        `INSERT INTO report_cards
          (student_id, class_id, academic_year_id, term_id, total_marks, max_marks, average, percentage,
           grade, class_position, class_size, attendance_present, attendance_absent, attendance_late,
           attendance_rate, class_teacher_comment, head_teacher_comment, promotion_status, generated_by, published_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           total_marks = VALUES(total_marks), max_marks = VALUES(max_marks), average = VALUES(average),
           percentage = VALUES(percentage), grade = VALUES(grade), class_position = VALUES(class_position),
           class_size = VALUES(class_size), attendance_present = VALUES(attendance_present),
           attendance_absent = VALUES(attendance_absent), attendance_late = VALUES(attendance_late),
           attendance_rate = VALUES(attendance_rate), class_teacher_comment = VALUES(class_teacher_comment),
           head_teacher_comment = VALUES(head_teacher_comment), promotion_status = VALUES(promotion_status),
           generated_by = VALUES(generated_by), published_at = IF(VALUES(published_at) IS NULL, published_at, VALUES(published_at))`,
        [
          b.student.id, classId, academicYearId, termId, b.totalMarks, b.maxMarks, b.average,
          b.percentage, b.grade, positionMap.get(b.student.id), built.length,
          b.attendance.Present, b.attendance.Absent, b.attendance.Late, b.attendance.rate,
          b.classTeacherComment, b.headTeacherComment, b.promotionStatus,
          require('../config/sessionHolder').getUserId(),
          publish ? new Date() : null,
        ]
      );
      const reportId = r.insertId || (await connection.query(
        'SELECT id FROM report_cards WHERE student_id = ? AND academic_year_id = ? AND term_id = ?',
        [b.student.id, academicYearId, termId]
      ))[0][0].id;
      await connection.query('DELETE FROM report_card_details WHERE report_card_id = ?', [reportId]);
      for (const d of b.details) {
        await connection.query(
          `INSERT INTO report_card_details (report_card_id, subject_id, score, max_score, grade, teacher_comment)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [reportId, d.subject_id, d.score, d.max_score, d.grade, d.teacher_comment]
        );
      }
    }
    await connection.commit();
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }

  if (publish) {
    for (const b of built) {
      await NotificationService.notifyReportPublished(b.student, term.year_name, term.name);
    }
  }
  return { generated: built.length, published: publish ? built.length : 0, students: built };
}

async function publishReport(id) {
  const card = await findById(id);
  if (!card) return null;
  const [res] = await query('UPDATE report_cards SET published_at = NOW() WHERE id = ? AND published_at IS NULL', [id]);
  if (res.affectedRows) {
    await NotificationService.notifyReportPublished(card, card.year_name, card.term_name);
  }
  return card;
}

async function publishForTerm(academicYearId, termId) {
  const [cards] = await query(
    'SELECT id FROM report_cards WHERE academic_year_id = ? AND term_id = ? AND published_at IS NULL',
    [academicYearId, termId]
  );
  for (const c of cards) await publishReport(c.id);
  return cards.length;
}

const REPORT_SELECT = `
  SELECT rc.*, s.student_no, s.first_name, s.last_name, s.gender,
         c.name AS class_name, c.section, c.level,
         ay.name AS year_name, t.name AS term_name,
         CONCAT(ct.first_name, ' ', ct.last_name) AS class_teacher_name
  FROM report_cards rc
  JOIN students s ON s.id = rc.student_id
  JOIN classes c ON c.id = rc.class_id
  JOIN academic_years ay ON ay.id = rc.academic_year_id
  JOIN terms t ON t.id = rc.term_id
  LEFT JOIN teachers ct ON ct.id = c.class_teacher_id
`;

async function listReports({ academicYearId = '', termId = '', classId = '', studentId = '', search = '' } = {}) {
  const where = [], params = [];
  if (academicYearId) { where.push('rc.academic_year_id = ?'); params.push(academicYearId); }
  if (termId) { where.push('rc.term_id = ?'); params.push(termId); }
  if (classId) { where.push('rc.class_id = ?'); params.push(classId); }
  if (studentId) { where.push('rc.student_id = ?'); params.push(studentId); }
  if (search) {
    where.push('(s.first_name LIKE ? OR s.last_name LIKE ? OR s.student_no LIKE ?)');
    const like = `%${escapeLike(search)}%`;
    params.push(like, like, like);
  }
  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [rows] = await query(`${REPORT_SELECT} ${clause} ORDER BY ay.id DESC, t.id DESC, c.name, rc.class_position`, params);
  return rows;
}

async function findById(id) {
  const [rows] = await query(`${REPORT_SELECT} WHERE rc.id = ? LIMIT 1`, [id]);
  return rows[0] || null;
}

async function getReportWithDetails(id) {
  const card = await findById(id);
  if (!card) return null;
  const [details] = await query(
    `SELECT rcd.*, s.name AS subject_name, s.code FROM report_card_details rcd
     JOIN subjects s ON s.id = rcd.subject_id WHERE rcd.report_card_id = ? ORDER BY s.name`,
    [id]
  );
  return { card, details };
}

async function getStudentCards(studentId) {
  return listReports({ studentId });
}

module.exports = {
  generateForClass, publishReport, publishForTerm,
  listReports, findById, getReportWithDetails, getStudentCards,
};
