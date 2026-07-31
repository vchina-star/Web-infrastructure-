let vehicles = [];

const alertsList = document.getElementById('alertsList');
const vehicleListEl = document.getElementById('vehicleList');
const emptyState = document.getElementById('emptyState');
const searchInput = document.getElementById('searchInput');
const sortSelect = document.getElementById('sortSelect');
const filterSelect = document.getElementById('filterSelect');

function daysUntil(dateStr) {
  // Compare pure calendar dates via UTC epoch values so a browser/server
  // timezone offset never shifts the result by a day.
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  const target = Date.UTC(y, m - 1, d);
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

function renderAlerts() {
  const withPolicy = vehicles.filter((v) => v.renewal_date);
  const dueSoon = withPolicy
    .map((v) => ({ ...v, days: daysUntil(v.renewal_date) }))
    .filter((v) => v.days <= 14)
    .sort((a, b) => a.days - b.days);

  if (dueSoon.length === 0) {
    alertsList.innerHTML = '<div class="alerts-empty">Nothing renewing in the next 14 days. You\'re covered.</div>';
    return;
  }

  alertsList.innerHTML = dueSoon.map((v) => {
    const overdue = v.days < 0;
    const label = overdue ? 'overdue' : v.days === 0 ? 'today' : v.days === 1 ? 'day left' : 'days left';
    const value = overdue ? Math.abs(v.days) : v.days;
    return `
      <div class="alert-item ${overdue ? 'overdue' : ''}">
        <div class="alert-main">
          <a href="vehicle.html?id=${v.id}">${escapeHtml(v.plate_number)}</a>
          <div class="alert-sub">${escapeHtml(v.make || '')} ${escapeHtml(v.model || '')} · ${escapeHtml(v.insurer_name || 'No insurer on file')}</div>
        </div>
        <div class="countdown">
          <div class="days">${value}</div>
          <div class="label">${label}</div>
        </div>
      </div>`;
  }).join('');
}

function renderVehicleList() {
  const query = searchInput.value.trim().toLowerCase();
  const sortBy = sortSelect.value;
  const filterBy = filterSelect.value;

  let rows = vehicles.filter((v) => {
    if (query) {
      const hay = `${v.plate_number} ${v.insurer_name || ''}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    if (filterBy === 'soon') {
      if (!v.renewal_date || daysUntil(v.renewal_date) > 14) return false;
    }
    if (filterBy === 'none') {
      if (v.renewal_date) return false;
    }
    return true;
  });

  rows.sort((a, b) => {
    if (sortBy === 'plate') return a.plate_number.localeCompare(b.plate_number);
    if (sortBy === 'insurer') return (a.insurer_name || '').localeCompare(b.insurer_name || '');
    // renewal: vehicles without a policy sort last
    if (!a.renewal_date && !b.renewal_date) return 0;
    if (!a.renewal_date) return 1;
    if (!b.renewal_date) return -1;
    return new Date(a.renewal_date) - new Date(b.renewal_date);
  });

  emptyState.classList.toggle('hidden', vehicles.length !== 0);
  vehicleListEl.innerHTML = rows.map((v) => {
    let badge = '<span class="badge badge-neutral">No policy</span>';
    if (v.renewal_date) {
      const d = daysUntil(v.renewal_date);
      if (d < 0) badge = `<span class="badge badge-danger">Overdue ${Math.abs(d)}d</span>`;
      else if (d <= 14) badge = `<span class="badge badge-alert">Renews in ${d}d</span>`;
      else badge = `<span class="badge badge-success">Active</span>`;
    }
    return `
      <a href="vehicle.html?id=${v.id}" class="vehicle-row" style="text-decoration:none; color:inherit;">
        <div>
          <div class="plate">${escapeHtml(v.plate_number)}</div>
          <div class="meta">${escapeHtml(v.make || 'Unknown make')} ${escapeHtml(v.model || '')} ${v.year ? '· ' + escapeHtml(v.year) : ''}</div>
          <div class="meta">${escapeHtml(v.insurer_name || '')}</div>
        </div>
        ${badge}
      </a>`;
  }).join('');
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function loadVehicles() {
  vehicles = await api('/api/vehicles');
  renderAlerts();
  renderVehicleList();
}

[searchInput, sortSelect, filterSelect].forEach((el) => {
  el.addEventListener('input', renderVehicleList);
  el.addEventListener('change', renderVehicleList);
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
  await api('/api/auth/logout', { method: 'POST' });
  window.location.href = '/index.html';
});

api('/api/auth/me').then((user) => {
  if (!user) return;
  document.getElementById('whoami').textContent = user.username;
});

loadVehicles().catch((err) => {
  vehicleListEl.innerHTML = `<div class="error-text">${escapeHtml(err.message)}</div>`;
});

// ---- Add vehicle modal ----

const addModal = document.getElementById('addModal');
const vinForm = document.getElementById('vinForm');
const vinInput = document.getElementById('vinInput');
const vinError = document.getElementById('vinError');
const vehicleForm = document.getElementById('vehicleForm');
const vehicleError = document.getElementById('vehicleError');
const manualNotice = document.getElementById('manualNotice');
const modalCloseRow = document.getElementById('modalCloseRow');

function resetModal() {
  vinForm.reset();
  vinForm.classList.remove('hidden');
  vehicleForm.classList.add('hidden');
  vehicleForm.reset();
  vinError.classList.add('hidden');
  vehicleError.classList.add('hidden');
  manualNotice.classList.add('hidden');
  modalCloseRow.classList.remove('hidden');
}

document.getElementById('addVehicleBtn').addEventListener('click', () => {
  resetModal();
  addModal.classList.remove('hidden');
});

document.getElementById('closeModalBtn').addEventListener('click', () => addModal.classList.add('hidden'));
document.getElementById('cancelVehicleBtn').addEventListener('click', () => addModal.classList.add('hidden'));

const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/i;

vinForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  vinError.classList.add('hidden');
  const vin = vinInput.value.trim().toUpperCase();

  if (!VIN_RE.test(vin)) {
    vinError.textContent = 'VIN must be 17 characters (letters/digits, no I, O, or Q).';
    vinError.classList.remove('hidden');
    return;
  }

  let result;
  try {
    result = await api(`/api/vehicles/decode/${vin}`);
  } catch (err) {
    result = { ok: false };
  }

  document.getElementById('makeInput').value = result.ok ? result.make : '';
  document.getElementById('modelInput').value = result.ok ? result.model : '';
  document.getElementById('yearInput').value = result.ok ? result.year : '';
  manualNotice.classList.toggle('hidden', result.ok);

  vinForm.classList.add('hidden');
  vehicleForm.classList.remove('hidden');
  vehicleForm.dataset.vin = vin;
});

vehicleForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  vehicleError.classList.add('hidden');

  try {
    await api('/api/vehicles', {
      method: 'POST',
      body: {
        vin: vehicleForm.dataset.vin,
        plateNumber: document.getElementById('plateNumber').value.trim(),
        make: document.getElementById('makeInput').value.trim(),
        model: document.getElementById('modelInput').value.trim(),
        year: document.getElementById('yearInput').value.trim(),
      },
    });
    addModal.classList.add('hidden');
    await loadVehicles();
  } catch (err) {
    vehicleError.textContent = err.message;
    vehicleError.classList.remove('hidden');
  }
});
