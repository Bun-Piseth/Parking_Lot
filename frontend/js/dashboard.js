// dashboard.js
let CURRENT_USER = null;
let LOTS = [];
let ACTIVE_LOT_ID = null;
let SELECTED_SLOT = null;
let VEHICLES = [];

const SLOT_ICON = { standard: '', disabled: '♿', ev: '⚡', motorcycle: '🏍' };

// ---------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------
(async function init() {
  if (!getToken()) {
    window.location.href = 'index.html';
    return;
  }
  try {
    const { user } = await api('/auth/me');
    CURRENT_USER = user;
  } catch (err) {
    setToken(null);
    window.location.href = 'index.html';
    return;
  }

  renderUserChip();
  setupNav();
  setupModals();
  await Promise.all([loadOverview(), loadLots(), loadVehicles(), loadHistory()]);
  if (CURRENT_USER.role === 'admin') {
    document.getElementById('adminNav').classList.remove('hidden');
    await loadAdminLots();
  }
})();

document.getElementById('logoutBtn').addEventListener('click', async () => {
  try { await api('/auth/logout', { method: 'POST' }); } catch (_) {}
  setToken(null);
  window.location.href = 'index.html';
});

function renderUserChip() {
  const initials = CURRENT_USER.full_name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  document.getElementById('userAvatar').textContent = initials;
  document.getElementById('userName').textContent = CURRENT_USER.full_name;
  document.getElementById('userRole').textContent = CURRENT_USER.role;
}

// ---------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------
function setupNav() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const view = btn.dataset.view;
      document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
      document.getElementById(`view-${view}`).classList.add('active');
    });
  });
}

// ---------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------
async function loadOverview() {
  try {
    const { totals, revenue_today, my_active_sessions } = await api('/dashboard');

    const statRow = document.getElementById('statRow');
    statRow.innerHTML = `
      <div class="stat-card"><div class="label">Total slots</div><div class="value">${totals.total_slots}</div></div>
      <div class="stat-card"><div class="label">Available now</div><div class="value ok">${totals.available_slots}</div></div>
      <div class="stat-card"><div class="label">Occupied</div><div class="value warn">${totals.occupied_slots}</div></div>
      <div class="stat-card"><div class="label">Reserved</div><div class="value accent">${totals.reserved_slots}</div></div>
      ${CURRENT_USER.role === 'admin' ? `<div class="stat-card"><div class="label">Revenue today</div><div class="value">${formatMoney(revenue_today)}</div></div>` : ''}
    `;

    const body = document.getElementById('activeSessionsBody');
    if (my_active_sessions.length === 0) {
      body.innerHTML = `<tr class="empty-row"><td colspan="5">No active or reserved sessions. Head to the Parking map to get started.</td></tr>`;
    } else {
      body.innerHTML = my_active_sessions.map((s) => `
        <tr>
          <td class="mono">${s.plate_number}</td>
          <td>${s.lot_name} · <span class="mono">${s.slot_code}</span></td>
          <td><span class="badge badge-${s.status}">${s.status}</span></td>
          <td>${formatDateTime(s.entry_time || s.created_at)}</td>
          <td class="row-actions">
            ${s.status === 'active' ? `<button class="btn btn-sm btn-primary" data-checkout="${s.id}">Check out</button>` : ''}
            ${s.status === 'reserved' ? `<button class="btn btn-sm btn-primary" data-checkin="${s.id}">Check in</button><button class="btn btn-sm btn-danger" data-cancel="${s.id}">Cancel</button>` : ''}
          </td>
        </tr>
      `).join('');

      body.querySelectorAll('[data-checkout]').forEach((btn) => btn.addEventListener('click', () => checkoutSession(btn.dataset.checkout)));
      body.querySelectorAll('[data-checkin]').forEach((btn) => btn.addEventListener('click', () => checkinSession(btn.dataset.checkin)));
      body.querySelectorAll('[data-cancel]').forEach((btn) => btn.addEventListener('click', () => cancelSession(btn.dataset.cancel)));
    }
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function checkoutSession(id) {
  try {
    const { session } = await api(`/sessions/${id}/checkout`, { method: 'POST' });
    toast(`Checked out — fee ${formatMoney(session.fee)}`, 'success');
    await refreshEverything();
  } catch (err) { toast(err.message, 'error'); }
}
async function checkinSession(id) {
  try {
    await api(`/sessions/${id}/checkin`, { method: 'POST' });
    toast('Checked in — enjoy your day', 'success');
    await refreshEverything();
  } catch (err) { toast(err.message, 'error'); }
}
async function cancelSession(id) {
  try {
    await api(`/sessions/${id}/cancel`, { method: 'POST' });
    toast('Reservation cancelled', 'success');
    await refreshEverything();
  } catch (err) { toast(err.message, 'error'); }
}

async function refreshEverything() {
  await Promise.all([loadOverview(), loadLotDetail(ACTIVE_LOT_ID), loadHistory()]);
  if (CURRENT_USER.role === 'admin') await loadAdminLots();
}

// ---------------------------------------------------------------------
// Parking map
// ---------------------------------------------------------------------
async function loadLots() {
  try {
    const { lots } = await api('/lots');
    LOTS = lots;
    const picker = document.getElementById('lotPicker');
    picker.innerHTML = lots.map((l) => `<button data-lot="${l.id}">${l.name} <span class="mono muted">(${l.available_slots}/${l.total_slots})</span></button>`).join('');
    picker.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => selectLot(Number(btn.dataset.lot)));
    });
    if (lots.length > 0 && !ACTIVE_LOT_ID) selectLot(lots[0].id);
  } catch (err) {
    toast(err.message, 'error');
  }
}

