const vehicleId = new URLSearchParams(window.location.search).get('id');
let claims = [];
let policy = null;

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function formatMoney(n) {
  return Number(n).toLocaleString(undefined, { style: 'currency', currency: 'USD' });
}

async function loadVehicle() {
  const data = await api(`/api/vehicles/${vehicleId}`);
  const v = data.vehicle;
  policy = data.policy;
  claims = data.claims;

  document.getElementById('vehicleTitle').textContent = v.plate_number;
  document.getElementById('vehicleSub').textContent =
    `${v.make || 'Unknown make'} ${v.model || ''} ${v.year ? '· ' + v.year : ''} · VIN ${v.vin}`;

  renderPolicy();
  renderClaims();
}

function renderPolicy() {
  const view = document.getElementById('policyView');
  if (!policy) {
    view.innerHTML = '<div class="empty-state">No policy on file yet. Click Edit to add one.</div>';
    return;
  }
  const approvedTotal = claims
    .filter((c) => c.status === 'approved')
    .reduce((sum, c) => sum + Number(c.amount), 0);
  const currentBalance = Number(policy.sum_insured) - approvedTotal;

  view.innerHTML = `
    <div class="field-row" style="margin-top:0.75rem;">
      <div><label>Insurer</label><div>${escapeHtml(policy.insurer_name)}</div></div>
      <div><label>Policy number</label><div>${escapeHtml(policy.policy_number)}</div></div>
    </div>
    <div class="field-row">
      <div><label>Premium</label><div>${formatMoney(policy.premium_amount)}</div></div>
      <div><label>Sum insured</label><div>${formatMoney(policy.sum_insured)}</div></div>
    </div>
    <div class="field-row">
      <div><label>Coverage</label><div>${escapeHtml(policy.coverage_type)}</div></div>
      <div><label>Balance remaining</label><div>${formatMoney(currentBalance)}</div></div>
    </div>
    <div class="field-row">
      <div><label>Start date</label><div>${policy.start_date.slice(0, 10)}</div></div>
      <div><label>Renewal date</label><div>${policy.renewal_date.slice(0, 10)}</div></div>
    </div>`;
}

document.getElementById('editPolicyBtn').addEventListener('click', () => {
  document.getElementById('policyView').classList.add('hidden');
  const form = document.getElementById('policyForm');
  form.classList.remove('hidden');
  if (policy) {
    document.getElementById('insurerName').value = policy.insurer_name;
    document.getElementById('policyNumber').value = policy.policy_number;
    document.getElementById('premiumAmount').value = policy.premium_amount;
    document.getElementById('sumInsured').value = policy.sum_insured;
    document.getElementById('coverageType').value = policy.coverage_type;
    document.getElementById('startDate').value = policy.start_date.slice(0, 10);
    document.getElementById('renewalDate').value = policy.renewal_date.slice(0, 10);
  }
});

document.getElementById('cancelPolicyBtn').addEventListener('click', () => {
  document.getElementById('policyForm').classList.add('hidden');
  document.getElementById('policyView').classList.remove('hidden');
});

