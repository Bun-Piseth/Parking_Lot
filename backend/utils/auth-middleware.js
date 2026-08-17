// utils/auth-middleware.js
const { db } = require('../db');

// Reads the "Authorization: Bearer <token>" header, checks it against the
// sessions table, and returns the associated user (or null).
function getUserFromRequest(req) {
  const header = req.headers['authorization'] || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return null;

  const session = db.prepare(`
    SELECT s.token, s.expires_at, u.*
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ?
  `).get(token);

  if (!session) return null;
  if (new Date(session.expires_at) < new Date()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }

  delete session.password_hash;
  delete session.password_salt;
  return session;
}

module.exports = { getUserFromRequest };
