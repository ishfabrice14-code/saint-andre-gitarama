require('dotenv').config();
const bcrypt = require('bcrypt');
const { pool, query } = require('./database');

const FORCE = process.argv.includes('--force');

const DEMO_ACCOUNTS = [
  { username: 'superadmin', email: 'superadmin@saintandre.rw', password: 'Super@123',  role: 'super_admin',      full_name: 'SAG Super Administrator' },
  { username: 'admin',      email: 'admin@saintandre.rw',      password: 'Admin@123',  role: 'school_admin',     full_name: 'School Administrator' },
  { username: 'headteacher',email: 'head@saintandre.rw',       password: 'Head@123',   role: 'head_teacher',     full_name: 'Jean-Baptiste Ndayisenga' },
  { username: 'teacher1',   email: 'teacher1@saintandre.rw',   password: 'Teacher@123',role: 'teacher',          full_name: 'Marie-Claire Uwimana' },
  { username: 'accountant', email: 'accountant@saintandre.rw', password: 'Account@123',role: 'accountant',       full_name: 'Éric Habimana' },
  { username: 'transport',  email: 'transport@saintandre.rw',  password: 'Transport@123', role: 'transport_manager', full_name: 'Samuel Ndaye' },
  { username: 'student1',   email: 'student1@saintandre.rw',   password: 'Student@123',role: 'student',          full_name: 'Aline Mukamana' },
  { username: 'parent1',    email: 'parent1@saintandre.rw',    password: 'Parent@123', role: 'parent',           full_name: 'Paul Mukamana', phone: '+250788123456' },
];

const TEACHERS = [
  { employee_no: 'SAG-T-001', first_name: 'Marie-Claire', last_name: 'Uwimana',  gender: 'Female', qualification: 'Bachelor of Education', specialization: 'Mathematics', hire_date: '2020-01-15', user: 'teacher1' },
  { employee_no: 'SAG-T-002', first_name: 'Emmanuel',     last_name: 'Niyonzima',gender: 'Male',   qualification: 'Bachelor of Education', specialization: 'English',     hire_date: '2021-02-01' },
  { employee_no: 'SAG-T-003', first_name: 'Clarisse',     last_name: 'Mutesi',   gender: 'Female', qualification: 'Diploma in Teaching',   specialization: 'Science',     hire_date: '2022-09-01' },
  { employee_no: 'SAG-T-004', first_name: 'Jean-Paul',    last_name: 'Kagabo',   gender: 'Male',   qualification: 'Bachelor of Education', specialization: 'ICT',         hire_date: '2023-01-10' },
];

const CLASSES = [
  { name: 'Nursery 1', level: 'Nursery',   section: 'A', capacity: 25, room: 'N-1' },
  { name: 'Primary 1', level: 'Primary',   section: 'A', capacity: 35, room: 'P-1A' },
  { name: 'Primary 2', level: 'Primary',   section: 'A', capacity: 35, room: 'P-2A' },
  { name: 'Primary 3', level: 'Primary',   section: 'A', capacity: 35, room: 'P-3A' },
  { name: 'Form 1',    level: 'Secondary', section: 'A', capacity: 40, room: 'F-1A' },
  { name: 'Form 2',    level: 'Secondary', section: 'A', capacity: 40, room: 'F-2A' },
];

const SUBJECTS = [
  { code: 'MATH', name: 'Mathematics',       level: 'All',       teacher: 1 },
  { code: 'ENG',  name: 'English',           level: 'All',       teacher: 2 },
  { code: 'KIN',  name: 'Kinyarwanda',       level: 'All',       teacher: 2 },
  { code: 'SCI',  name: 'Integrated Science',level: 'All',       teacher: 3 },
  { code: 'SST',  name: 'Social Studies',    level: 'Primary',   teacher: 1 },
  { code: 'ICT',  name: 'ICT / Computer',    level: 'Secondary', teacher: 4 },
  { code: 'FRE',  name: 'French',            level: 'Secondary', teacher: 2 },
  { code: 'RE',   name: 'Religious Education',level: 'All',      teacher: 3 },
];

