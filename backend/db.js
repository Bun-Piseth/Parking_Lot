// db.js
// SQLite database layer for the University Parking System.
// Uses Node's built-in node:sqlite module (no external dependencies required).

const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'parking.db');
const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA foreign_keys = ON;');

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name     TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin','student','staff')) DEFAULT 'student',
  university_id TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS parking_lots (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  location    TEXT NOT NULL,
  rows        INTEGER NOT NULL DEFAULT 1,
  cols        INTEGER NOT NULL DEFAULT 10,
  rate_per_hr REAL NOT NULL DEFAULT 0.5,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS parking_slots (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  lot_id      INTEGER NOT NULL REFERENCES parking_lots(id) ON DELETE CASCADE,
  code        TEXT NOT NULL,
  row_idx     INTEGER NOT NULL,
  col_idx     INTEGER NOT NULL,
  slot_type   TEXT NOT NULL CHECK (slot_type IN ('standard','motorcycle','disabled','ev')) DEFAULT 'standard',
  status      TEXT NOT NULL CHECK (status IN ('available','occupied','reserved','disabled')) DEFAULT 'available',
  UNIQUE(lot_id, code)
);

CREATE TABLE IF NOT EXISTS vehicles (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plate_number TEXT NOT NULL UNIQUE,
  vehicle_type TEXT NOT NULL CHECK (vehicle_type IN ('car','motorcycle')) DEFAULT 'car',
  make_model   TEXT,
  color        TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS parking_sessions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vehicle_id  INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  slot_id     INTEGER NOT NULL REFERENCES parking_slots(id) ON DELETE CASCADE,
  status      TEXT NOT NULL CHECK (status IN ('reserved','active','completed','cancelled')) DEFAULT 'active',
  entry_time  TEXT,
  exit_time   TEXT,
  reserved_for TEXT,
  fee         REAL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// ---------------------------------------------------------------------------
// Seed data (only runs once, when the users table is empty)
// ---------------------------------------------------------------------------
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

function seed() {
  const row = db.prepare('SELECT COUNT(*) AS c FROM users').get();
  if (row.c > 0) return;

  const insertUser = db.prepare(`
    INSERT INTO users (full_name, email, password_hash, password_salt, role, university_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const admin = hashPassword('admin123');
  insertUser.run('Parking Administrator', 'admin@university.edu', admin.hash, admin.salt, 'admin', 'ADM-0001');

  const student = hashPassword('student123');
  insertUser.run('Jordan Lee', 'jordan.lee@university.edu', student.hash, student.salt, 'student', 'STU-2201');

  const insertLot = db.prepare(`
    INSERT INTO parking_lots (name, location, rows, cols, rate_per_hr) VALUES (?, ?, ?, ?, ?)
  `);
  const lotAId = insertLot.run('Lot A - Engineering', 'North Campus, near Engineering Building', 3, 8, 0.5).lastInsertRowid;
  const lotBId = insertLot.run('Lot B - Library', 'Central Campus, behind the Main Library', 2, 10, 0.75).lastInsertRowid;

  const insertSlot = db.prepare(`
    INSERT INTO parking_slots (lot_id, code, row_idx, col_idx, slot_type, status) VALUES (?, ?, ?, ?, ?, 'available')
  `);

  function seedLotSlots(lotId, prefix, rows, cols) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const code = `${prefix}${r + 1}-${c + 1}`;
        let type = 'standard';
        if (r === 0 && c === 0) type = 'disabled';
        else if (r === 0 && c === 1) type = 'ev';
        else if (r === rows - 1 && c === cols - 1) type = 'motorcycle';
        insertSlot.run(lotId, code, r, c, type);
      }
    }
  }
  seedLotSlots(lotAId, 'A', 3, 8);
  seedLotSlots(lotBId, 'B', 2, 10);

  console.log('Database seeded with default admin, demo student, and two parking lots.');
  console.log('  Admin login:   admin@university.edu / admin123');
  console.log('  Student login: jordan.lee@university.edu / student123');
}

seed();

module.exports = { db, hashPassword };
