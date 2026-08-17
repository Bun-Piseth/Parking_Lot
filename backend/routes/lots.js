// routes/lots.js
const { db } = require('../db');
const { sendJSON, readJSONBody } = require('../utils/http');

// GET /api/lots  -> all lots with slot counts
function listLots(req, res) {
  const lots = db.prepare(`
    SELECT l.*,
      (SELECT COUNT(*) FROM parking_slots WHERE lot_id = l.id) AS total_slots,
      (SELECT COUNT(*) FROM parking_slots WHERE lot_id = l.id AND status = 'available') AS available_slots
    FROM parking_lots l
    ORDER BY l.name
  `).all();
  return sendJSON(res, 200, { lots });
}

// GET /api/lots/:id -> one lot with its full slot grid
function getLot(req, res, id) {
  const lot = db.prepare('SELECT * FROM parking_lots WHERE id = ?').get(id);
  if (!lot) return sendJSON(res, 404, { error: 'Lot not found' });

  const slots = db.prepare(`
    SELECT s.*,
      (SELECT ps.id FROM parking_sessions ps WHERE ps.slot_id = s.id AND ps.status IN ('active','reserved') LIMIT 1) AS active_session_id
    FROM parking_slots s
    WHERE s.lot_id = ?
    ORDER BY s.row_idx, s.col_idx
  `).all(id);

  return sendJSON(res, 200, { lot, slots });
}

// POST /api/lots  (admin) -> create a lot, optionally auto-generating a slot grid
async function createLot(req, res, user) {
  if (user.role !== 'admin') return sendJSON(res, 403, { error: 'Admin access required' });
  const body = await readJSONBody(req);
  const { name, location, rows = 1, cols = 10, rate_per_hr = 0.5 } = body;
  if (!name || !location) return sendJSON(res, 400, { error: 'name and location are required' });

  const result = db.prepare(`
    INSERT INTO parking_lots (name, location, rows, cols, rate_per_hr) VALUES (?, ?, ?, ?, ?)
  `).run(name, location, rows, cols, rate_per_hr);

  const lotId = result.lastInsertRowid;
  const prefix = name.trim()[0].toUpperCase() || 'L';
  const insertSlot = db.prepare(`
    INSERT INTO parking_slots (lot_id, code, row_idx, col_idx, slot_type, status) VALUES (?, ?, ?, ?, 'standard', 'available')
  `);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      insertSlot.run(lotId, `${prefix}${r + 1}-${c + 1}`, r, c);
    }
  }

  const lot = db.prepare('SELECT * FROM parking_lots WHERE id = ?').get(lotId);
  return sendJSON(res, 201, { lot });
}

// DELETE /api/lots/:id (admin)
function deleteLot(req, res, user, id) {
  if (user.role !== 'admin') return sendJSON(res, 403, { error: 'Admin access required' });
  const lot = db.prepare('SELECT * FROM parking_lots WHERE id = ?').get(id);
  if (!lot) return sendJSON(res, 404, { error: 'Lot not found' });
  db.prepare('DELETE FROM parking_lots WHERE id = ?').run(id);
  return sendJSON(res, 200, { ok: true });
}

// PATCH /api/slots/:id (admin) -> change slot type/status manually (e.g. maintenance)
async function updateSlot(req, res, user, id) {
  if (user.role !== 'admin') return sendJSON(res, 403, { error: 'Admin access required' });
  const slot = db.prepare('SELECT * FROM parking_slots WHERE id = ?').get(id);
  if (!slot) return sendJSON(res, 404, { error: 'Slot not found' });

  const body = await readJSONBody(req);
  const status = body.status || slot.status;
  const slot_type = body.slot_type || slot.slot_type;

  db.prepare('UPDATE parking_slots SET status = ?, slot_type = ? WHERE id = ?').run(status, slot_type, id);
  const updated = db.prepare('SELECT * FROM parking_slots WHERE id = ?').get(id);
  return sendJSON(res, 200, { slot: updated });
}

module.exports = { listLots, getLot, createLot, deleteLot, updateSlot };