document.getElementById('policyForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('policyError');
  errEl.classList.add('hidden');
  try {
    await api(`/api/vehicles/${vehicleId}/policy`, {
      method: 'PUT',
      body: {
        insurerName: document.getElementById('insurerName').value.trim(),
        policyNumber: document.getElementById('policyNumber').value.trim(),
        premiumAmount: document.getElementById('premiumAmount').value,
        sumInsured: document.getElementById('sumInsured').value,
        coverageType: document.getElementById('coverageType').value,
        startDate: document.getElementById('startDate').value,
        renewalDate: document.getElementById('renewalDate').value,
      },
    });
    // Re-fetch rather than patch state in place: claim balances depend on
    // the policy's sum insured, so a policy edit can change every
    // existing claim's balance_after, not just the policy fields.
    await loadVehicle();
    document.getElementById('policyForm').classList.add('hidden');
    document.getElementById('policyView').classList.remove('hidden');
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

function renderClaims() {
  const sortBy = document.getElementById('claimSort').value;
  const filterBy = document.getElementById('claimFilter').value;

  let rows = claims.filter((c) => filterBy === 'all' || c.status === filterBy);
  rows.sort((a, b) => {
    if (sortBy === 'date-asc') return new Date(a.claim_date) - new Date(b.claim_date);
    if (sortBy === 'amount') return Number(b.amount) - Number(a.amount);
    return new Date(b.claim_date) - new Date(a.claim_date);
  });

  document.getElementById('claimsEmpty').classList.toggle('hidden', claims.length !== 0);
  document.getElementById('claimsBody').innerHTML = rows.map((c) => `
    <tr>
      <td>${c.claim_date.slice(0, 10)}</td>
      <td>${escapeHtml(c.description)}</td>
      <td>${formatMoney(c.amount)}</td>
      <td>
        <select data-claim-id="${c.id}" class="claim-status-select">
          <option value="filed" ${c.status === 'filed' ? 'selected' : ''}>Filed</option>
          <option value="approved" ${c.status === 'approved' ? 'selected' : ''}>Approved</option>
          <option value="denied" ${c.status === 'denied' ? 'selected' : ''}>Denied</option>
        </select>
      </td>
      <td>${c.balance_after != null ? formatMoney(c.balance_after) : 'no policy on file'}</td>
    </tr>`).join('');

  document.querySelectorAll('.claim-status-select').forEach((sel) => {
    sel.addEventListener('change', async () => {
      await api(`/api/claims/${sel.dataset.claimId}`, { method: 'PATCH', body: { status: sel.value } });
      // A status change can move money in or out of the running balance,
      // so every claim's balance_after needs recomputing, not just this one.
      await loadVehicle();
    });
  });
}

document.getElementById('claimSort').addEventListener('change', renderClaims);
document.getElementById('claimFilter').addEventListener('change', renderClaims);

const claimModal = document.getElementById('claimModal');
document.getElementById('addClaimBtn').addEventListener('click', () => {
  document.getElementById('claimForm').reset();
  document.getElementById('claimError').classList.add('hidden');
  claimModal.classList.remove('hidden');
});
document.getElementById('cancelClaimBtn').addEventListener('click', () => claimModal.classList.add('hidden'));

document.getElementById('claimForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('claimError');
  errEl.classList.add('hidden');
  try {
    await api(`/api/vehicles/${vehicleId}/claims`, {
      method: 'POST',
      body: {
        claimDate: document.getElementById('claimDate').value,
        description: document.getElementById('claimDescription').value.trim(),
        amount: document.getElementById('claimAmount').value,
        status: document.getElementById('claimStatus').value,
      },
    });
    await loadVehicle();
    claimModal.classList.add('hidden');
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

loadVehicle().catch((err) => {
  document.getElementById('vehicleTitle').textContent = 'Error';
  document.getElementById('vehicleSub').textContent = err.message;
});

// ---- Official insurance record lookup (RapidAPI: check-car-insurance-italy) ----

const REASON_MESSAGES = {
  not_configured: 'Insurance verification is not set up on this server.',
  timeout_or_network: 'The verification service did not respond in time. Try again in a moment.',
  upstream_error: 'No record found for this plate in that registry.',
};

document.getElementById('checkInsuranceBtn').addEventListener('click', async () => {
  const resultEl = document.getElementById('insuranceCheckResult');
  resultEl.innerHTML = '<div class="hint-text">Checking...</div>';
  let result;
  try {
    result = await api(`/api/vehicles/${vehicleId}/insurance-check`);
  } catch (err) {
    resultEl.innerHTML = `<div class="error-text">${escapeHtml(err.message)}</div>`;
    return;
  }

  if (!result.ok) {
    const message = result.detail || REASON_MESSAGES[result.reason] || 'The lookup could not be completed.';
    resultEl.innerHTML = `<div class="hint-text">${escapeHtml(message)}</div>`;
    return;
  }

  const rows = Object.entries(result.data)
    .filter(([, value]) => typeof value !== 'object')
    .map(([key, value]) => `<div><label>${escapeHtml(key)}</label><div>${escapeHtml(String(value))}</div></div>`)
    .join('');
  resultEl.innerHTML = `<div class="field-row" style="margin-top:0.75rem;">${rows}</div>`;
});
