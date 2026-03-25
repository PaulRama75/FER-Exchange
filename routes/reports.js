const express = require('express');
const { getDb, updateOverdueAssignments } = require('../db/schema');
const { requireLogin } = require('../middleware/auth');
const { generateInventoryExcel, generateAssignmentsExcel } = require('../services/exportService');

const router = express.Router();

router.get('/reports', requireLogin, (req, res) => {
  const db = getDb();
  updateOverdueAssignments();

  const totalItems = db.prepare('SELECT COUNT(*) as cnt FROM items').get().cnt;
  const availableItems = db.prepare("SELECT COUNT(*) as cnt FROM items WHERE status = 'available'").get().cnt;
  const activeAssignments = db.prepare("SELECT COUNT(*) as cnt FROM assignments WHERE status = 'active'").get().cnt;
  const overdueAssignments = db.prepare("SELECT COUNT(*) as cnt FROM assignments WHERE status = 'overdue'").get().cnt;

  const categoryBreakdown = db.prepare(`
    SELECT c.name, COUNT(i.id) as item_count,
      SUM(CASE WHEN i.status = 'available' THEN 1 ELSE 0 END) as available_count,
      SUM(CASE WHEN i.status = 'assigned' THEN 1 ELSE 0 END) as assigned_count
    FROM categories c
    LEFT JOIN items i ON c.id = i.category_id
    GROUP BY c.id
    ORDER BY c.name
  `).all();

  res.render('reports/index', {
    title: 'Reports',
    totalItems,
    availableItems,
    activeAssignments,
    overdueAssignments,
    categoryBreakdown
  });
});

// Export inventory as Excel
router.get('/reports/export/inventory', requireLogin, async (req, res) => {
  try {
    const workbook = await generateInventoryExcel();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=inventory-report.xlsx');
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    req.flash('error', 'Failed to generate report: ' + err.message);
    res.redirect('/reports');
  }
});

// Export assignments as Excel
router.get('/reports/export/assignments', requireLogin, async (req, res) => {
  try {
    const status = req.query.status || null;
    const workbook = await generateAssignmentsExcel(status);
    const filename = status ? `assignments-${status}-report.xlsx` : 'assignments-report.xlsx';
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    req.flash('error', 'Failed to generate report: ' + err.message);
    res.redirect('/reports');
  }
});

module.exports = router;
