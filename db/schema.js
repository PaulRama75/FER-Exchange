const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');

const DB_PATH = path.join(__dirname, '..', 'data', 'inventory.db');

let db;

function getDb() {
  if (!db) {
    const dir = path.dirname(DB_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
  }
  return db;
}

function initializeDb() {
  const db = getDb();

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'user')),
      full_name TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL CHECK(type IN ('office', 'job', 'it', 'custom')),
      created_by INTEGER REFERENCES users(id),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      asset_tag TEXT DEFAULT '',
      serial_number TEXT DEFAULT '',
      location TEXT DEFAULT '',
      condition TEXT NOT NULL DEFAULT 'good' CHECK(condition IN ('new', 'good', 'fair', 'poor', 'damaged')),
      status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available', 'assigned', 'maintenance', 'retired')),
      notes TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS divisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      department TEXT DEFAULT '',
      imported_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS personnel (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      division_id INTEGER REFERENCES divisions(id) ON DELETE SET NULL,
      employee_id TEXT DEFAULT '',
      imported_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      assigned_to_type TEXT NOT NULL CHECK(assigned_to_type IN ('division', 'personal')),
      assigned_to_id INTEGER NOT NULL,
      assign_date TEXT NOT NULL,
      return_date TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'returned', 'overdue')),
      assigned_by INTEGER NOT NULL REFERENCES users(id),
      notes TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      returned_at DATETIME
    );

    CREATE TABLE IF NOT EXISTS import_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK(type IN ('items', 'divisions', 'personnel')),
      filename TEXT NOT NULL,
      records_count INTEGER DEFAULT 0,
      imported_by INTEGER REFERENCES users(id),
      imported_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Seed admin user
  const adminExists = db.prepare('SELECT id FROM users WHERE role = ?').get('admin');
  if (!adminExists) {
    const hash = bcrypt.hashSync('admin123', 10);
    db.prepare('INSERT INTO users (username, password_hash, role, full_name) VALUES (?, ?, ?, ?)')
      .run('admin', hash, 'admin', 'System Administrator');
    console.log('Default admin created: admin / admin123');
  }

  // Seed default categories
  const catCount = db.prepare('SELECT COUNT(*) as cnt FROM categories').get();
  if (catCount.cnt === 0) {
    const insertCat = db.prepare('INSERT INTO categories (name, type) VALUES (?, ?)');
    insertCat.run('Office Supplies', 'office');
    insertCat.run('Job/Field Supplies', 'job');
    insertCat.run('IT Equipment', 'it');
    console.log('Default categories created');
  }

  return db;
}

function updateOverdueAssignments() {
  const db = getDb();
  db.prepare(`
    UPDATE assignments
    SET status = 'overdue'
    WHERE status = 'active'
    AND return_date IS NOT NULL
    AND return_date < date('now')
  `).run();
}

module.exports = { getDb, initializeDb, updateOverdueAssignments };
