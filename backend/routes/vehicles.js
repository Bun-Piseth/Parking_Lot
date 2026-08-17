// routes/vehicles.js
const { db } = require('../db');
const { sendJSON, readJSONBody } = require('../utils/http');

// GET /api/vehicles -> current user's vehicles (admins see all)
function listVehicles(req, res, user) {
  const vehicles = user.role === 'admin'
    ? db.prepare(`
        SELECT v.*, u.full_name AS owner_name, u.email AS owner_email
        FROM vehicles v JOIN users u ON u.id = v.user_id
        ORDER BY v.created_at DESC
      `).all()
    : db.prepare('SELECT * FROM vehicles WHERE user_id = ? ORDER BY created_at DESC').all(user.id);

  return sendJSON(res, 200, { vehicles });
}

// POST /api/vehicles
async function createVehicle(req, res, user) {
  const body = await readJSONBody(req);
  const { plate_number, vehicle_type = 'car', make_model, color } = body;
  if (!plate_number) return sendJSON(res, 400, { error: 'plate_number is required' });

  const existing = db.prepare('SELECT id FROM vehicles WHERE plate_number = ?').get(plate_number.toUpperCase());
  if (existing) return sendJSON(res, 409, { error: 'A vehicle with this plate number is already registered' });

  const result = db.prepare(`
    INSERT INTO vehicles (user_id, plate_number, vehicle_type, make_model, color) VALUES (?, ?, ?, ?, ?)
  `).run(user.id, plate_number.toUpperCase(), vehicle_type, make_model || null, color || null);

  const vehicle = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(result.lastInsertRowid);
  return sendJSON(res, 201, { vehicle });
}

// DELETE /api/vehicles/:id
function deleteVehicle(req, res, user, id) {
  const vehicle = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id);
  if (!vehicle) return sendJSON(res, 404, { error: 'Vehicle not found' });
  if (vehicle.user_id !== user.id && user.role !== 'admin') {
    return sendJSON(res, 403, { error: 'You do not own this vehicle' });
  }
  const active = db.prepare(`SELECT id FROM parking_sessions WHERE vehicle_id = ? AND status IN ('active','reserved')`).get(id);
  if (active) return sendJSON(res, 409, { error: 'Cannot remove a vehicle that is currently parked or reserved' });

  db.prepare('DELETE FROM vehicles WHERE id = ?').run(id);
  return sendJSON(res, 200, { ok: true });
}

module.exports = { listVehicles, createVehicle, deleteVehicle };
