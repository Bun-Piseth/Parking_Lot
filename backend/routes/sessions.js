// routes/sessions.js
// Core parking workflow: reserve a slot ahead of time, check in ("park"),
// check out ("leave"), and view history.
const { db } = require('../db');
const { sendJSON, readJSONBody } = require('../utils/http');

function ownsVehicle(userId, vehicleId) {
  return !!db.prepare('SELECT id FROM vehicles WHERE id = ? AND user_id = ?').get(vehicleId, userId);
}

// POST /api/sessions/park  { vehicle_id, slot_id }
// Immediately occupies a slot (walk-up parking).
async function parkVehicle(req, res, user) {
  const body = await readJSONBody(req);
  const { vehicle_id, slot_id } = body;
  if (!vehicle_id || !slot_id) return sendJSON(res, 400, { error: 'vehicle_id and slot_id are required' });

  if (user.role !== 'admin' && !ownsVehicle(user.id, vehicle_id)) {
    return sendJSON(res, 403, { error: 'You do not own this vehicle' });
  }

  const slot = db.prepare('SELECT * FROM parking_slots WHERE id = ?').get(slot_id);
  if (!slot) return sendJSON(res, 404, { error: 'Slot not found' });
  if (slot.status !== 'available') return sendJSON(res, 409, { error: `Slot ${slot.code} is not available` });

  const alreadyParked = db.prepare(`
    SELECT id FROM parking_sessions WHERE vehicle_id = ? AND status = 'active'
  `).get(vehicle_id);
  if (alreadyParked) return sendJSON(res, 409, { error: 'This vehicle is already parked somewhere' });

  const result = db.prepare(`
    INSERT INTO parking_sessions (user_id, vehicle_id, slot_id, status, entry_time)
    VALUES (?, ?, ?, 'active', datetime('now'))
  `).run(user.id, vehicle_id, slot_id);

  db.prepare(`UPDATE parking_slots SET status = 'occupied' WHERE id = ?`).run(slot_id);

  const session = db.prepare('SELECT * FROM parking_sessions WHERE id = ?').get(result.lastInsertRowid);
  return sendJSON(res, 201, { session });
}

// POST /api/sessions/:id/checkout
// Ends an active session, frees the slot, and computes the fee.
function checkout(req, res, user, id) {
  const session = db.prepare('SELECT * FROM parking_sessions WHERE id = ?').get(id);
  if (!session) return sendJSON(res, 404, { error: 'Session not found' });
  if (session.user_id !== user.id && user.role !== 'admin') {
    return sendJSON(res, 403, { error: 'This is not your parking session' });
  }
  if (session.status !== 'active') return sendJSON(res, 409, { error: 'Session is not currently active' });

  const slot = db.prepare('SELECT * FROM parking_slots WHERE id = ?').get(session.slot_id);
  const lot = db.prepare('SELECT * FROM parking_lots WHERE id = ?').get(slot.lot_id);

  const entry = new Date(session.entry_time + 'Z');
  const exit = new Date();
  const hoursParked = Math.max((exit - entry) / (1000 * 60 * 60), 1 / 60); // minimum 1 minute billed
  const fee = Math.ceil(hoursParked * 4) / 4 * lot.rate_per_hr; // rounded up to nearest 15 minutes

  db.prepare(`
    UPDATE parking_sessions SET status = 'completed', exit_time = datetime('now'), fee = ? WHERE id = ?
  `).run(Math.round(fee * 100) / 100, id);

  db.prepare(`UPDATE parking_slots SET status = 'available' WHERE id = ?`).run(session.slot_id);

  const updated = db.prepare('SELECT * FROM parking_sessions WHERE id = ?').get(id);
  return sendJSON(res, 200, { session: updated });
}

