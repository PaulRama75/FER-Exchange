const ExcelJS = require('exceljs');
const { getDb } = require('../db/schema');

async function generateInventoryExcel() {
  const db = getDb();
  const workbook = new ExcelJS.Workbook();

  // Summary sheet
  const summary = workbook.addWorksheet('Summary');
  summary.columns = [
    { header: 'Category', width: 25 },
    { header: 'Total Items', width: 15 },
    { header: 'Available', width: 12 },
    { header: 'Assigned', width: 12 }
  ];

  const cats = db.prepare(`
    SELECT c.name, COUNT(i.id) as item_count,
      SUM(CASE WHEN i.status = 'available' THEN 1 ELSE 0 END) as avail,
      SUM(CASE WHEN i.status = 'assigned' THEN 1 ELSE 0 END) as assigned
    FROM categories c LEFT JOIN items i ON c.id = i.category_id
    GROUP BY c.id ORDER BY c.name
  `).all();

  cats.forEach(c => summary.addRow([c.name, c.item_count, c.avail || 0, c.assigned || 0]));
  styleHeader(summary);

  // Items sheet
  const sheet = workbook.addWorksheet('All Items');
  sheet.columns = [
    { header: 'Name', width: 30 },
    { header: 'Category', width: 20 },
    { header: 'Asset Tag', width: 15 },
    { header: 'Serial Number', width: 20 },
    { header: 'Location', width: 20 },
    { header: 'Condition', width: 12 },
    { header: 'Status', width: 12 },
    { header: 'Description', width: 35 },
    { header: 'Current Assignee', width: 25 }
  ];

  const items = db.prepare(`
    SELECT i.*, c.name as category_name,
      (SELECT CASE
        WHEN a.assigned_to_type = 'division' THEN (SELECT name FROM divisions WHERE id = a.assigned_to_id)
        WHEN a.assigned_to_type = 'personal' THEN (SELECT name FROM personnel WHERE id = a.assigned_to_id)
      END
      FROM assignments a WHERE a.item_id = i.id AND a.status IN ('active','overdue') LIMIT 1) as current_assignee
    FROM items i JOIN categories c ON i.category_id = c.id
    ORDER BY c.name, i.name
  `).all();

  items.forEach(item => {
    const row = sheet.addRow([
      item.name, item.category_name, item.asset_tag, item.serial_number,
      item.location, item.condition, item.status, item.description,
      item.current_assignee || ''
    ]);

    const statusCell = row.getCell(7);
    if (item.status === 'assigned') {
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF8B5CF6' } };
      statusCell.font = { color: { argb: 'FFFFFFFF' } };
    } else if (item.status === 'available') {
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF27AE60' } };
      statusCell.font = { color: { argb: 'FFFFFFFF' } };
    } else if (item.status === 'maintenance') {
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF39C12' } };
      statusCell.font = { color: { argb: 'FFFFFFFF' } };
    } else {
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF95A5A6' } };
      statusCell.font = { color: { argb: 'FFFFFFFF' } };
    }
  });

  styleHeader(sheet);
  sheet.autoFilter = { from: 'A1', to: 'I1' };

  return workbook;
}

async function generateAssignmentsExcel(statusFilter) {
  const db = getDb();
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Assignments');

  sheet.columns = [
    { header: 'Item', width: 25 },
    { header: 'Asset Tag', width: 15 },
    { header: 'Category', width: 20 },
    { header: 'Location', width: 20 },
    { header: 'Assigned To', width: 25 },
    { header: 'Type', width: 12 },
    { header: 'Assign Date', width: 15 },
    { header: 'Return Date', width: 15 },
    { header: 'Status', width: 12 },
    { header: 'Assigned By', width: 20 },
    { header: 'Notes', width: 30 }
  ];

  let query = `
    SELECT a.*,
      i.name as item_name, i.asset_tag, i.location as item_location,
      c.name as category_name,
      u.full_name as assigned_by_name,
      CASE
        WHEN a.assigned_to_type = 'division' THEN (SELECT name FROM divisions WHERE id = a.assigned_to_id)
        WHEN a.assigned_to_type = 'personal' THEN (SELECT name FROM personnel WHERE id = a.assigned_to_id)
      END as assignee_name
    FROM assignments a
    JOIN items i ON a.item_id = i.id
    JOIN categories c ON i.category_id = c.id
    JOIN users u ON a.assigned_by = u.id
  `;

  let params = [];
  if (statusFilter) {
    query += ' WHERE a.status = ?';
    params.push(statusFilter);
  }
  query += ' ORDER BY a.created_at DESC';

  const assignments = db.prepare(query).all(...params);

  assignments.forEach(a => {
    const row = sheet.addRow([
      a.item_name, a.asset_tag || '', a.category_name, a.item_location || '',
      a.assignee_name || 'Unknown', a.assigned_to_type,
      a.assign_date, a.return_date || 'N/A', a.status,
      a.assigned_by_name, a.notes
    ]);

    const statusCell = row.getCell(9);
    if (a.status === 'overdue') {
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE74C3C' } };
      statusCell.font = { color: { argb: 'FFFFFFFF' } };
    } else if (a.status === 'active') {
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3498DB' } };
      statusCell.font = { color: { argb: 'FFFFFFFF' } };
    } else {
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF27AE60' } };
      statusCell.font = { color: { argb: 'FFFFFFFF' } };
    }
  });

  styleHeader(sheet);
  sheet.autoFilter = { from: 'A1', to: 'K1' };

  return workbook;
}

function styleHeader(sheet) {
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF2C3E50' }
  };
  headerRow.alignment = { vertical: 'middle' };
}

module.exports = { generateInventoryExcel, generateAssignmentsExcel };
