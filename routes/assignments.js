const express = require('express');
const { getDb, updateOverdueAssignments } = require('../db/schema');
const { requireLogin, requireRole } = require('../middleware/auth');

const router = express.Router();

// List assignments
router.get('/assignments', requireLogin, (req, res) => {
  const db = getDb();
  updateOverdueAssignments();

  const { status, search, page } = req.query;
  const perPage = 25;
  const currentPage = parseInt(page) || 1;
  const offset = (currentPage - 1) * perPage;

  let where = [];
  let params = [];

  if (status) {
    where.push('a.status = ?');
    params.push(status);
  }
  if (search) {
    where.push('(i.name LIKE ? OR i.asset_tag LIKE ? OR a.notes LIKE ?)');
    const term = `%${search}%`;
    params.push(term, term, term);
  }

  const whereClause = where.length > 0 ? 'WHERE ' + where.join(' AND ') : '';

  const total = db.prepare(`
    SELECT COUNT(*) as cnt FROM assignments a
    JOIN items i ON a.item_id = i.id
    ${whereClause}
  `).get(...params).cnt;
  const totalPages = Math.ceil(total / perPage);

  const assignments = db.prepare(`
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
    ${whereClause}
    ORDER BY a.created_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, perPage, offset);

  res.render('assignments/list', {
    title: 'Assignments',
    assignments,
    filters: { status, search },
    currentPage,
    totalPages,
    total
  });
});

// Create assignment form
router.get('/assignments/create', requireLogin, (req, res) => {
  const db = getDb();
  const categories = db.prepare('SELECT * FROM categories ORDER BY name').all();
  res.render('assignments/create', { title: 'New Assignment', categories });
});

// API: get AVAILABLE items by category (only items not currently assigned)
router.get('/api/items-by-category/:categoryId', requireLogin, (req, res) => {
  const db = getDb();
  const items = db.prepare(`
    SELECT id, name, asset_tag, serial_number, location, condition FROM items
    WHERE category_id = ? AND status = 'available'
    ORDER BY name
  `).all(req.params.categoryId);
  res.json(items);
});

// API: get assignees by type
router.get('/api/assignees/:type', requireLogin, (req, res) => {
  const db = getDb();
  if (req.params.type === 'division') {
    const divisions = db.prepare('SELECT id, name, department FROM divisions ORDER BY name').all();
    res.json(divisions);
  } else if (req.params.type === 'personal') {
    const personnel = db.prepare(`
      SELECT p.id, p.name, p.employee_id, d.name as division_name
      FROM personnel p
      LEFT JOIN divisions d ON p.division_id = d.id
      ORDER BY p.name
    `).all();
    res.json(personnel);
  } else {
    res.json([]);
  }
});

// Create assignment (1 item = 1 assignment, no quantity)
router.post('/assignments/create', requireLogin, (req, res) => {
  const db = getDb();
  const { item_id, assigned_to_type, assigned_to_id, assign_date, return_date, notes } = req.body;

  const item = db.prepare('SELECT * FROM items WHERE id = ?').get(item_id);
  if (!item) {
    req.flash('error', 'Item not found');
    return res.redirect('/assignments/create');
  }
  if (item.status !== 'available') {
    req.flash('error', 'Item is not available for assignment');
    return res.redirect('/assignments/create');
  }

  const transaction = db.transaction(() => {
    db.prepare(`
      INSERT INTO assignments (item_id, assigned_to_type, assigned_to_id, assign_date, return_date, assigned_by, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(item_id, assigned_to_type, assigned_to_id, assign_date, return_date || null, req.session.user.id, notes || '');

    // Mark item as assigned
    db.prepare("UPDATE items SET status = 'assigned', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(item_id);
  });

  transaction();

  req.flash('success', `"${item.name}" assigned successfully`);
  res.redirect('/assignments');
});

// Assignment detail
router.get('/assignments/:id', requireLogin, (req, res) => {
  const db = getDb();
  const assignment = db.prepare(`
    SELECT a.*,
      i.name as item_name, i.asset_tag as item_asset_tag, i.serial_number as item_serial,
      i.location as item_location, i.condition as item_condition,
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
    WHERE a.id = ?
  `).get(req.params.id);

  if (!assignment) {
    req.flash('error', 'Assignment not found');
    return res.redirect('/assignments');
  }

  res.render('assignments/detail', { title: 'Assignment Detail', assignment });
});

// Return assignment
router.post('/assignments/:id/return', requireLogin, (req, res) => {
  const db = getDb();
  const assignment = db.prepare('SELECT * FROM assignments WHERE id = ?').get(req.params.id);

  if (!assignment || assignment.status === 'returned') {
    req.flash('error', 'Assignment not found or already returned');
    return res.redirect('/assignments');
  }

  const transaction = db.transaction(() => {
    db.prepare(`
      UPDATE assignments SET status = 'returned', returned_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(req.params.id);

    // Mark item as available again
    db.prepare("UPDATE items SET status = 'available', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(assignment.item_id);
  });

  transaction();

  req.flash('success', 'Item returned successfully');
  res.redirect('/assignments');
});

module.exports = router;