// POST /api/sessions/reserve  { vehicle_id, slot_id, reserved_for }
function reserveSlot(req, res, user) {
  return readJSONBody(req).then((body) => {
    const { vehicle_id, slot_id, reserved_for } = body;
    if (!vehicle_id || !slot_id) return sendJSON(res, 400, { error: 'vehicle_id and slot_id are required' });
    if (user.role !== 'admin' && !ownsVehicle(user.id, vehicle_id)) {
      return sendJSON(res, 403, { error: 'You do not own this vehicle' });
    }

    const slot = db.prepare('SELECT * FROM parking_slots WHERE id = ?').get(slot_id);
    if (!slot) return sendJSON(res, 404, { error: 'Slot not found' });
    if (slot.status !== 'available') return sendJSON(res, 409, { error: `Slot ${slot.code} is not available` });

    const result = db.prepare(`
      INSERT INTO parking_sessions (user_id, vehicle_id, slot_id, status, reserved_for)
      VALUES (?, ?, ?, 'reserved', ?)
    `).run(user.id, vehicle_id, slot_id, reserved_for || null);

    db.prepare(`UPDATE parking_slots SET status = 'reserved' WHERE id = ?`).run(slot_id);

    const session = db.prepare('SELECT * FROM parking_sessions WHERE id = ?').get(result.lastInsertRowid);
    return sendJSON(res, 201, { session });
  });
}

// POST /api/sessions/:id/cancel  -> cancel a reservation before check-in
function cancelReservation(req, res, user, id) {
  const session = db.prepare('SELECT * FROM parking_sessions WHERE id = ?').get(id);
  if (!session) return sendJSON(res, 404, { error: 'Session not found' });
  if (session.user_id !== user.id && user.role !== 'admin') {
    return sendJSON(res, 403, { error: 'This is not your reservation' });
  }
  if (session.status !== 'reserved') return sendJSON(res, 409, { error: 'Only pending reservations can be cancelled' });

  db.prepare(`UPDATE parking_sessions SET status = 'cancelled' WHERE id = ?`).run(id);
  db.prepare(`UPDATE parking_slots SET status = 'available' WHERE id = ?`).run(session.slot_id);

  const updated = db.prepare('SELECT * FROM parking_sessions WHERE id = ?').get(id);
  return sendJSON(res, 200, { session: updated });
}

// POST /api/sessions/:id/checkin -> convert a reservation into an active (parked) session
function checkinReservation(req, res, user, id) {
  const session = db.prepare('SELECT * FROM parking_sessions WHERE id = ?').get(id);
  if (!session) return sendJSON(res, 404, { error: 'Session not found' });
  if (session.user_id !== user.id && user.role !== 'admin') {
    return sendJSON(res, 403, { error: 'This is not your reservation' });
  }
  if (session.status !== 'reserved') return sendJSON(res, 409, { error: 'Session is not a pending reservation' });

  db.prepare(`UPDATE parking_sessions SET status = 'active', entry_time = datetime('now') WHERE id = ?`).run(id);
  db.prepare(`UPDATE parking_slots SET status = 'occupied' WHERE id = ?`).run(session.slot_id);

  const updated = db.prepare('SELECT * FROM parking_sessions WHERE id = ?').get(id);
  return sendJSON(res, 200, { session: updated });
}

// GET /api/sessions -> history (own sessions, or all for admin)
function listSessions(req, res, user) {
  const rows = user.role === 'admin'
    ? db.prepare(`
        SELECT ps.*, v.plate_number, v.vehicle_type, s.code AS slot_code, l.name AS lot_name, u.full_name AS owner_name
        FROM parking_sessions ps
        JOIN vehicles v ON v.id = ps.vehicle_id
        JOIN parking_slots s ON s.id = ps.slot_id
        JOIN parking_lots l ON l.id = s.lot_id
        JOIN users u ON u.id = ps.user_id
        ORDER BY ps.created_at DESC
        LIMIT 200
      `).all()
    : db.prepare(`
        SELECT ps.*, v.plate_number, v.vehicle_type, s.code AS slot_code, l.name AS lot_name
        FROM parking_sessions ps
        JOIN vehicles v ON v.id = ps.vehicle_id
        JOIN parking_slots s ON s.id = ps.slot_id
        JOIN parking_lots l ON l.id = s.lot_id
        WHERE ps.user_id = ?
        ORDER BY ps.created_at DESC
        LIMIT 200
      `).all(user.id);

  return sendJSON(res, 200, { sessions: rows });
}

module.exports = {
  parkVehicle, checkout, reserveSlot, cancelReservation, checkinReservation, listSessions,
};
