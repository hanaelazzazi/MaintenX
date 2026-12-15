// Connection to the Supabase PostgreSQL database.
// The connection string comes from the DATABASE_URL environment variable,
// so the password never appears in the code or on GitHub.
const { Pool, types } = require('pg');

// Return values in the exact format the interface already uses.
types.setTypeParser(1082, (v) => v); // date -> "2026-12-15"
types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v))); // numeric -> number
types.setTypeParser(20, (v) => parseInt(v, 10)); // bigint (counts) -> number
types.setTypeParser(1184, (v) => // timestamptz -> "2026-12-15T08:30:00Z"
  v === null ? null : new Date(v.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')).toISOString().replace(/\.\d{3}Z$/, 'Z'));

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
  process.exit(1);
}

const isLocal = /localhost|127\.0\.0\.1|host=\/tmp/.test(process.env.DATABASE_URL);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isLocal ? false : { rejectUnauthorized: false },
  max: 5,
});

pool.on('error', (err) => console.error('Database pool error:', err.message));

module.exports = { pool };