const STUDENT_NAMES = [
  ['Aline', 'Mukamana', 'Female'], ['Patrick', 'Niyonzima', 'Male'], ['Grace', 'Uwase', 'Female'],
  ['Kevin', 'Nshimiyimana', 'Male'], ['Diane', 'Mbituyimana', 'Female'], ['Samuel', 'Mugisha', 'Male'],
  ['Chantal', 'Iradukunda', 'Female'], ['Eric', 'Nkurunziza', 'Male'], ['Beth', 'Kayitesi', 'Female'],
  ['Yves', 'Nzeyimana', 'Male'], ['Nadine', 'Uwimana', 'Female'], ['Brian', 'Twahirwa', 'Male'],
];

const FEE_TYPES = [
  { name: 'Tuition Fee', amount: 120000, level: 'All', description: 'Termly tuition' },
  { name: 'Books & Supplies', amount: 25000, level: 'All', description: 'Textbooks and stationery' },
  { name: 'Examination Fee', amount: 15000, level: 'All', description: 'Termly examination fee' },
];

function gradeFor(score) {
  const pct = (score / 100) * 100;
  if (pct >= 90) return 'A';
  if (pct >= 80) return 'B';
  if (pct >= 70) return 'C';
  if (pct >= 60) return 'D';
  if (pct >= 50) return 'E';
  return 'F';
}

