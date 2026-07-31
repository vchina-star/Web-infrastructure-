require('dotenv').config();
const path = require('path');
const express = require('express');
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const pool = require('./db/pool');

const authRoutes = require('./routes/auth');
const vehicleRoutes = require('./routes/vehicles');
const claimRoutes = require('./routes/claims');

const app = express();
const PORT = process.env.PORT || 3000;
const INSTANCE_NAME = process.env.INSTANCE_NAME || 'unknown';

if (!process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET is not set');
}

// Sits behind lb-01 in production, so client IPs / protocol come from
// X-Forwarded-* headers rather than the socket.
app.set('trust proxy', 1);

app.use(express.json());
app.use(
  session({
    store: new pgSession({ pool, tableName: 'session' }),
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 },
  })
);

// Health check for the load balancer. Confirms the shared DB is actually
// reachable, not just that the process is up.
app.get('/healthz', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).json({ status: 'ok', instance: INSTANCE_NAME });
  } catch (err) {
    res.status(503).json({ status: 'error', instance: INSTANCE_NAME });
  }
});

// Exposed so the frontend/verification steps can show which app server
// answered a given request (round-robin proof), without leaking it via /healthz.
app.get('/api/instance', (req, res) => res.json({ instance: INSTANCE_NAME }));

app.use('/api/auth', authRoutes);
app.use('/api/vehicles', vehicleRoutes);
app.use('/api/claims', claimRoutes);

app.use(express.static(path.join(__dirname, '..', 'public')));

// Centralized error handler so route handlers can stay free of try/catch
// boilerplate for unexpected (non-validation) failures.
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`InsureTrack (${INSTANCE_NAME}) listening on port ${PORT}`);
});
