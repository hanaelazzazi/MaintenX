// MaintenX API server (Node.js + Express)
require('dotenv').config({ quiet: true });
const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const { pool } = require('./db');
const { loadSchema } = require('./tables');
const auth = require('./auth');
const api = require('./routes/api');

const app = express();
app.set('trust proxy', 1);

// Which websites may call this API (your Vercel address). Comma-separated.
const origins = (process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use(cors({ origin: origins.length ? origins : true }));
app.use(express.json({ limit: '1mb' }));

// Health check (public): confirms the API is up and the database answers
app.get('/api/health', async (req, res) => {
  try {
    const { rows } = await pool.query("select now() as time, (select count(*) from work_order) as work_orders");
    res.json({ status: 'ok', database: 'connected', time: rows[0].time, work_orders: rows[0].work_orders });
  } catch (e) {
    res.status(503).json({ status: 'error', database: 'unreachable', error: e.message });
  }
});

// API documentation (public)
app.get(['/', '/api', '/api/docs'], (req, res) => {
  res.type('text/plain').send(fs.readFileSync(path.join(__dirname, '..', 'API.md'), 'utf8'));
});

app.use('/api/auth', auth.router);
app.use('/api', auth.requireAuth, api);

app.use((req, res) => res.status(404).json({ error: 'Endpoint not found. See /api/docs.' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Unexpected server error. Please try again.' });
});

const port = process.env.PORT || 4000;
loadSchema(pool)
  .then((info) => {
    auth.configure(info);
    if (!info.hasPasswordHash && !process.env.DEMO_PASSWORD) console.warn('Warning: DEMO_PASSWORD is not set, so nobody can sign in.');
    app.listen(port, () => console.log(`MaintenX API listening on port ${port}`));
  })
  .catch((e) => {
    console.error('Could not connect to the database:', e.message);
    process.exit(1);
  });