function selectLot(lotId) {
  ACTIVE_LOT_ID = lotId;
  document.querySelectorAll('#lotPicker button').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.lot) === lotId);
  });
  SELECTED_SLOT = null;
  updateActionBar();
  loadLotDetail(lotId);
}

async function loadLotDetail(lotId) {
  if (!lotId) return;
  try {
    const { lot, slots } = await api(`/lots/${lotId}`);
    const map = document.getElementById('lotMap');
    map.style.gridTemplateColumns = `repeat(${lot.cols}, minmax(46px, 1fr))`;
    map.innerHTML = slots.map((s) => {
      const icon = SLOT_ICON[s.slot_type] || '';
      return `<div class="slot-tile ${s.status}" data-slot='${JSON.stringify(s).replace(/'/g, "&apos;")}' title="${s.code} · ${s.slot_type}">
        <span class="icon">${icon}</span>${s.code}
      </div>`;
    }).join('');

    map.querySelectorAll('.slot-tile.available').forEach((tile) => {
      tile.addEventListener('click', () => {
        map.querySelectorAll('.slot-tile').forEach((t) => t.classList.remove('selected'));
        tile.classList.add('selected');
        SELECTED_SLOT = JSON.parse(tile.dataset.slot.replace(/&apos;/g, "'"));
        updateActionBar();
      });
    });
  } catch (err) {
    toast(err.message, 'error');
  }
}

function updateActionBar() {
  const info = document.getElementById('selectedInfo');
  const parkBtn = document.getElementById('parkBtn');
  const reserveBtn = document.getElementById('reserveBtn');
  const vehicleSelect = document.getElementById('vehicleSelect');
  const hasVehicle = !!vehicleSelect.value;

  if (SELECTED_SLOT) {
    info.textContent = `Slot ${SELECTED_SLOT.code} selected (${SELECTED_SLOT.slot_type})`;
    info.classList.remove('muted');
  } else {
    info.textContent = 'No slot selected';
    info.classList.add('muted');
  }

  parkBtn.disabled = !(SELECTED_SLOT && hasVehicle);
  reserveBtn.disabled = !(SELECTED_SLOT && hasVehicle);
}

