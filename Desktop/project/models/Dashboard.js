const { query } = require('../config/database');

async function getOverview() {
  const [studentRows] = await query(`
    SELECT
      COUNT(*) AS total,
      SUM(status = 'Active') AS active,
      SUM(gender = 'Male') AS male,
      SUM(gender = 'Female') AS female
    FROM students
  `);
  const [teacherRows] = await query(
    "SELECT COUNT(*) AS total, SUM(status = 'Active') AS active FROM teachers"
  );
  const [classRows] = await query(`
    SELECT COUNT(*) AS total FROM classes c
    JOIN academic_years ay ON ay.id = c.academic_year_id
    WHERE ay.is_current = 1
  `);
  const [feeRows] = await query(`
    SELECT
      COALESCE((SELECT SUM(amount) FROM payments), 0) AS collected,
      COALESCE((
        SELECT SUM(fi.amount_due - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = fi.id), 0))
        FROM fee_invoices fi
      ), 0) AS outstanding
  `);
  const [attendanceRows] = await query(`
    SELECT
      COUNT(*) AS total,
      SUM(status = 'Present') AS present,
      SUM(status = 'Absent') AS absent,
      SUM(status = 'Late') AS late,
      SUM(status = 'Excused') AS excused
    FROM attendance
  `);
  const [performanceRows] = await query(`
    SELECT
      COALESCE(AVG((score / max_score) * 100), 0) AS average,
      COUNT(*) AS entries
    FROM marks
  `);

  const s = studentRows[0] || {};
  const t = teacherRows[0] || {};
  const c = classRows[0] || {};
  const f = feeRows[0] || {};
  const a = attendanceRows[0] || {};
  const p = performanceRows[0] || {};

  const attendanceTotal = Number(a.total || 0);
  const attendanceRate = attendanceTotal
    ? Math.round(((Number(a.present || 0) + Number(a.late || 0)) / attendanceTotal) * 1000) / 10
    : 0;

  return {
    students: {
      total: Number(s.total || 0),
      active: Number(s.active || 0),
      male: Number(s.male || 0),
      female: Number(s.female || 0),
    },
    teachers: { total: Number(t.total || 0), active: Number(t.active || 0) },
    classes: Number(c.total || 0),
    fees: { collected: Number(f.collected || 0), outstanding: Number(f.outstanding || 0) },
    attendance: {
      total: attendanceTotal,
      present: Number(a.present || 0),
      absent: Number(a.absent || 0),
      late: Number(a.late || 0),
      excused: Number(a.excused || 0),
      rate: attendanceRate,
    },
    performance: {
      average: Math.round(Number(p.average || 0) * 10) / 10,
      entries: Number(p.entries || 0),
    },
  };
}

async function getAttendanceChart() {
  const [rows] = await query(`
    SELECT status, COUNT(*) AS count
    FROM attendance
    GROUP BY status
  `);
  const statuses = ['Present', 'Absent', 'Late', 'Excused'];
  return statuses.map((status) => ({
    label: status,
    count: Number(rows.find((r) => r.status === status)?.count || 0),
  }));
}

async function getPerformanceChart() {
  const [rows] = await query(`
    SELECT s.name AS subject, ROUND(AVG((m.score / m.max_score) * 100), 1) AS average
    FROM marks m
    JOIN subjects s ON s.id = m.subject_id
    GROUP BY s.id, s.name
    ORDER BY average DESC
    LIMIT 8
  `);
  return rows.map((r) => ({ label: r.subject, average: Number(r.average) }));
}

async function getMonthlyCollections() {
  const [rows] = await query(`
    SELECT DATE_FORMAT(payment_date, '%b %Y') AS label, SUM(amount) AS total
    FROM payments
    GROUP BY YEAR(payment_date), MONTH(payment_date), DATE_FORMAT(payment_date, '%b %Y')
    ORDER BY YEAR(payment_date), MONTH(payment_date)
    LIMIT 8
  `);
  return rows.map((r) => ({ label: r.label, total: Number(r.total) }));
}

