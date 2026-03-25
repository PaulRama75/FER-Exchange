const ExcelJS = require('exceljs');
const { parse } = require('csv-parse/sync');
const fs = require('fs');
const path = require('path');
const { getDb } = require('../db/schema');

async function parseFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();

  if (ext === '.csv') {
    const content = fs.readFileSync(filePath, 'utf-8');
    const records = parse(content, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      bom: true
    });
    return records;
  }

  if (ext === '.xlsx' || ext === '.xls') {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(filePath);
    const worksheet = workbook.worksheets[0];

    const headers = [];
    const rows = [];

    worksheet.eachRow((row, rowNumber) => {
      const values = row.values.slice(1);
      if (rowNumber === 1) {
        values.forEach(v => headers.push(String(v || '').trim()));
      } else {
        const obj = {};
        headers.forEach((h, i) => {
          obj[h] = values[i] != null ? String(values[i]).trim() : '';
        });
        rows.push(obj);
      }
    });

    return rows;
  }

  throw new Error('Unsupported file format. Use .xlsx or .csv');
}

async function importItems(filePath, userId) {
  const rows = await parseFile(filePath);
  const db = getDb();
  let imported = 0;

  const getCat = db.prepare('SELECT id FROM categories WHERE name = ?');
  const insertCat = db.prepare('INSERT INTO categories (name, type, created_by) VALUES (?, ?, ?)');
  const insertItem = db.prepare(`
    INSERT INTO items (category_id, name, description, asset_tag, serial_number, location, condition, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const transaction = db.transaction(() => {
    for (const row of rows) {
      const name = row['Name'] || row['name'] || row['Item Name'] || row['item_name'];
      if (!name) continue;

      const catName = row['Category'] || row['category'] || 'Office Supplies';
      let cat = getCat.get(catName);
      if (!cat) {
        const result = insertCat.run(catName, 'custom', userId);
        cat = { id: result.lastInsertRowid };
      }

      const desc = row['Description'] || row['description'] || '';
      const assetTag = row['Asset Tag'] || row['asset_tag'] || row['Tag'] || '';
      const serial = row['Serial Number'] || row['serial_number'] || row['Serial'] || '';
      const location = row['Location'] || row['location'] || '';
      const condition = row['Condition'] || row['condition'] || 'good';
      const notes = row['Notes'] || row['notes'] || '';

      insertItem.run(cat.id, name, desc, assetTag, serial, location, condition, notes);
      imported++;
    }
  });

  transaction();
  return imported;
}

async function importDivisions(filePath) {
  const rows = await parseFile(filePath);
  const db = getDb();
  let imported = 0;

  const upsert = db.prepare(`
    INSERT INTO divisions (name, department) VALUES (?, ?)
    ON CONFLICT(name) DO UPDATE SET department = excluded.department
  `);

  const transaction = db.transaction(() => {
    for (const row of rows) {
      const name = row['Name'] || row['name'] || row['Division'] || row['division'];
      if (!name) continue;
      const dept = row['Department'] || row['department'] || '';
      upsert.run(name, dept);
      imported++;
    }
  });

  transaction();
  return imported;
}

async function importPersonnel(filePath) {
  const rows = await parseFile(filePath);
  const db = getDb();
  let imported = 0;

  const getDivision = db.prepare('SELECT id FROM divisions WHERE name = ?');
  const insertDivision = db.prepare('INSERT INTO divisions (name) VALUES (?)');
  const insertPerson = db.prepare('INSERT INTO personnel (name, division_id, employee_id) VALUES (?, ?, ?)');

  const transaction = db.transaction(() => {
    for (const row of rows) {
      const name = row['Name'] || row['name'] || row['Full Name'] || row['full_name'];
      if (!name) continue;

      const divName = row['Division'] || row['division'] || row['Department'] || '';
      let divId = null;
      if (divName) {
        let div = getDivision.get(divName);
        if (!div) {
          const result = insertDivision.run(divName);
          divId = result.lastInsertRowid;
        } else {
          divId = div.id;
        }
      }

      const empId = row['Employee ID'] || row['employee_id'] || row['ID'] || '';
      insertPerson.run(name, divId, empId);
      imported++;
    }
  });

  transaction();
  return imported;
}

async function generateTemplate(type) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Template');

  if (type === 'items') {
    sheet.columns = [
      { header: 'Name', width: 30 },
      { header: 'Category', width: 20 },
      { header: 'Description', width: 35 },
      { header: 'Asset Tag', width: 15 },
      { header: 'Serial Number', width: 20 },
      { header: 'Location', width: 20 },
      { header: 'Condition', width: 12 },
      { header: 'Notes', width: 30 }
    ];
    sheet.addRow(['Dell Laptop 15"', 'IT Equipment', 'Dell Latitude 5540', 'IT-0001', 'SN-ABC123', 'Office 201', 'good', '']);
    sheet.addRow(['Safety Helmet', 'Job/Field Supplies', 'Hard hat ANSI Z89.1', 'SF-0001', '', 'Warehouse A', 'new', '']);
    sheet.addRow(['Stapler', 'Office Supplies', 'Swingline heavy duty', 'OF-0001', '', 'Office 101', 'good', '']);
  } else if (type === 'divisions') {
    sheet.columns = [
      { header: 'Name', width: 30 },
      { header: 'Department', width: 30 }
    ];
    sheet.addRow(['Maintenance', 'Operations']);
    sheet.addRow(['Engineering', 'Technical']);
  } else if (type === 'personnel') {
    sheet.columns = [
      { header: 'Name', width: 30 },
      { header: 'Division', width: 20 },
      { header: 'Employee ID', width: 15 }
    ];
    sheet.addRow(['John Smith', 'Maintenance', 'EMP-001']);
    sheet.addRow(['Jane Doe', 'Engineering', 'EMP-002']);
  }

  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF2C3E50' }
  };

  return workbook;
}

module.exports = { importItems, importDivisions, importPersonnel, generateTemplate };
