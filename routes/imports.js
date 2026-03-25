const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { getDb } = require('../db/schema');
const { requireRole } = require('../middleware/auth');
const { importItems, importDivisions, importPersonnel, generateTemplate } = require('../services/importService');

const router = express.Router();

// Ensure uploads directory exists
const uploadDir = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

// Multer config
const storage = multer.diskStorage({
  destination: uploadDir,
  filename: (req, file, cb) => {
    const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, unique + path.extname(file.originalname));
  }
});

const fileFilter = (req, file, cb) => {
  const allowed = ['.xlsx', '.xls', '.csv'];
  const ext = path.extname(file.originalname).toLowerCase();
  if (allowed.includes(ext)) {
    cb(null, true);
  } else {
    cb(new Error('Only .xlsx, .xls, and .csv files are allowed'));
  }
};

const upload = multer({ storage, fileFilter, limits: { fileSize: 10 * 1024 * 1024 } });

// Import page
router.get('/imports', requireRole('admin'), (req, res) => {
  const db = getDb();
  const logs = db.prepare(`
    SELECT il.*, u.full_name as imported_by_name
    FROM import_logs il
    JOIN users u ON il.imported_by = u.id
    ORDER BY il.imported_at DESC
    LIMIT 20
  `).all();

  const divisions = db.prepare('SELECT * FROM divisions ORDER BY name').all();
  const personnel = db.prepare(`
    SELECT p.*, d.name as division_name
    FROM personnel p
    LEFT JOIN divisions d ON p.division_id = d.id
    ORDER BY p.name
  `).all();
  const categories = db.prepare('SELECT * FROM categories ORDER BY name').all();

  res.render('imports/index', { title: 'Import Data', logs, divisions, personnel, categories });
});

// === FILE IMPORTS ===

// Import items from file
router.post('/imports/items', requireRole('admin'), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      req.flash('error', 'Please select a file');
      return res.redirect('/imports');
    }
    const count = await importItems(req.file.path, req.session.user.id);
    const db = getDb();
    db.prepare('INSERT INTO import_logs (type, filename, records_count, imported_by) VALUES (?, ?, ?, ?)')
      .run('items', req.file.originalname, count, req.session.user.id);
    req.flash('success', `Successfully imported ${count} items`);
    res.redirect('/imports');
  } catch (err) {
    req.flash('error', 'Import failed: ' + err.message);
    res.redirect('/imports');
  }
});

// Import divisions from file
router.post('/imports/divisions', requireRole('admin'), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      req.flash('error', 'Please select a file');
      return res.redirect('/imports');
    }
    const count = await importDivisions(req.file.path);
    const db = getDb();
    db.prepare('INSERT INTO import_logs (type, filename, records_count, imported_by) VALUES (?, ?, ?, ?)')
      .run('divisions', req.file.originalname, count, req.session.user.id);
    req.flash('success', `Successfully imported ${count} divisions`);
    res.redirect('/imports');
  } catch (err) {
    req.flash('error', 'Import failed: ' + err.message);
    res.redirect('/imports');
  }
});

// Import personnel from file
router.post('/imports/personnel', requireRole('admin'), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      req.flash('error', 'Please select a file');
      return res.redirect('/imports');
    }
    const count = await importPersonnel(req.file.path);
    const db = getDb();
    db.prepare('INSERT INTO import_logs (type, filename, records_count, imported_by) VALUES (?, ?, ?, ?)')
      .run('personnel', req.file.originalname, count, req.session.user.id);
    req.flash('success', `Successfully imported ${count} personnel`);
    res.redirect('/imports');
  } catch (err) {
    req.flash('error', 'Import failed: ' + err.message);
    res.redirect('/imports');
  }
});

// === MANUAL INPUT ===

// Manually add a single item
router.post('/imports/items/manual', requireRole('admin'), (req, res) => {
  const db = getDb();
  const { name, category_id, description, asset_tag, serial_number, location, condition, notes } = req.body;

  if (!name || !category_id) {
    req.flash('error', 'Item name and category are required');
    return res.redirect('/imports');
  }

  db.prepare(`
    INSERT INTO items (category_id, name, description, asset_tag, serial_number, location, condition, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(category_id, name, description || '', asset_tag || '', serial_number || '', location || '', condition || 'good', notes || '');

  req.flash('success', `Item "${name}" added successfully`);
  res.redirect('/imports');
});

// Manually add a single division
router.post('/imports/divisions/manual', requireRole('admin'), (req, res) => {
  const db = getDb();
  const { name, department } = req.body;

  if (!name) {
    req.flash('error', 'Division name is required');
    return res.redirect('/imports');
  }

  // Check for duplicate
  const existing = db.prepare('SELECT id FROM divisions WHERE name = ?').get(name);
  if (existing) {
    req.flash('error', `Division "${name}" already exists`);
    return res.redirect('/imports');
  }

  db.prepare('INSERT INTO divisions (name, department) VALUES (?, ?)').run(name, department || '');
  req.flash('success', `Division "${name}" added`);
  res.redirect('/imports');
});

// Manually add a single person
router.post('/imports/personnel/manual', requireRole('admin'), (req, res) => {
  const db = getDb();
  const { name, division_id, employee_id } = req.body;

  if (!name) {
    req.flash('error', 'Person name is required');
    return res.redirect('/imports');
  }

  db.prepare('INSERT INTO personnel (name, division_id, employee_id) VALUES (?, ?, ?)')
    .run(name, division_id || null, employee_id || '');

  req.flash('success', `"${name}" added to personnel`);
  res.redirect('/imports');
});

// === TEMPLATES ===

router.get('/imports/template/:type', requireRole('admin'), async (req, res) => {
  try {
    const workbook = await generateTemplate(req.params.type);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=${req.params.type}-template.xlsx`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    req.flash('error', 'Failed to generate template');
    res.redirect('/imports');
  }
});

// === DELETE ===

router.post('/imports/divisions/:id/delete', requireRole('admin'), (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM divisions WHERE id = ?').run(req.params.id);
  req.flash('success', 'Division deleted');
  res.redirect('/imports');
});

router.post('/imports/personnel/:id/delete', requireRole('admin'), (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM personnel WHERE id = ?').run(req.params.id);
  req.flash('success', 'Personnel removed');
  res.redirect('/imports');
});

module.exports = router;