async function getRecentPayments(limit = 6) {
  const [rows] = await query(`
    SELECT p.id, p.receipt_no, p.amount, p.payment_date, p.method,
           CONCAT(s.first_name, ' ', s.last_name) AS student_name, s.student_no, s.photo
    FROM payments p
    JOIN students s ON s.id = p.student_id
    ORDER BY p.created_at DESC, p.id DESC
    LIMIT ?
  `, [limit]);
  return rows;
}

async function getRecentStudents(limit = 8) {
  const [rows] = await query(`
    SELECT s.id, s.student_no, s.first_name, s.last_name, s.photo, s.status,
           c.name AS class_name, c.section
    FROM students s
    LEFT JOIN classes c ON c.id = s.current_class_id
    ORDER BY s.id DESC
    LIMIT ?
  `, [limit]);
  return rows;
}

async function getTeacherStudents(userId, limit = 8) {
  const [rows] = await query(`
    SELECT DISTINCT s.id, s.student_no, s.first_name, s.last_name, s.photo, s.status,
           c.name AS class_name, c.section
    FROM students s
    JOIN classes c ON c.id = s.current_class_id
    JOIN academic_years ay ON ay.id = c.academic_year_id AND ay.is_current = 1
    WHERE c.class_teacher_id = ?
       OR c.id IN (SELECT DISTINCT cs.class_id FROM class_subjects cs WHERE cs.teacher_id = ?)
    ORDER BY s.first_name, s.last_name
    LIMIT ?
  `, [userId, userId, limit]);
  return rows;
}

async function getStudentContext(userId) {
  const [rows] = await query(
    'SELECT id, student_no, current_class_id FROM students WHERE user_id = ? LIMIT 1',
    [userId]
  );
  return rows[0] || null;
}

async function getParentChildren(userId) {
  const [rows] = await query(
    'SELECT id, student_no, first_name, last_name, current_class_id FROM students WHERE parent_user_id = ?',
    [userId]
  );
  return rows;
}

/* ==========================================================================
   Role-specific dashboard data
   ========================================================================== */

async function getTodayStats() {
  const [rows] = await query(`
    SELECT
      (SELECT COUNT(*) FROM attendance WHERE attendance_date = CURDATE()) AS attendance_marked,
      (SELECT COUNT(*) FROM attendance_events WHERE event_date = CURDATE()) AS gate_events,
      (SELECT COUNT(*) FROM payments WHERE payment_date = CURDATE()) AS payments_today,
      (SELECT COUNT(*) FROM fee_invoices WHERE status <> 'Paid') AS unpaid_invoices,
      (SELECT COUNT(*) FROM school_buses WHERE is_active = 1) AS active_buses,
      (SELECT COUNT(*) FROM exams WHERE is_published = 1) AS published_exams
  `);
  const r = rows[0] || {};
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v || 0)]));
}

async function getRecentAnnouncements(limit = 4) {
  const [rows] = await query(`
    SELECT a.id, a.title, a.audience, a.pinned, a.published_at,
           u.full_name AS author
    FROM announcements a
    LEFT JOIN users u ON u.id = a.published_by
    ORDER BY a.pinned DESC, a.published_at DESC, a.id DESC
    LIMIT ?
  `, [limit]);
  return rows;
}

async function getOverdueInvoices(limit = 6) {
  const [rows] = await query(`
    SELECT fi.id, fi.invoice_no, fi.amount_due, fi.due_date, fi.status,
           CONCAT(s.first_name, ' ', s.last_name) AS student_name, s.student_no, s.photo,
           COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = fi.id), 0) AS paid,
           GREATEST(fi.amount_due - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = fi.id), 0), 0) AS balance
    FROM fee_invoices fi
    JOIN students s ON s.id = fi.student_id
    WHERE fi.status <> 'Paid'
    ORDER BY fi.due_date ASC, fi.id DESC
    LIMIT ?
  `, [limit]);
  return rows;
}

async function getPaymentMethodsChart() {
  const [rows] = await query(`
    SELECT method AS label, SUM(amount) AS total
    FROM payments
    GROUP BY method
    ORDER BY total DESC
  `);
  return rows.map((r) => ({ label: r.label, total: Number(r.total) }));
}

