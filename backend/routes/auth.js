// routes/auth.js
const crypto = require('node:crypto');
const { db, hashPassword } = require('../db');
const { sendJSON, readJSONBody } = require('../utils/http');
const { getUserFromRequest } = require('../utils/auth-middleware');

const SESSION_DAYS = 7;

function publicUser(u) {
  const { password_hash, password_salt, ...rest } = u;
  return rest;
}

async function handleRegister(req, res) {
  const body = await readJSONBody(req);
  const { full_name, email, password, university_id, role } = body;

  if (!full_name || !email || !password) {
    return sendJSON(res, 400, { error: 'full_name, email and password are required' });
  }
  if (password.length < 6) {
    return sendJSON(res, 400, { error: 'password must be at least 6 characters' });
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email.toLowerCase());
  if (existing) return sendJSON(res, 409, { error: 'An account with this email already exists' });

  const { hash, salt } = hashPassword(password);
  // Only allow self-registration as student/staff — never admin.
  const safeRole = role === 'staff' ? 'staff' : 'student';

  const result = db.prepare(`
    INSERT INTO users (full_name, email, password_hash, password_salt, role, university_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(full_name, email.toLowerCase(), hash, salt, safeRole, university_id || null);

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
  return sendJSON(res, 201, { user: publicUser(user) });
}

async function handleLogin(req, res) {
  const body = await readJSONBody(req);
  const { email, password } = body;
  if (!email || !password) return sendJSON(res, 400, { error: 'email and password are required' });

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase());
  if (!user) return sendJSON(res, 401, { error: 'Invalid email or password' });

  const { hash } = hashPassword(password, user.password_salt);
  if (hash !== user.password_hash) {
    return sendJSON(res, 401, { error: 'Invalid email or password' });
  }

  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, user.id, expires);

  return sendJSON(res, 200, { token, user: publicUser(user) });
}

async function handleLogout(req, res) {
  const header = req.headers['authorization'] || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  return sendJSON(res, 200, { ok: true });
}

async function handleMe(req, res) {
  const user = getUserFromRequest(req);
  if (!user) return sendJSON(res, 401, { error: 'Not authenticated' });
  return sendJSON(res, 200, { user });
}

module.exports = { handleRegister, handleLogin, handleLogout, handleMe };
