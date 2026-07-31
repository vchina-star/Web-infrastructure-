const express = require('express');
const pool = require('../db/pool');
const { requireAuth } = require('../middleware/auth');
const asyncHandler = require('../lib/asyncHandler');

const router = express.Router();
router.use(requireAuth);

// Update a claim's status (filed/approved/denied). Scoped to the owner via
// a join through vehicles, so one owner can't touch another's claims.
router.patch('/:id', asyncHandler(async (req, res) => {
  const { status } = req.body;
  const validStatuses = ['filed', 'approved', 'denied'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: 'Status must be filed, approved, or denied' });
  }

  const result = await pool.query(
    `UPDATE claims SET status = $1
     FROM vehicles
     WHERE claims.vehicle_id = vehicles.id
       AND claims.id = $2
       AND vehicles.owner_id = $3
     RETURNING claims.*`,
    [status, req.params.id, req.session.userId]
  );

  if (!result.rows[0]) {
    return res.status(404).json({ error: 'Claim not found' });
  }
  res.json(result.rows[0]);
}));

module.exports = router;