async function getAdminData() {
  const [overview, today, overdue, announcements, attendanceChart, performanceChart, monthlyCollections, recentPayments, recentStudents] =
    await Promise.all([
      getOverview(), getTodayStats(), getOverdueInvoices(5), getRecentAnnouncements(4),
      getAttendanceChart(), getPerformanceChart(), getMonthlyCollections(), getRecentPayments(6), getRecentStudents(6),
    ]);
  return {
    overview, today, overdue, announcements,
    attendanceChart, performanceChart, monthlyCollections, recentPayments, recentStudents,
  };
}

async function getTeacherData(userId) {
  const [teacherRows] = await query(
    'SELECT id, employee_no, first_name, last_name, specialization FROM teachers WHERE user_id = ? LIMIT 1',
    [userId]
  );
  const teacher = teacherRows[0] || null;
  const teacherId = teacher?.id || 0;

  const [classRows, subjectRows, marksRows, attendanceRows, perfRows, announcements, studentRows] = await Promise.all([
    query(`
      SELECT c.id, c.name, c.section, c.level, c.room, c.capacity,
             (c.class_teacher_id = ?) AS is_class_teacher,
             (SELECT COUNT(*) FROM students s WHERE s.current_class_id = c.id AND s.status = 'Active') AS student_count,
             (SELECT COUNT(*) FROM class_subjects cs WHERE cs.class_id = c.id AND cs.teacher_id = ?) AS subject_count
      FROM classes c
      JOIN academic_years ay ON ay.id = c.academic_year_id AND ay.is_current = 1
      WHERE c.class_teacher_id = ?
         OR c.id IN (SELECT DISTINCT cs.class_id FROM class_subjects cs WHERE cs.teacher_id = ?)
      ORDER BY c.name, c.section
    `, [teacherId, teacherId, teacherId, teacherId]),
    query(`
      SELECT COUNT(DISTINCT cs.subject_id) AS total
      FROM class_subjects cs
      JOIN classes c ON c.id = cs.class_id
      JOIN academic_years ay ON ay.id = c.academic_year_id AND ay.is_current = 1
      WHERE cs.teacher_id = ?
    `, [teacherId]),
    query(`
      SELECT COUNT(*) AS entries,
             ROUND(COALESCE(AVG((m.score / m.max_score) * 100), 0), 1) AS average
      FROM marks m WHERE m.entered_by = ?
    `, [userId]),
    query(`
      SELECT a.status AS label, COUNT(*) AS count
      FROM attendance a
      JOIN classes c ON c.id = a.class_id
      WHERE c.class_teacher_id = ?
         OR c.id IN (SELECT DISTINCT cs.class_id FROM class_subjects cs WHERE cs.teacher_id = ?)
      GROUP BY a.status
    `, [teacherId, teacherId]),
    query(`
      SELECT s.name AS label, ROUND(AVG((m.score / m.max_score) * 100), 1) AS average
      FROM marks m
      JOIN subjects s ON s.id = m.subject_id
      WHERE m.class_id IN (
        SELECT c.id FROM classes c
        WHERE c.class_teacher_id = ?
           OR c.id IN (SELECT DISTINCT cs.class_id FROM class_subjects cs WHERE cs.teacher_id = ?)
      )
      GROUP BY s.id, s.name
      ORDER BY average DESC
      LIMIT 8
    `, [teacherId, teacherId]),
    getRecentAnnouncements(4),
    getTeacherStudents(teacherId, 8),
  ]);

  const statuses = ['Present', 'Absent', 'Late', 'Excused'];
  const attendanceChart = statuses.map((label) => ({
    label,
    count: Number(attendanceRows[0].find((r) => r.label === label)?.count || 0),
  }));
  const totalAtt = attendanceChart.reduce((sum, x) => sum + x.count, 0);
  const present = attendanceChart.find((x) => x.label === 'Present')?.count || 0;
  const late = attendanceChart.find((x) => x.label === 'Late')?.count || 0;

  return {
    teacher,
    classes: classRows[0],
    stats: {
      classes: classRows[0].length,
      students: classRows[0].reduce((sum, c) => sum + Number(c.student_count || 0), 0),
      subjects: Number(subjectRows[0][0]?.total || 0),
      marks: Number(marksRows[0][0]?.entries || 0),
      average: Number(marksRows[0][0]?.average || 0),
      attendanceRate: totalAtt ? Math.round(((present + late) / totalAtt) * 1000) / 10 : 0,
    },
    attendanceChart,
    performanceChart: perfRows[0].map((r) => ({ label: r.label, average: Number(r.average) })),
    announcements,
    students: studentRows,
  };
}

