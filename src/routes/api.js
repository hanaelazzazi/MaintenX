// REST endpoints used by the MaintenX interface (all require sign-in).
const express = require('express');
const { pool } = require('../db');
const { TABLES, BY_ROUTE, toApp } = require('../tables');
const { saveBatch, RuleError, reconciliation } = require('../rules');
const { requireRole } = require('../auth');

const router = express.Router();

async function readTable(table, client = pool) {
  const order = table.pk.join(', ');
  const cols = table.cols.map((c) => c[1]).join(', ');
  const { rows } = await client.query(`select ${cols} from ${table.name} order by ${order}`);
  return rows.map((r) => toApp(table, r));
}

// GET /api/state -> every table, keyed by table name (what the interface loads and refreshes)
router.get('/state', async (req, res, next) => {
  try {
    const client = await pool.connect();
    try {
      // one consistent snapshot of all 15 tables
      await client.query('begin isolation level repeatable read read only');
      const out = {};
      for (const t of TABLES) out[t.name] = await readTable(t, client);
      await client.query('commit');
      res.json(out);
    } finally { client.release(); }
  } catch (e) { next(e); }
});

// POST /api/batch { writes: [{ path: "work_order/WO-1019", row: {...} | null }] }
// Saves the rows of one user action in a single database transaction.
router.post('/batch', async (req, res, next) => {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const result = await saveBatch(client, req.user, req.body?.writes);
    await client.query('commit');
    res.json({ ok: true, ...result });
  } catch (e) {
    await client.query('rollback').catch(() => {});
    if (e instanceof RuleError) return res.status(e.status).json({ error: e.message });
    if (e.code === '23503') return res.status(400).json({ error: 'A referenced record does not exist (' + (e.detail || e.constraint) + ').' });
    if (e.code === '23514' || e.code === '23502') return res.status(400).json({ error: 'The data breaks a database rule (' + (e.constraint || e.column) + ').' });
    next(e);
  } finally { client.release(); }
});

// GET /api/reports/costs -> maintenance cost per work order (labor + consumed parts only)
router.get('/reports/costs', requireRole('Supervisor'), async (req, res, next) => {
  try {
    const { rows } = await pool.query(`
      select w.work_order_id, w.work_order_type, w.status, m.machine_name, l.line_name,
             coalesce(sum(r.labor_hours), 0)    as labor_hours,
             coalesce(sum(r.labor_cost), 0)     as labor_cost,
             coalesce(sum(r.inventory_cost), 0) as inventory_cost,
             coalesce(sum(r.total_cost), 0)     as total_cost
      from work_order w
      join machine m using (machine_id)
      join production_line l using (line_id)
      left join maintenance_record r using (work_order_id)
      group by w.work_order_id, m.machine_name, l.line_name
      order by w.work_order_id`);
    const totals = rows.reduce((t, r) => ({
      labor_cost: t.labor_cost + r.labor_cost, inventory_cost: t.inventory_cost + r.inventory_cost, total_cost: t.total_cost + r.total_cost,
    }), { labor_cost: 0, inventory_cost: 0, total_cost: 0 });
    res.json({ totals, work_orders: rows });
  } catch (e) { next(e); }
});

// GET /api/work-orders/:id/reconciliation -> issued, returned and consumed per item
router.get('/work-orders/:id/reconciliation', async (req, res, next) => {
  try { res.json(await reconciliation(pool, req.params.id)); } catch (e) { next(e); }
});

// GET /api/<resource> and /api/<resource>/<id> for each of the 15 tables (read-only views)
router.get('/:resource', async (req, res, next) => {
  const table = BY_ROUTE[req.params.resource];
  if (!table) return next();
  try { res.json(await readTable(table)); } catch (e) { next(e); }
});
router.get('/:resource/:id', async (req, res, next) => {
  const table = BY_ROUTE[req.params.resource];
  if (!table || table.pk.length !== 1) return next();
  try {
    const cols = table.cols.map((c) => c[1]).join(', ');
    const { rows } = await pool.query(`select ${cols} from ${table.name} where ${table.pk[0]} = $1`, [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Not found.' });
    res.json(toApp(table, rows[0]));
  } catch (e) { next(e); }
});

module.exports = router;
