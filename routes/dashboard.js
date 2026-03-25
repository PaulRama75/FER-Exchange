const express = require('express');
const { getDb, updateOverdueAssignments } = require('../db/schema');
const { requireLogin } = require('../middleware/auth');

const router = express.Router();

router.get('/dashboard', requireLogin, (req, res) => {
  const db = getDb();

  updateOverdueAssignments();

  const totalItems = db.prepare('SELECT COUNT(*) as cnt FROM items').get().cnt;
  const availableItems = db.prepare("SELECT COUNT(*) as cnt FROM items WHERE status = 'available'").get().cnt;
  const assignedItems = db.prepare("SELECT COUNT(*) as cnt FROM items WHERE status = 'assigned'").get().cnt;
  const activeAssignments = db.prepare("SELECT COUNT(*) as cnt FROM assignments WHERE status = 'active'").get().cnt;
  const overdueAssignments = db.prepare("SELECT COUNT(*) as cnt FROM assignments WHERE status = 'overdue'").get().cnt;

  // Category breakdown with item counts
  const categoryStats = db.prepare(`
    SELECT c.name, c.type, c.id,
      COUNT(i.id) as item_count,
      SUM(CASE WHEN i.status = 'available' THEN 1 ELSE 0 END) as available_count,
      SUM(CASE WHEN i.status = 'assigned' THEN 1 ELSE 0 END) as assigned_count
    FROM categories c
    LEFT JOIN items i ON c.id = i.category_id
    GROUP BY c.id
    ORDER BY c.name
  `).all();

  // Location summary
  const locationStats = db.prepare(`
    SELECT
      CASE WHEN location = '' OR location IS NULL THEN 'Unspecified' ELSE location END as loc,
      COUNT(*) as item_count,
      SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) as available_count,
      SUM(CASE WHEN status = 'assigned' THEN 1 ELSE 0 END) as assigned_count
    FROM items
    GROUP BY loc
    ORDER BY item_count DESC
  `).all();

  // Recent assignments
  const recentAssignments = db.prepare(`
    SELECT a.*,
      i.name as item_name, i.asset_tag,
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
    ORDER BY a.created_at DESC
    LIMIT 10
  `).all();

  // Items in poor/damaged condition
  const maintenanceItems = db.prepare(`
    SELECT i.*, c.name as category_name
    FROM items i
    JOIN categories c ON i.category_id = c.id
    WHERE i.condition IN ('poor', 'damaged')
    ORDER BY i.condition DESC, i.name
    LIMIT 10
  `).all();

  res.render('dashboard', {
    title: 'Dashboard',
    totalItems,
    availableItems,
    assignedItems,
    activeAssignments,
    overdueAssignments,
    categoryStats,
    locationStats,
    recentAssignments,
    maintenanceItems
  });
});

module.exports = router;