async function getAccountantData() {
  const [feeRows, monthlyCollections, methodsChart, overdue, recentPayments, today] = await Promise.all([
    query(`
      SELECT
        COALESCE((SELECT SUM(amount_due) FROM fee_invoices), 0) AS billed,
        COALESCE((SELECT SUM(amount) FROM payments), 0) AS collected,
        (SELECT COUNT(*) FROM fee_invoices) AS invoice_count,
        (SELECT COUNT(*) FROM payments) AS payment_count,
        (SELECT COUNT(*) FROM fee_invoices WHERE status <> 'Paid') AS unpaid_count,
        (SELECT COUNT(*) FROM fee_invoices WHERE status <> 'Paid' AND due_date < CURDATE()) AS overdue_count
    `),
    getMonthlyCollections(),
    getPaymentMethodsChart(),
    getOverdueInvoices(8),
    getRecentPayments(8),
    getTodayStats(),
  ]);
  const f = feeRows[0][0] || {};
  const billed = Number(f.billed || 0);
  const collected = Number(f.collected || 0);
  return {
    stats: {
      billed,
      collected,
      outstanding: Math.max(billed - collected, 0),
      collectionRate: billed ? Math.round((collected / billed) * 1000) / 10 : 0,
      invoiceCount: Number(f.invoice_count || 0),
      paymentCount: Number(f.payment_count || 0),
      unpaidCount: Number(f.unpaid_count || 0),
      overdueCount: Number(f.overdue_count || 0),
    },
    monthlyCollections,
    methodsChart,
    overdue,
    recentPayments,
    today,
  };
}

async function getTransportData() {
  const [busRows, gateRows, eventRows, recentGate, today] = await Promise.all([
    query(`
      SELECT b.id, b.plate_number, b.route_name, b.driver_name, b.driver_phone,
             b.capacity, b.is_active,
             (SELECT COUNT(*) FROM bus_parent_access a WHERE a.bus_id = b.id) AS parent_grants
      FROM school_buses b
      ORDER BY b.is_active DESC, b.plate_number
    `),
    query(`
      SELECT event_type AS label, COUNT(*) AS count
      FROM attendance_events
      GROUP BY event_type
    `),
    query(`
      SELECT COUNT(*) AS total,
             SUM(event_type = 'delay') AS delays
      FROM transport_events
    `),
    query(`
      SELECT e.id, e.event_type, e.event_date, e.event_time, e.method, e.note,
             CONCAT(s.first_name, ' ', s.last_name) AS student_name, s.student_no, s.photo
      FROM attendance_events e
      JOIN students s ON s.id = e.student_id
      ORDER BY e.created_at DESC, e.id DESC
      LIMIT 8
    `),
    getTodayStats(),
  ]);
  const arrivals = Number(gateRows[0].find((r) => r.label === 'arrival')?.count || 0);
  const departures = Number(gateRows[0].find((r) => r.label === 'departure')?.count || 0);
  return {
    buses: busRows[0],
    stats: {
      totalBuses: busRows[0].length,
      activeBuses: busRows[0].filter((b) => b.is_active).length,
      capacity: busRows[0].filter((b) => b.is_active).reduce((sum, b) => sum + Number(b.capacity || 0), 0),
      arrivals,
      departures,
      transportEvents: Number(eventRows[0][0]?.total || 0),
      delays: Number(eventRows[0][0]?.delays || 0),
      gateToday: today.gate_events,
    },
    gateChart: [
      { label: 'Arrivals', count: arrivals },
      { label: 'Departures', count: departures },
    ],
    recentGate: recentGate[0],
  };
}

