const express = require('express');
const { getDb } = require('../db/schema');
const { requireLogin, requireRole } = require('../middleware/auth');

const router = express.Router();

// List all items with search/filter
router.get('/inventory', requireLogin, (req, res) => {
  const db = getDb();
  const { category, search, status, location, page } = req.query;
  const perPage = 25;
  const currentPage = parseInt(page) || 1;
  const offset = (currentPage - 1) * perPage;

  let where = [];
  let params = [];

  if (category) {
    where.push('i.category_id = ?');
    params.push(category);
  }
  if (search) {
    where.push('(i.name LIKE ? OR i.asset_tag LIKE ? OR i.serial_number LIKE ? OR i.description LIKE ?)');
    const term = `%${search}%`;
    params.push(term, term, term, term);
  }
  if (status) {
    where.push('i.status = ?');
    params.push(status);
  }
  if (location) {
    where.push('i.location LIKE ?');
    params.push(`%${location}%`);
  }

  const whereClause = where.length > 0 ? 'WHERE ' + where.join(' AND ') : '';

  const total = db.prepare(`SELECT COUNT(*) as cnt FROM items i ${whereClause}`).get(...params).cnt;
  const totalPages = Math.ceil(total / perPage);

  const items = db.prepare(`
    SELECT i.*, c.name as category_name, c.type as category_type,
      (SELECT CASE
        WHEN a.assigned_to_type = 'division' THEN (SELECT name FROM divisions WHERE id = a.assigned_to_id)
        WHEN a.assigned_to_type = 'personal' THEN (SELECT name FROM personnel WHERE id = a.assigned_to_id)
      END
      FROM assignments a WHERE a.item_id = i.id AND a.status IN ('active','overdue') LIMIT 1) as current_assignee
    FROM items i
    JOIN categories c ON i.category_id = c.id
    ${whereClause}
    ORDER BY c.name, i.name ASC
    LIMIT ? OFFSET ?
  `).all(...params, perPage, offset);

  const categories = db.prepare('SELECT * FROM categories ORDER BY name').all();

  // Get unique locations for filter dropdown
  const locations = db.prepare("SELECT DISTINCT location FROM items WHERE location != '' ORDER BY location").all();

  res.render('inventory/list', {
    title: 'Inventory',
    items,
    categories,
    locations,
    filters: { category, search, status, location },
    currentPage,
    totalPages,
    total
  });
});

// Item detail - click to see everything
router.get('/inventory/:id', requireLogin, (req, res) => {
  const db = getDb();
  const item = db.prepare(`
    SELECT i.*, c.name as category_name, c.type as category_type
    FROM items i
    JOIN categories c ON i.category_id = c.id
    WHERE i.id = ?
  `).get(req.params.id);

  if (!item) {
    req.flash('error', 'Item not found');
    return res.redirect('/inventory');
  }

  // Full assignment history for this item
  const assignments = db.prepare(`
    SELECT a.*,
      u.full_name as assigned_by_name,
      CASE
        WHEN a.assigned_to_type = 'division' THEN (SELECT name FROM divisions WHERE id = a.assigned_to_id)
        WHEN a.assigned_to_type = 'personal' THEN (SELECT name FROM personnel WHERE id = a.assigned_to_id)
      END as assignee_name
    FROM assignments a
    JOIN users u ON a.assigned_by = u.id
    WHERE a.item_id = ?
    ORDER BY a.created_at DESC
  `).all(req.params.id);

  // Current active assignment
  const currentAssignment = assignments.find(a => a.status === 'active' || a.status === 'overdue') || null;

  res.render('inventory/detail', { title: item.name, item, assignments, currentAssignment });
});

// Add item form
router.get('/inventory-add', requireRole('admin'), (req, res) => {
  const db = getDb();
  const categories = db.prepare('SELECT * FROM categories ORDER BY name').all();
  res.render('inventory/form', { title: 'Add Item', item: null, categories });
});

// Create item
router.post('/inventory-add', requireRole('admin'), (req, res) => {
  const db = getDb();
  const { name, category_id, description, asset_tag, serial_number, location, condition, notes } = req.body;

  db.prepare(`
    INSERT INTO items (category_id, name, description, asset_tag, serial_number, location, condition, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(category_id, name, description || '', asset_tag || '', serial_number || '', location || '', condition || 'good', notes || '');

  req.flash('success', `Item "${name}" added successfully`);
  res.redirect('/inventory');
});

// Edit item form
router.get('/inventory/:id/edit', requireRole('admin'), (req, res) => {
  const db = getDb();
  const item = db.prepare('SELECT * FROM items WHERE id = ?').get(req.params.id);
  if (!item) {
    req.flash('error', 'Item not found');
    return res.redirect('/inventory');
  }
  const categories = db.prepare('SELECT * FROM categories ORDER BY name').all();
  res.render('inventory/form', { title: 'Edit Item', item, categories });
});

// Update item
router.post('/inventory/:id/edit', requireRole('admin'), (req, res) => {
  const db = getDb();
  const { name, category_id, description, asset_tag, serial_number, location, condition, status, notes } = req.body;

  db.prepare(`
    UPDATE items SET category_id = ?, name = ?, description = ?, asset_tag = ?, serial_number = ?,
    location = ?, condition = ?, status = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(category_id, name, description || '', asset_tag || '', serial_number || '', location || '', condition || 'good', status || 'available', notes || '', req.params.id);

  req.flash('success', `Item "${name}" updated`);
  res.redirect(`/inventory/${req.params.id}`);
});

// Delete item
router.post('/inventory/:id/delete', requireRole('admin'), (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM items WHERE id = ?').run(req.params.id);
  req.flash('success', 'Item deleted');
  res.redirect('/inventory');
});

module.exports = router;
