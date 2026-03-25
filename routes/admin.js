const express = require('express');
const bcrypt = require('bcryptjs');
const { getDb } = require('../db/schema');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

// --- User Management ---
router.get('/admin/users', requireRole('admin'), (req, res) => {
  const db = getDb();
  const users = db.prepare('SELECT id, username, role, full_name, created_at FROM users ORDER BY created_at DESC').all();
  res.render('admin/users', { title: 'User Management', users });
});

router.post('/admin/users', requireRole('admin'), (req, res) => {
  const db = getDb();
  const { username, password, role, full_name } = req.body;

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) {
    req.flash('error', 'Username already exists');
    return res.redirect('/admin/users');
  }

  const hash = bcrypt.hashSync(password, 10);
  db.prepare('INSERT INTO users (username, password_hash, role, full_name) VALUES (?, ?, ?, ?)')
    .run(username, hash, role, full_name || '');

  req.flash('success', `User "${username}" created`);
  res.redirect('/admin/users');
});

router.post('/admin/users/:id/update', requireRole('admin'), (req, res) => {
  const db = getDb();
  const { role, full_name, password } = req.body;

  if (password && password.trim()) {
    const hash = bcrypt.hashSync(password, 10);
    db.prepare('UPDATE users SET role = ?, full_name = ?, password_hash = ? WHERE id = ?')
      .run(role, full_name, hash, req.params.id);
  } else {
    db.prepare('UPDATE users SET role = ?, full_name = ? WHERE id = ?')
      .run(role, full_name, req.params.id);
  }

  req.flash('success', 'User updated');
  res.redirect('/admin/users');
});

router.post('/admin/users/:id/delete', requireRole('admin'), (req, res) => {
  const db = getDb();
  if (parseInt(req.params.id) === req.session.user.id) {
    req.flash('error', 'Cannot delete your own account');
    return res.redirect('/admin/users');
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
  req.flash('success', 'User deleted');
  res.redirect('/admin/users');
});

// --- Category Management ---
router.get('/admin/categories', requireRole('admin'), (req, res) => {
  const db = getDb();
  const categories = db.prepare(`
    SELECT c.*, COUNT(i.id) as item_count
    FROM categories c
    LEFT JOIN items i ON c.id = i.category_id
    GROUP BY c.id
    ORDER BY c.name
  `).all();
  res.render('admin/categories', { title: 'Category Management', categories });
});

router.post('/admin/categories', requireRole('admin'), (req, res) => {
  const db = getDb();
  const { name } = req.body;

  const existing = db.prepare('SELECT id FROM categories WHERE name = ?').get(name);
  if (existing) {
    req.flash('error', 'Category already exists');
    return res.redirect('/admin/categories');
  }

  db.prepare('INSERT INTO categories (name, type, created_by) VALUES (?, ?, ?)')
    .run(name, 'custom', req.session.user.id);

  req.flash('success', `Category "${name}" created`);
  res.redirect('/admin/categories');
});

router.post('/admin/categories/:id/update', requireRole('admin'), (req, res) => {
  const db = getDb();
  const { name } = req.body;
  db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(name, req.params.id);
  req.flash('success', 'Category updated');
  res.redirect('/admin/categories');
});

router.post('/admin/categories/:id/delete', requireRole('admin'), (req, res) => {
  const db = getDb();
  const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(req.params.id);

  if (!cat) {
    req.flash('error', 'Category not found');
    return res.redirect('/admin/categories');
  }

  const itemCount = db.prepare('SELECT COUNT(*) as cnt FROM items WHERE category_id = ?').get(req.params.id).cnt;
  if (itemCount > 0) {
    req.flash('error', `Cannot delete category with ${itemCount} items. Remove items first.`);
    return res.redirect('/admin/categories');
  }

  db.prepare('DELETE FROM categories WHERE id = ?').run(req.params.id);
  req.flash('success', 'Category deleted');
  res.redirect('/admin/categories');
});

module.exports = router;
