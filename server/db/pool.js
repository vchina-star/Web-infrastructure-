const { Pool, types } = require('pg');

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set');
}

// pg's default DATE parser builds a JS Date in local time, which shifts
// the calendar date by a day once serialized to JSON on a server whose
// TZ isn't UTC. Renewal-date accuracy is the whole point of this app, so
// keep DATE columns as plain "YYYY-MM-DD" strings instead.
types.setTypeParser(types.builtins.DATE, (val) => val);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
});

module.exports = pool;
