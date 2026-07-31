const express = require('express');
const pool = require('../db/pool');
const { requireAuth } = require('../middleware/auth');
const { isValidVin } = require('../lib/vin');
const { decodeVin } = require('../lib/nhtsa');
const { checkInsuranceByPlate } = require('../lib/insuranceCheck');
const asyncHandler = require('../lib/asyncHandler');

const router = express.Router();
router.use(requireAuth);

// Attaches a balance_after to each claim: the policy's sum insured minus a
// running total of approved claim amounts, in claim date order (ties broken
// by id). Filed and denied claims do not reduce the balance since no money
// has gone out against them yet. Computed fresh on every request rather
// than stored, so changing a claim's status can never leave a stale value
// behind. Returns claims in the same order they were passed in.
function withClaimBalances(policy, claimList) {
  const sumInsured = policy ? Number(policy.sum_insured) : null;
  const chronological = [...claimList].sort((a, b) => {
    const byDate = new Date(a.claim_date) - new Date(b.claim_date);
    return byDate !== 0 ? byDate : a.id - b.id;
  });

  const balanceById = new Map();
  let running = sumInsured;
  for (const claim of chronological) {
    if (running !== null && claim.status === 'approved') {
      running -= Number(claim.amount);
    }
    balanceById.set(claim.id, running);
  }

  return claimList.map((claim) => ({ ...claim, balance_after: balanceById.get(claim.id) }));
}

// Decode a VIN via NHTSA before the user commits to adding the vehicle.
// Validated here (not just client-side) so a malformed VIN never reaches NHTSA.
router.get('/decode/:vin', asyncHandler(async (req, res) => {
  const vin = req.params.vin.trim().toUpperCase();
  if (!isValidVin(vin)) {
    return res.status(400).json({ error: 'VIN must be 17 characters (letters/digits, no I, O, or Q)' });
  }
  const result = await decodeVin(vin);
  res.json(result);
}));

// List vehicles for the logged-in owner, each with its current policy
// (if any) so the dashboard can flag upcoming renewals in one request.
router.get('/', asyncHandler(async (req, res) => {
  const result = await pool.query(
    `SELECT v.id, v.plate_number, v.vin, v.make, v.model, v.year,
            p.insurer_name, p.policy_number, p.premium_amount,
            p.start_date, p.renewal_date, p.coverage_type
     FROM vehicles v
     LEFT JOIN policies p ON p.vehicle_id = v.id
     WHERE v.owner_id = $1
     ORDER BY v.created_at DESC`,
    [req.session.userId]
  );
  res.json(result.rows);
}));

router.post('/', asyncHandler(async (req, res) => {
  const { plateNumber, vin, make, model, year } = req.body;
  const cleanVin = (vin || '').trim().toUpperCase();

  if (!plateNumber || !plateNumber.trim()) {
    return res.status(400).json({ error: 'Plate number is required' });
  }
  if (!isValidVin(cleanVin)) {
    return res.status(400).json({ error: 'VIN must be 17 characters (letters/digits, no I, O, or Q)' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO vehicles (owner_id, plate_number, vin, make, model, year)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [req.session.userId, plateNumber.trim(), cleanVin, make || null, model || null, year || null]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'You already have a vehicle with that plate number' });
    }
    throw err;
  }
}));

// Loads a vehicle scoped to the current owner, or responds 404.
async function loadOwnedVehicle(req, res) {
  const result = await pool.query(
    'SELECT * FROM vehicles WHERE id = $1 AND owner_id = $2',
    [req.params.id, req.session.userId]
  );
  if (!result.rows[0]) {
    res.status(404).json({ error: 'Vehicle not found' });
    return null;
  }
  return result.rows[0];
}

router.get('/:id', asyncHandler(async (req, res) => {
  const vehicle = await loadOwnedVehicle(req, res);
  if (!vehicle) return;

  const [policyResult, claimsResult] = await Promise.all([
    pool.query('SELECT * FROM policies WHERE vehicle_id = $1', [vehicle.id]),
    pool.query('SELECT * FROM claims WHERE vehicle_id = $1 ORDER BY claim_date DESC', [vehicle.id]),
  ]);
  const policy = policyResult.rows[0] || null;

  res.json({
    vehicle,
    policy,
    claims: withClaimBalances(policy, claimsResult.rows),
  });
}));

// Cross-check the vehicle's plate against a third-party insurance
// registry. Optional and best-effort: covers Italian-registered plates,
// so most lookups will come back "not found", which is shown as-is
// rather than treated as an application error.
router.get('/:id/insurance-check', asyncHandler(async (req, res) => {
  const vehicle = await loadOwnedVehicle(req, res);
  if (!vehicle) return;
  const result = await checkInsuranceByPlate(vehicle.plate_number);
  res.json(result);
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const vehicle = await loadOwnedVehicle(req, res);
  if (!vehicle) return;
  await pool.query('DELETE FROM vehicles WHERE id = $1', [vehicle.id]);
  res.status(204).end();
}));

// One policy per vehicle: create it if missing, otherwise update it in place.
router.put('/:id/policy', asyncHandler(async (req, res) => {
  const vehicle = await loadOwnedVehicle(req, res);
  if (!vehicle) return;

  const { insurerName, policyNumber, premiumAmount, sumInsured, startDate, renewalDate, coverageType } = req.body;
  if (!insurerName || !policyNumber || !premiumAmount || !sumInsured || !startDate || !renewalDate || !coverageType) {
    return res.status(400).json({ error: 'All policy fields are required' });
  }

  const result = await pool.query(
    `INSERT INTO policies (vehicle_id, insurer_name, policy_number, premium_amount, sum_insured, start_date, renewal_date, coverage_type)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (vehicle_id) DO UPDATE SET
       insurer_name = EXCLUDED.insurer_name,
       policy_number = EXCLUDED.policy_number,
       premium_amount = EXCLUDED.premium_amount,
       sum_insured = EXCLUDED.sum_insured,
       start_date = EXCLUDED.start_date,
       renewal_date = EXCLUDED.renewal_date,
       coverage_type = EXCLUDED.coverage_type
     RETURNING *`,
    [vehicle.id, insurerName, policyNumber, premiumAmount, sumInsured, startDate, renewalDate, coverageType]
  );
  res.json(result.rows[0]);
}));

router.get('/:id/claims', asyncHandler(async (req, res) => {
  const vehicle = await loadOwnedVehicle(req, res);
  if (!vehicle) return;
  const [policyResult, claimsResult] = await Promise.all([
    pool.query('SELECT * FROM policies WHERE vehicle_id = $1', [vehicle.id]),
    pool.query('SELECT * FROM claims WHERE vehicle_id = $1 ORDER BY claim_date DESC', [vehicle.id]),
  ]);
  res.json(withClaimBalances(policyResult.rows[0] || null, claimsResult.rows));
}));

router.post('/:id/claims', asyncHandler(async (req, res) => {
  const vehicle = await loadOwnedVehicle(req, res);
  if (!vehicle) return;

  const { claimDate, description, amount, status } = req.body;
  if (!claimDate || !description || !amount) {
    return res.status(400).json({ error: 'Claim date, description, and amount are required' });
  }
  const validStatuses = ['filed', 'approved', 'denied'];
  const claimStatus = validStatuses.includes(status) ? status : 'filed';

  const result = await pool.query(
    `INSERT INTO claims (vehicle_id, claim_date, description, amount, status)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [vehicle.id, claimDate, description, amount, claimStatus]
  );
  res.status(201).json(result.rows[0]);
}));

module.exports = router;
