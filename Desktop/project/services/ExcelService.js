const ExcelJS = require('exceljs');

function createWorkbook(title) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SAINT ANDRÉ GITARAMA Smart School Management System';
  wb.created = new Date();
  const ws = wb.addWorksheet(title.slice(0, 30));
  return { wb, ws };
}

function styleHeader(row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1F3A' } };
  row.height = 24;
  row.alignment = { vertical: 'middle' };
}

function addBanner(ws, title, columns) {
  ws.mergeCells(1, 1, 1, columns);
  const cell = ws.getCell(1, 1);
  cell.value = `SAINT ANDRÉ GITARAMA — ${title}`;
  cell.font = { bold: true, size: 14, color: { argb: 'FF0B1F3A' } };
  cell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 34;
  ws.addRow([]);
}

async function sendExcel(res, filename, build) {
  const { wb, ws } = createWorkbook(filename.replace(/\.xlsx$/i, ''));
  await build(ws);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  await wb.xlsx.write(res);
  res.end();
}

module.exports = { addBanner, styleHeader, sendExcel };
