/**
 * Shared formatting, validation and domain helpers.
 */

const GRADES = [
  { min: 90, grade: 'A', remark: 'Excellent' },
  { min: 80, grade: 'B', remark: 'Very Good' },
  { min: 70, grade: 'C', remark: 'Good' },
  { min: 60, grade: 'D', remark: 'Satisfactory' },
  { min: 50, grade: 'E', remark: 'Pass' },
  { min: 0, grade: 'F', remark: 'Fail' },
];

function calculateGrade(score, maxScore = 100) {
  const pct = Number(maxScore) > 0 ? (Number(score) / Number(maxScore)) * 100 : 0;
  return GRADES.find((g) => pct >= g.min) || GRADES[GRADES.length - 1];
}

function formatMoney(amount) {
  const n = Number(amount || 0);
  return n.toLocaleString('en-RW', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' RWF';
}

function formatDate(value) {
  if (!value) return '—';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fullName(person) {
  return [person?.first_name, person?.last_name].filter(Boolean).join(' ').trim();
}

function escapeLike(value) {
  return String(value || '').replace(/[\\%_]/g, '\\$&');
}

function buildPagination(total, page = 1, pageSize = 20) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, Number(page) || 1), totalPages);
  return {
    total,
    pageSize,
    current,
    totalPages,
    offset: (current - 1) * pageSize,
    from: total === 0 ? 0 : (current - 1) * pageSize + 1,
    to: Math.min(current * pageSize, total),
  };
}

module.exports = {
  GRADES,
  calculateGrade,
  formatMoney,
  formatDate,
  fullName,
  escapeLike,
  buildPagination,
};
