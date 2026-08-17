// server.js
// University Parking System — backend entry point.
// Built on Node's core `http` module + built-in SQLite (node:sqlite) so the
// project runs with zero external dependencies: `node server.js` is enough.

const http = require('node:http');
const url = require('node:url');
const fs = require('node:fs');
const path = require('node:path');

const { sendJSON } = require('./utils/http');
const { getUserFromRequest } = require('./utils/auth-middleware');

const auth = require('./routes/auth');
const lots = require('./routes/lots');
const vehicles = require('./routes/vehicles');
const sessions = require('./routes/sessions');
const dashboard = require('./routes/dashboard');

const PORT = process.env.PORT || 3000;
const FRONTEND_DIR = path.join(__dirname, '..', 'frontend');

const MIME = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function serveStatic(req, res, pathname) {
  let filePath = pathname === '/' ? '/index.html' : pathname;
  filePath = path.join(FRONTEND_DIR, filePath);

  // Prevent path traversal outside the frontend directory.
  if (!filePath.startsWith(FRONTEND_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

function requireAuth(req, res) {
  const user = getUserFromRequest(req);
  if (!user) {
    sendJSON(res, 401, { error: 'Not authenticated' });
    return null;
  }
  return user;
}

const server = http.createServer(async (req, res) => {
  const parsed = url.parse(req.url, true);
  const pathname = parsed.pathname;
  const method = req.method;

  // CORS preflight
  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    });
    return res.end();
  }

  // Everything under /api/ is JSON; everything else is a static file.
  if (!pathname.startsWith('/api/')) {
    return serveStatic(req, res, pathname);
  }

  try {
    const segments = pathname.split('/').filter(Boolean); // ['api','lots','3']

    // ---- /api/auth/* -------------------------------------------------
    if (segments[1] === 'auth') {
      if (segments[2] === 'register' && method === 'POST') return await auth.handleRegister(req, res);
      if (segments[2] === 'login' && method === 'POST') return await auth.handleLogin(req, res);
      if (segments[2] === 'logout' && method === 'POST') return await auth.handleLogout(req, res);
      if (segments[2] === 'me' && method === 'GET') return await auth.handleMe(req, res);
      return sendJSON(res, 404, { error: 'Not found' });
    }

    // ---- /api/lots ------------------------------------------------------
    if (segments[1] === 'lots') {
      if (segments.length === 2 && method === 'GET') return lots.listLots(req, res);
      if (segments.length === 2 && method === 'POST') {
        const user = requireAuth(req, res); if (!user) return;
        return await lots.createLot(req, res, user);
      }
      if (segments.length === 3 && method === 'GET') return lots.getLot(req, res, segments[2]);
      if (segments.length === 3 && method === 'DELETE') {
        const user = requireAuth(req, res); if (!user) return;
        return lots.deleteLot(req, res, user, segments[2]);
      }
      return sendJSON(res, 404, { error: 'Not found' });
    }

    // ---- /api/slots/:id (admin update) -----------------------------------
    if (segments[1] === 'slots') {
      if (segments.length === 3 && method === 'PATCH') {
        const user = requireAuth(req, res); if (!user) return;
        return await lots.updateSlot(req, res, user, segments[2]);
      }
      return sendJSON(res, 404, { error: 'Not found' });
    }

    // ---- /api/vehicles ----------------------------------------------------
    if (segments[1] === 'vehicles') {
      const user = requireAuth(req, res); if (!user) return;
      if (segments.length === 2 && method === 'GET') return listVehiclesWrap(user);
      if (segments.length === 2 && method === 'POST') return await vehicles.createVehicle(req, res, user);
      if (segments.length === 3 && method === 'DELETE') return vehicles.deleteVehicle(req, res, user, segments[2]);
      return sendJSON(res, 404, { error: 'Not found' });

      function listVehiclesWrap(u) { return vehicles.listVehicles(req, res, u); }
    }

    // ---- /api/sessions ------------------------------------------------
    if (segments[1] === 'sessions') {
      const user = requireAuth(req, res); if (!user) return;

      if (segments.length === 2 && method === 'GET') return sessions.listSessions(req, res, user);
      if (segments[2] === 'park' && method === 'POST') return await sessions.parkVehicle(req, res, user);
      if (segments[2] === 'reserve' && method === 'POST') return await sessions.reserveSlot(req, res, user);
      if (segments.length === 4 && segments[3] === 'checkout' && method === 'POST') {
        return sessions.checkout(req, res, user, segments[2]);
      }
      if (segments.length === 4 && segments[3] === 'cancel' && method === 'POST') {
        return sessions.cancelReservation(req, res, user, segments[2]);
      }
      if (segments.length === 4 && segments[3] === 'checkin' && method === 'POST') {
        return sessions.checkinReservation(req, res, user, segments[2]);
      }
      return sendJSON(res, 404, { error: 'Not found' });
    }

    // ---- /api/dashboard -----------------------------------------------
    if (segments[1] === 'dashboard') {
      const user = requireAuth(req, res); if (!user) return;
      return dashboard.getStats(req, res, user);
    }

    return sendJSON(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error(err);
    return sendJSON(res, 500, { error: err.message || 'Internal server error' });
  }
});

server.listen(PORT, () => {
  console.log(`\n  University Parking System backend running`);
  console.log(`  → http://localhost:${PORT}\n`);
});
