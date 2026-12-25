const { query } = require('../config/database');

// Every field is editable by administrators from /school/edit.
// Empty defaults mean "not yet provided" rather than invented facts.
const FIELDS = [
  { key: 'school_name', label: 'School Name', default: 'SAINT ANDRÉ GITARAMA', group: 'identity' },
  { key: 'school_motto', label: 'Motto', default: 'Excellence in Faith and Learning', group: 'identity' },
  { key: 'school_established', label: 'Year Established', default: '', group: 'identity' },
  { key: 'school_type', label: 'School Type', default: 'Faith-based School', group: 'identity' },
  { key: 'school_levels', label: 'Levels Offered', default: 'Nursery, Primary & Secondary', group: 'identity' },
  { key: 'school_language', label: 'Language of Instruction', default: 'Kinyarwanda, English & French', group: 'identity' },
  { key: 'school_location', label: 'Location', default: 'Gitarama, Rwanda', group: 'contact' },
  { key: 'school_address', label: 'Full Address', default: 'Gitarama, Muhanga District, Southern Province, Rwanda', group: 'contact' },
  { key: 'school_phone', label: 'Phone', default: '+250 788 000 000', group: 'contact' },
  { key: 'school_email', label: 'Email', default: 'info@saintandre.rw', group: 'contact' },
  { key: 'school_website', label: 'Website', default: 'saintandre.rw', group: 'contact' },
  { key: 'school_lat', label: 'Map Latitude', default: '-2.0685', group: 'contact' },
  { key: 'school_lng', label: 'Map Longitude', default: '29.7485', group: 'contact' },
  { key: 'school_mission', label: 'Mission', default: 'To provide quality, faith-centred education that nurtures academic excellence, discipline and service to the community.', group: 'about' },
  { key: 'school_vision', label: 'Vision', default: 'To be a leading school in Rwanda known for excellence in faith, learning and character.', group: 'about' },
  { key: 'currency', label: 'Currency', default: 'RWF', group: 'system' },
];

const KEYS = FIELDS.map((f) => f.key);
const LOGO_KEY = 'school_logo';

async function getSettings() {
  const [rows] = await query('SELECT setting_key, setting_value FROM settings');
  const values = {};
  FIELDS.forEach((f) => { values[f.key] = f.default; });
  values[LOGO_KEY] = 'logo.svg';
  rows.forEach((r) => {
    if (KEYS.includes(r.setting_key) || r.setting_key === LOGO_KEY) {
      values[r.setting_key] = r.setting_value ?? '';
    }
  });
  return {
    fields: FIELDS,
    values,
    name: values.school_name || 'SAINT ANDRÉ GITARAMA',
    motto: values.school_motto || '',
    location: values.school_location || '',
    address: values.school_address || '',
    phone: values.school_phone || '',
    email: values.school_email || '',
    website: values.school_website || '',
    established: values.school_established || '',
    type: values.school_type || '',
    levels: values.school_levels || '',
    language: values.school_language || '',
    mission: values.school_mission || '',
    vision: values.school_vision || '',
    currency: values.currency || 'RWF',
    lat: Number(values.school_lat) || -2.0685,
    lng: Number(values.school_lng) || 29.7485,
    logo: values[LOGO_KEY] || 'logo.svg',
  };
}

async function updateLogo(filename) {
  return updateSettings({ [LOGO_KEY]: filename });
}

async function updateSettings(input) {
  const editableKeys = [...KEYS, LOGO_KEY];
  const entries = editableKeys.filter((k) => Object.prototype.hasOwnProperty.call(input, k))
    .map((k) => [k, String(input[k] ?? '').trim().slice(0, 2000)]);
  for (const [key, value] of entries) {
    await query(
      `INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
      [key, value]
    );
  }
  return getSettings();
}

async function getFacts() {
  const [rows] = await query(`
    SELECT
      (SELECT COUNT(*) FROM students WHERE status = 'Active') AS active_students,
      (SELECT COUNT(*) FROM teachers WHERE status = 'Active') AS active_teachers,
      (SELECT COUNT(*) FROM classes c JOIN academic_years ay ON ay.id = c.academic_year_id WHERE ay.is_current = 1) AS active_classes,
      (SELECT COUNT(*) FROM subjects) AS subjects,
      (SELECT COUNT(*) FROM school_buses WHERE is_active = 1) AS active_buses,
      (SELECT COUNT(*) FROM users WHERE is_active = 1) AS portal_users
  `);
  const [years] = await query('SELECT id, name, start_date, end_date FROM academic_years ORDER BY is_current DESC, id DESC LIMIT 5');
  const [terms] = await query(`
    SELECT t.id, t.name, t.start_date, t.end_date, t.is_current, ay.name AS year_name
    FROM terms t JOIN academic_years ay ON ay.id = t.academic_year_id
    ORDER BY t.is_current DESC, t.id DESC LIMIT 6
  `);
  return { counts: rows[0] || {}, years, terms };
}

module.exports = { FIELDS, KEYS, LOGO_KEY, getSettings, updateSettings, updateLogo, getFacts };