async function getStudentData(userId) {
  const [studentRows] = await query(`
    SELECT s.*, c.name AS class_name, c.section, c.room,
           CONCAT(t.first_name, ' ', t.last_name) AS class_teacher_name
    FROM students s
    LEFT JOIN classes c ON c.id = s.current_class_id
    LEFT JOIN teachers t ON t.id = c.class_teacher_id
    WHERE s.user_id = ? LIMIT 1
  `, [userId]);
  const student = studentRows[0] || null;
  if (!student) return { student: null };

  const [attRows, recentAtt, marks, subjectChart, feeRows, invoices] = await Promise.all([
    query('SELECT status AS label, COUNT(*) AS count FROM attendance WHERE student_id = ? GROUP BY status', [student.id]),
    query(`
      SELECT a.attendance_date, a.status, a.remark, c.name AS class_name
      FROM attendance a LEFT JOIN classes c ON c.id = a.class_id
      WHERE a.student_id = ?
      ORDER BY a.attendance_date DESC, a.id DESC LIMIT 6
    `, [student.id]),
    query(`
      SELECT m.score, m.max_score, m.grade, m.remark,
             sub.name AS subject, e.name AS exam_name, e.start_date
      FROM marks m
      JOIN subjects sub ON sub.id = m.subject_id
      JOIN exams e ON e.id = m.exam_id
      WHERE m.student_id = ?
      ORDER BY e.start_date DESC, m.id DESC LIMIT 8
    `, [student.id]),
    query(`
      SELECT sub.name AS label, ROUND(AVG((m.score / m.max_score) * 100), 1) AS average
      FROM marks m JOIN subjects sub ON sub.id = m.subject_id
      WHERE m.student_id = ?
      GROUP BY sub.id, sub.name ORDER BY average DESC LIMIT 8
    `, [student.id]),
    query(`
      SELECT
        COALESCE(SUM(GREATEST(fi.amount_due - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = fi.id), 0), 0)), 0) AS balance,
        COUNT(*) AS invoice_count
      FROM fee_invoices fi WHERE fi.student_id = ?
    `, [student.id]),
    query(`
      SELECT fi.id, fi.invoice_no, fi.amount_due, fi.due_date, fi.status,
             COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = fi.id), 0) AS paid
      FROM fee_invoices fi WHERE fi.student_id = ?
      ORDER BY fi.created_at DESC, fi.id DESC LIMIT 5
    `, [student.id]),
  ]);

  const statuses = ['Present', 'Absent', 'Late', 'Excused'];
  const attendanceChart = statuses.map((label) => ({
    label, count: Number(attRows[0].find((r) => r.label === label)?.count || 0),
  }));
  const total = attendanceChart.reduce((s, x) => s + x.count, 0);
  const present = attendanceChart.find((x) => x.label === 'Present')?.count || 0;
  const late = attendanceChart.find((x) => x.label === 'Late')?.count || 0;
  const averages = subjectChart[0].map((r) => Number(r.average));
  const averageScore = averages.length
    ? Math.round((averages.reduce((s, x) => s + x, 0) / averages.length) * 10) / 10
    : 0;

  return {
    student,
    stats: {
      attendanceRate: total ? Math.round(((present + late) / total) * 1000) / 10 : 0,
      attendanceTotal: total,
      averageScore,
      subjects: averages.length,
      balance: Number(feeRows[0][0]?.balance || 0),
      invoiceCount: Number(feeRows[0][0]?.invoice_count || 0),
    },
    attendanceChart,
    subjectChart: subjectChart[0].map((r) => ({ label: r.label, average: Number(r.average) })),
    recentAttendance: recentAtt[0],
    marks: marks[0],
    invoices: invoices[0],
    announcements: await getRecentAnnouncements(3),
  };
}