async function main() {
  const [existing] = await query('SELECT COUNT(*) AS count FROM users');
  if (existing[0].count > 0 && !FORCE) {
    console.log('Database already contains data. Skipping seed (use --force to reset and reseed).');
    return;
  }

  if (FORCE) {
    await query('SET FOREIGN_KEY_CHECKS = 0');
    const [tables] = await query(
      'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?',
      [process.env.DB_NAME || 'saint_andre_school']
    );
    for (const { TABLE_NAME } of tables) {
      await query(`DELETE FROM \`${TABLE_NAME}\``);
      await query('ALTER TABLE `' + TABLE_NAME + '` AUTO_INCREMENT = 1');
    }
    await query('SET FOREIGN_KEY_CHECKS = 1');
  }

  console.log('Seeding SAINT ANDRÉ GITARAMA data...');

  // Settings
  const settings = [
    ['school_name', 'SAINT ANDRÉ GITARAMA'],
    ['school_motto', 'Excellence in Faith and Learning'],
    ['school_location', 'Gitarama, Rwanda'],
    ['school_address', 'Gitarama, Muhanga District, Southern Province, Rwanda'],
    ['school_phone', '+250 788 000 000'],
    ['school_email', 'info@saintandre.rw'],
    ['school_website', 'saintandre.rw'],
    ['school_type', 'Faith-based School'],
    ['school_levels', 'Nursery, Primary & Secondary'],
    ['school_language', 'Kinyarwanda, English & French'],
    ['school_mission', 'To provide quality, faith-centred education that nurtures academic excellence, discipline and service to the community.'],
    ['school_vision', 'To be a leading school in Rwanda known for excellence in faith, learning and character.'],
    ['currency', 'RWF'],
  ];
  for (const [k, v] of settings) {
    await query('INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)', [k, v]);
  }

  // Academic year & terms
  const [yearRes] = await query(
    `INSERT INTO academic_years (name, start_date, end_date, is_current) VALUES (?, ?, ?, 1)`,
    ['2026-2027', '2026-09-01', '2027-06-30']
  );
  const yearId = yearRes.insertId;

  const termDefs = [
    ['Term 1', '2026-09-01', '2026-12-20', 1],
    ['Term 2', '2027-01-11', '2027-04-02', 0],
    ['Term 3', '2027-04-19', '2027-06-30', 0],
  ];
  const termIds = {};
  for (const [name, start, end, current] of termDefs) {
    const [r] = await query(
      'INSERT INTO terms (academic_year_id, name, start_date, end_date, is_current) VALUES (?, ?, ?, ?, ?)',
      [yearId, name, start, end, current]
    );
    termIds[name] = r.insertId;
  }
  const term1 = termIds['Term 1'];

  // Users
  const userIds = {};
  for (const acc of DEMO_ACCOUNTS) {
    const hash = await bcrypt.hash(acc.password, 12);
    const [r] = await query(
      `INSERT INTO users (username, email, password_hash, role, full_name) VALUES (?, ?, ?, ?, ?)`,
      [acc.username, acc.email, hash, acc.role, acc.full_name]
    );
    userIds[acc.username] = r.insertId;
  }

  // Teachers
  const teacherIds = [];
  for (const t of TEACHERS) {
    const [r] = await query(
      `INSERT INTO teachers (user_id, employee_no, first_name, last_name, gender, qualification, specialization, hire_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [t.user ? userIds[t.user] : null, t.employee_no, t.first_name, t.last_name, t.gender,
       t.qualification, t.specialization, t.hire_date]
    );
    teacherIds.push(r.insertId);
  }

  // Classes
  const classIds = [];
  for (let i = 0; i < CLASSES.length; i++) {
    const c = CLASSES[i];
    const [r] = await query(
      `INSERT INTO classes (name, level, section, academic_year_id, class_teacher_id, capacity, room)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [c.name, c.level, c.section, yearId, teacherIds[i % teacherIds.length], c.capacity, c.room]
    );
    classIds.push(r.insertId);
  }

  // Subjects & class-subject assignments
  const subjectIds = [];
  for (const s of SUBJECTS) {
    const [r] = await query(
      'INSERT INTO subjects (code, name, level) VALUES (?, ?, ?)', [s.code, s.name, s.level]
    );
    subjectIds.push(r.insertId);
    for (let ci = 0; ci < classIds.length; ci++) {
      const cls = CLASSES[ci];
      if (s.level !== 'All' && s.level !== cls.level) continue;
      await query(
        `INSERT INTO class_subjects (class_id, subject_id, teacher_id, academic_year_id) VALUES (?, ?, ?, ?)`,
        [classIds[ci], r.insertId, teacherIds[(s.teacher - 1) % teacherIds.length], yearId]
      );
    }
  }

  // Students + enrollments
  const studentIds = [];
  for (let i = 0; i < STUDENT_NAMES.length; i++) {
    const [first, last, gender] = STUDENT_NAMES[i];
    const studentNo = `SAG-2026-${String(i + 1).padStart(4, '0')}`;
    const classId = classIds[i % classIds.length];
    const [r] = await query(
      `INSERT INTO students
        (user_id, student_no, first_name, last_name, gender, date_of_birth, address,
         guardian_name, guardian_phone, guardian_relation, parent_user_id, current_class_id, admission_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        i === 0 ? userIds.student1 : null,
        studentNo, first, last, gender,
        `201${i % 9}-0${(i % 9) + 1}-15`,
        'Gitarama, Rwanda',
        `Parent of ${first}`,
        `+250 788 ${String(100000 + i * 137).slice(0, 6)}`,
        'Parent',
        i < 3 ? userIds.parent1 : null,
        classId,
        '2026-09-01',
      ]
    );
    studentIds.push(r.insertId);
    await query(
      `INSERT INTO enrollments (student_id, class_id, academic_year_id, term_id, enrolled_at) VALUES (?, ?, ?, ?, ?)`,
      [r.insertId, classId, yearId, term1, '2026-09-01']
    );
  }

  // Attendance for last 5 weekdays
  const dates = [];
  const d = new Date('2026-12-18T12:00:00Z');
  while (dates.length < 5) {
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) dates.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  for (const date of dates) {
    for (let i = 0; i < studentIds.length; i++) {
      const status = (i + dates.indexOf(date)) % 11 === 0 ? 'Absent'
        : (i + dates.indexOf(date)) % 9 === 0 ? 'Late'
        : (i + dates.indexOf(date)) % 13 === 0 ? 'Excused' : 'Present';
      await query(
        `INSERT INTO attendance (student_id, class_id, term_id, attendance_date, status, recorded_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [studentIds[i], classIds[i % classIds.length], term1, date, status, userIds.teacher1]
      );
    }
  }

  // Exam + marks
  const [examRes] = await query(
    `INSERT INTO exams (name, term_id, academic_year_id, start_date, end_date, max_marks, is_published)
     VALUES (?, ?, ?, ?, ?, 100, 1)`,
    ['Mid-Term Examination 1', term1, yearId, '2026-11-16', '2026-11-20']
  );
  const examId = examRes.insertId;
  for (let si = 0; si < studentIds.length; si++) {
    const classId = classIds[si % classIds.length];
    for (let subjIdx = 0; subjIdx < subjectIds.length; subjIdx++) {
      const s = SUBJECTS[subjIdx];
      const cls = CLASSES[si % CLASSES.length];
      if (s.level !== 'All' && s.level !== cls.level) continue;
      const score = 48 + ((si * 7 + subjIdx * 11) % 51);
      await query(
        `INSERT INTO marks (exam_id, student_id, subject_id, class_id, score, max_score, grade, entered_by)
         VALUES (?, ?, ?, ?, ?, 100, ?, ?)`,
        [examId, studentIds[si], subjectIds[subjIdx], classId, score, gradeFor(score), userIds.teacher1]
      );
    }
  }

  // Fee types, invoices & payments
  const feeTypeIds = [];
  for (const f of FEE_TYPES) {
    const [r] = await query(
      'INSERT INTO fee_types (name, description, amount, level) VALUES (?, ?, ?, ?)',
      [f.name, f.description, f.amount, f.level]
    );
    feeTypeIds.push(r.insertId);
  }

  for (let si = 0; si < studentIds.length; si++) {
    for (let fi = 0; fi < feeTypeIds.length; fi++) {
      const amountDue = FEE_TYPES[fi].amount;
      const [inv] = await query(
        `INSERT INTO fee_invoices (invoice_no, student_id, term_id, academic_year_id, fee_type_id, amount_due, due_date)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [`INV-2026-${String(si * 10 + fi + 1).padStart(5, '0')}`, studentIds[si], term1, yearId,
         feeTypeIds[fi], amountDue, '2026-10-15']
      );
      // Pay first two fee types for most students, partially for some
      if (fi < 2 || si % 3 === 0) {
        const amount = (si % 4 === 0 && fi === 1) ? Math.round(amountDue / 2) : amountDue;
        await query(
          `INSERT INTO payments (receipt_no, invoice_id, student_id, amount, payment_date, method, received_by)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [`RCP-2026-${String(si * 10 + fi + 1).padStart(5, '0')}`, inv.insertId, studentIds[si],
           amount, '2026-09-20', si % 2 === 0 ? 'Cash' : 'Mobile Money', userIds.accountant]
        );
      }
    }
  }
  // Recalculate invoice statuses
  await query(`
    UPDATE fee_invoices fi
    SET status = CASE
      WHEN COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = fi.id), 0) <= 0 THEN 'Pending'
      WHEN COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = fi.id), 0) >= fi.amount_due THEN 'Paid'
      ELSE 'Partial'
    END
  `);

  // Roles & Permissions
  const { PERMISSIONS, ROLE_LABELS } = require('../middleware/auth');
  const roleIds = {};
  for (const [name, label] of Object.entries(ROLE_LABELS)) {
    if (name === 'admin') continue;
    const [r] = await query(
      'INSERT INTO roles (name, display_name) VALUES (?, ?)', [name, label]
    );
    roleIds[name] = r.insertId;
  }
  const allPerms = new Set();
  Object.values(PERMISSIONS).forEach((list) => list.forEach((p) => {
    if (p !== '*') allPerms.add(p);
  }));
  const permIds = {};
  for (const code of allPerms) {
    const [r] = await query(
      'INSERT INTO permissions (code, description) VALUES (?, ?)', [code, code.replace(/\./g, ' ')]
    );
    permIds[code] = r.insertId;
  }
  for (const [role, list] of Object.entries(PERMISSIONS)) {
    if (role === 'admin') continue;
    for (const code of list) {
      if (code === '*') {
        for (const pid of Object.values(permIds)) {
          await query('INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)', [roleIds[role], pid]);
        }
      } else if (permIds[code]) {
        await query('INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)', [roleIds[role], permIds[code]]);
      }
    }
  }

  // Parent profile & child links
  const [parentRes] = await query(
    `INSERT INTO parents (user_id, relationship, occupation, address, whatsapp_phone, consent_transport, consent_date)
     VALUES (?, 'Parent', 'Engineer', 'Gitarama, Rwanda', '+250788123456', 1, NOW())`,
    [userIds.parent1]
  );
  for (let i = 0; i < 3; i++) {
    await query(
      'INSERT INTO parent_students (parent_id, student_id, relationship, is_primary) VALUES (?, ?, ?, 1)',
      [parentRes.insertId, studentIds[i], 'Parent']
    );
  }

  // Arrival/departure events + automatic notification
  await query(
    `INSERT INTO attendance_events (student_id, class_id, event_type, event_date, event_time, method, recorded_by)
     VALUES (?, ?, 'arrival', '2026-12-18', '2026-12-18 07:15:00', 'staff', ?)`,
    [studentIds[0], classIds[0], userIds.teacher1]
  );
  await query(
    `INSERT INTO notifications (user_id, student_id, event_type, title, body, dedupe_key)
     VALUES (?, ?, 'student_arrival', 'Student Arrival',
      'SAINT ANDRÉ GITARAMA: Your child Aline Mukamana has arrived at school successfully at 07:15 AM.',
      'seed-arrival-1')`,
    [userIds.parent1, studentIds[0]]
  );

  // Announcements & message
  await query(
    `INSERT INTO announcements (title, body, audience, published_by, pinned)
     VALUES (?, ?, 'all', ?, 1)`,
    ['End of Term 1 celebrations', 'Dear families, Term 1 report cards will be published on 20 December 2026. Please ensure fee balances are settled.', userIds.headteacher]
  );
  await query(
    `INSERT INTO messages (sender_id, recipient_id, student_id, subject, body)
     VALUES (?, ?, ?, ?, ?)`,
    [userIds.teacher1, userIds.parent1, studentIds[0], 'Welcome to Term 1',
     'Welcome! Aline is doing well in class. Please contact me anytime via this portal.']
  );

  // School bus, GPS & authorized parent access
  const [busRes] = await query(
    `INSERT INTO school_buses (plate_number, route_name, driver_name, driver_phone, capacity)
     VALUES ('RF-ABC-123', 'Gitarama Centre - School', 'Jean Damascène', '+250788222333', 40)`
  );
  await query(
    `INSERT INTO bus_locations (bus_id, latitude, longitude, speed, heading, recorded_at)
     VALUES (?, -2.0700, 29.7500, 32.5, 45, NOW())`, [busRes.insertId]
  );
  await query(
    `INSERT INTO transport_events (bus_id, event_type, location, actual_time, estimated_arrival, created_by)
     VALUES (?, 'departure', 'Gitarama Centre', NOW(), DATE_ADD(NOW(), INTERVAL 20 MINUTE), ?)`,
    [busRes.insertId, userIds.transport]
  );
  await query(
    'INSERT INTO bus_parent_access (bus_id, parent_user_id, consent_verified_at) VALUES (?, ?, NOW())',
    [busRes.insertId, userIds.parent1]
  );

  const { ensureStudentPhotos } = require('./studentPhotos');
  const photoCount = await ensureStudentPhotos();
  console.log(`Student portrait placeholders generated: ${photoCount}`);

  console.log('Seed complete. Demo accounts:');
  for (const a of DEMO_ACCOUNTS) {
    console.log(`  ${a.role.padEnd(12)} | ${a.username.padEnd(12)} | ${a.password}`);
  }
}

main()
  .catch((err) => { console.error('Seed failed:', err); process.exitCode = 1; })
  .finally(() => pool.end());
