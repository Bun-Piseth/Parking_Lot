// routes/dashboard.js
const { db } = require('../db');
const { sendJSON } = require('../utils/http');

function getStats(req, res, user) {
  const totals = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM parking_slots) AS total_slots,
      (SELECT COUNT(*) FROM parking_slots WHERE status = 'available') AS available_slots,
      (SELECT COUNT(*) FROM parking_slots WHERE status = 'occupied') AS occupied_slots,
      (SELECT COUNT(*) FROM parking_slots WHERE status = 'reserved') AS reserved_slots,
      (SELECT COUNT(*) FROM parking_lots) AS total_lots
  `).get();

  const revenueToday = db.prepare(`
    SELECT COALESCE(SUM(fee), 0) AS total
    FROM parking_sessions
    WHERE status = 'completed' AND date(exit_time) = date('now')
  `).get();

  const myActive = db.prepare(`
    SELECT ps.*, v.plate_number, s.code AS slot_code, l.name AS lot_name
    FROM parking_sessions ps
    JOIN vehicles v ON v.id = ps.vehicle_id
    JOIN parking_slots s ON s.id = ps.slot_id
    JOIN parking_lots l ON l.id = s.lot_id
    WHERE ps.user_id = ? AND ps.status IN ('active', 'reserved')
    ORDER BY ps.created_at DESC
  `).all(user.id);

  return sendJSON(res, 200, {
    totals,
    revenue_today: revenueToday.total,
    my_active_sessions: myActive,
  });
}

module.exports = { getStats };