document.getElementById('vehicleSelect').addEventListener('change', updateActionBar);

document.getElementById('parkBtn').addEventListener('click', async () => {
  if (!SELECTED_SLOT) return;
  const vehicle_id = Number(document.getElementById('vehicleSelect').value);
  try {
    await api('/sessions/park', { method: 'POST', body: { vehicle_id, slot_id: SELECTED_SLOT.id } });
    toast(`Parked in ${SELECTED_SLOT.code}`, 'success');
    SELECTED_SLOT = null;
    updateActionBar();
    await Promise.all([loadLots(), loadLotDetail(ACTIVE_LOT_ID), loadOverview(), loadHistory()]);
  } catch (err) { toast(err.message, 'error'); }
});

document.getElementById('reserveBtn').addEventListener('click', () => {
  if (!SELECTED_SLOT) return;
  document.getElementById('reserveSlotCode').textContent = SELECTED_SLOT.code;
  document.getElementById('reserveModal').classList.remove('hidden');
});

// ---------------------------------------------------------------------
// Vehicles
// ---------------------------------------------------------------------
async function loadVehicles() {
  try {
    const { vehicles } = await api('/vehicles');
    VEHICLES = vehicles;

    const body = document.getElementById('vehiclesBody');
    if (vehicles.length === 0) {
      body.innerHTML = `<tr class="empty-row"><td colspan="5">No vehicles yet — add one to start parking.</td></tr>`;
    } else {
      body.innerHTML = vehicles.map((v) => `
        <tr>
          <td class="mono">${v.plate_number}</td>
          <td style="text-transform:capitalize">${v.vehicle_type}</td>
          <td>${v.make_model || '—'}</td>
          <td>${v.color || '—'}</td>
          <td class="row-actions"><button class="btn btn-sm btn-danger" data-remove-vehicle="${v.id}">Remove</button></td>
        </tr>
      `).join('');
      body.querySelectorAll('[data-remove-vehicle]').forEach((btn) => {
        btn.addEventListener('click', () => removeVehicle(btn.dataset.removeVehicle));
      });
    }

    const select = document.getElementById('vehicleSelect');
    select.innerHTML = '<option value="">Select a vehicle…</option>' +
      (CURRENT_USER.role === 'admin' ? vehicles : vehicles.filter((v) => v.user_id === CURRENT_USER.id))
        .map((v) => `<option value="${v.id}">${v.plate_number}${v.owner_name ? ' — ' + v.owner_name : ''}</option>`).join('');
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function removeVehicle(id) {
  try {
    await api(`/vehicles/${id}`, { method: 'DELETE' });
    toast('Vehicle removed', 'success');
    await loadVehicles();
  } catch (err) { toast(err.message, 'error'); }
}

// ---------------------------------------------------------------------
// History
// ---------------------------------------------------------------------
async function loadHistory() {
  try {
    const { sessions } = await api('/sessions');
    const body = document.getElementById('historyBody');
    if (sessions.length === 0) {
      body.innerHTML = `<tr class="empty-row"><td colspan="6">No parking sessions yet.</td></tr>`;
    } else {
      body.innerHTML = sessions.map((s) => `
        <tr>
          <td class="mono">${s.plate_number}</td>
          <td>${s.lot_name} · <span class="mono">${s.slot_code}</span></td>
          <td><span class="badge badge-${s.status}">${s.status}</span></td>
          <td>${formatDateTime(s.entry_time)}</td>
          <td>${formatDateTime(s.exit_time)}</td>
          <td>${formatMoney(s.fee)}</td>
        </tr>
      `).join('');
    }
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ---------------------------------------------------------------------
// Admin: manage lots
// ---------------------------------------------------------------------
async function loadAdminLots() {
  try {
    const { lots } = await api('/lots');
    const body = document.getElementById('adminLotsBody');
    body.innerHTML = lots.map((l) => `
      <tr>
        <td>${l.name}</td>
        <td class="muted">${l.location}</td>
        <td>${l.total_slots}</td>
        <td>${l.available_slots}</td>
        <td>${formatMoney(l.rate_per_hr)}</td>
        <td class="row-actions"><button class="btn btn-sm btn-danger" data-remove-lot="${l.id}">Delete</button></td>
      </tr>
    `).join('');
    body.querySelectorAll('[data-remove-lot]').forEach((btn) => {
      btn.addEventListener('click', () => removeLot(btn.dataset.removeLot));
    });
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function removeLot(id) {
  if (!confirm('Delete this lot and all of its slots? This cannot be undone.')) return;
  try {
    await api(`/lots/${id}`, { method: 'DELETE' });
    toast('Lot deleted', 'success');
    ACTIVE_LOT_ID = null;
    await Promise.all([loadAdminLots(), loadLots()]);
  } catch (err) { toast(err.message, 'error'); }
}

// ---------------------------------------------------------------------
// Modals
// ---------------------------------------------------------------------
function setupModals() {
  // Vehicle modal
  const vehicleModal = document.getElementById('vehicleModal');
  document.getElementById('addVehicleBtn').addEventListener('click', () => vehicleModal.classList.remove('hidden'));
  document.getElementById('vehicleCancelBtn').addEventListener('click', () => vehicleModal.classList.add('hidden'));
  document.getElementById('vehicleFormEl').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const plate_number = document.getElementById('vPlate').value.trim();
      const vehicle_type = document.getElementById('vType').value;
      const make_model = document.getElementById('vModel').value.trim();
      const color = document.getElementById('vColor').value.trim();
      await api('/vehicles', { method: 'POST', body: { plate_number, vehicle_type, make_model, color } });
      toast('Vehicle added', 'success');
      vehicleModal.classList.add('hidden');
      e.target.reset();
      await loadVehicles();
    } catch (err) { toast(err.message, 'error'); }
  });

  // Lot modal (admin)
  const lotModal = document.getElementById('lotModal');
  document.getElementById('addLotBtn').addEventListener('click', () => lotModal.classList.remove('hidden'));
  document.getElementById('lotCancelBtn').addEventListener('click', () => lotModal.classList.add('hidden'));
  document.getElementById('lotFormEl').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const name = document.getElementById('lName').value.trim();
      const location = document.getElementById('lLocation').value.trim();
      const rows = Number(document.getElementById('lRows').value);
      const cols = Number(document.getElementById('lCols').value);
      const rate_per_hr = Number(document.getElementById('lRate').value);
      await api('/lots', { method: 'POST', body: { name, location, rows, cols, rate_per_hr } });
      toast('Lot created', 'success');
      lotModal.classList.add('hidden');
      e.target.reset();
      await Promise.all([loadAdminLots(), loadLots()]);
    } catch (err) { toast(err.message, 'error'); }
  });

  // Reserve modal
  const reserveModal = document.getElementById('reserveModal');
  document.getElementById('reserveCancelBtn').addEventListener('click', () => reserveModal.classList.add('hidden'));
  document.getElementById('reserveFormEl').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!SELECTED_SLOT) return;
    try {
      const vehicle_id = Number(document.getElementById('vehicleSelect').value);
      const reserved_for = document.getElementById('rFor').value.trim();
      await api('/sessions/reserve', { method: 'POST', body: { vehicle_id, slot_id: SELECTED_SLOT.id, reserved_for } });
      toast(`Slot ${SELECTED_SLOT.code} reserved`, 'success');
      reserveModal.classList.add('hidden');
      e.target.reset();
      SELECTED_SLOT = null;
      updateActionBar();
      await Promise.all([loadLots(), loadLotDetail(ACTIVE_LOT_ID), loadOverview(), loadHistory()]);
    } catch (err) { toast(err.message, 'error'); }
  });
}