async function getParentData(userId) {
  const [childRows] = await query(`
    SELECT s.id, s.student_no, s.first_name, s.last_name, s.current_class_id, s.photo,
           c.name AS class_name, c.section
    FROM students s
    LEFT JOIN classes c ON c.id = s.current_class_id
    WHERE s.parent_user_id = ?
    ORDER BY s.last_name, s.first_name
  `, [userId]);
  const children = await Promise.all(childRows.map(async (child) => {
    const [att, avg, bal] = await Promise.all([
      query('SELECT status, COUNT(*) AS count FROM attendance WHERE student_id = ? GROUP BY status', [child.id]),
      query('SELECT ROUND(AVG((score / max_score) * 100), 1) AS average FROM marks WHERE student_id = ?', [child.id]),
      query(`
        SELECT COALESCE(SUM(GREATEST(fi.amount_due - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = fi.id), 0), 0)), 0) AS balance
        FROM fee_invoices fi WHERE fi.student_id = ?
      `, [child.id]),
    ]);
    const count = (s) => Number(att[0].find((r) => r.status === s)?.count || 0);
    const total = att[0].reduce((sum, r) => sum + Number(r.count || 0), 0);
    const p = count('Present') + count('Late');
    return {
      ...child,
      attendanceRate: total ? Math.round((p / total) * 1000) / 10 : 0,
      averageScore: Number(avg[0][0]?.average || 0),
      balance: Number(bal[0][0]?.balance || 0),
    };
  }));

  const [attChart, invoices, announcements] = await Promise.all([
    query(`
      SELECT a.status AS label, COUNT(*) AS count
      FROM attendance a JOIN students s ON s.id = a.student_id
      WHERE s.parent_user_id = ? GROUP BY a.status
    `, [userId]),
    query(`
      SELECT fi.id, fi.invoice_no, fi.amount_due, fi.due_date, fi.status,
             CONCAT(s.first_name, ' ', s.last_name) AS student_name, s.photo,
             COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = fi.id), 0) AS paid
      FROM fee_invoices fi JOIN students s ON s.id = fi.student_id
      WHERE s.parent_user_id = ?
      ORDER BY fi.created_at DESC, fi.id DESC LIMIT 6
    `, [userId]),
    getRecentAnnouncements(3),
  ]);

  const statuses = ['Present', 'Absent', 'Late', 'Excused'];
  const attendanceChart = statuses.map((label) => ({
    label, count: Number(attChart[0].find((r) => r.label === label)?.count || 0),
  }));
  const totalAtt = attendanceChart.reduce((s, x) => s + x.count, 0);
  const present = attendanceChart.find((x) => x.label === 'Present')?.count || 0;
  const late = attendanceChart.find((x) => x.label === 'Late')?.count || 0;
  const ratedChildren = children.filter((c) => c.attendanceRate > 0);
  const scoredChildren = children.filter((c) => c.averageScore > 0);

  return {
    children,
    stats: {
      children: children.length,
      balance: children.reduce((s, c) => s + c.balance, 0),
      attendanceRate: totalAtt ? Math.round(((present + late) / totalAtt) * 1000) / 10 : 0,
      averageScore: scoredChildren.length
        ? Math.round((scoredChildren.reduce((s, c) => s + c.averageScore, 0) / scoredChildren.length) * 10) / 10
        : 0,
      ratedChildren: ratedChildren.length,
    },
    attendanceChart,
    performanceChart: children
      .filter((c) => c.averageScore > 0)
      .map((c) => ({ label: `${c.first_name} ${c.last_name}`, average: c.averageScore })),
    invoices: invoices[0],
    announcements,
  };
}

module.exports = {
  getOverview,
  getAttendanceChart,
  getPerformanceChart,
  getMonthlyCollections,
  getRecentPayments,
  getRecentStudents,
  getTeacherStudents,
  getStudentContext,
  getParentChildren,
  getTodayStats,
  getRecentAnnouncements,
  getOverdueInvoices,
  getPaymentMethodsChart,
  getAdminData,
  getTeacherData,
  getAccountantData,
  getTransportData,
  getStudentData,
  getParentData,
};
