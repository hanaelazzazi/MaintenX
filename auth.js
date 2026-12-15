// Sign-in, tokens and role checks.
//
// Passwords: the approved ERD has no password column. Until one is added,
// every employee signs in with their own username and the shared password
// set in the DEMO_PASSWORD environment variable (checked on the server,
// never sent to the browser). If you later add employee.password_hash
// (bcrypt), the server uses each person's own password automatically.
const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool } = require('./db');
const { BY_NAME, toApp } = require('./tables');

const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 32) {
  console.error('JWT_SECRET must be set to a random string of at least 32 characters.');
  process.exit(1);
}

let hasPasswordHash = false;
function configure(opts) { hasPasswordHash = !!opts.hasPasswordHash; }

function sameText(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

// Simple protection against password guessing: 10 failed attempts per username per 15 minutes
const failures = new Map();
function tooManyAttempts(username) {
  const f = failures.get(username);
  return f && f.count >= 10 && Date.now() - f.first < 15 * 60 * 1000;
}
function recordFailure(username) {
  const f = failures.get(username);
  if (!f || Date.now() - f.first > 15 * 60 * 1000) failures.set(username, { count: 1, first: Date.now() });
  else f.count++;
}

const router = express.Router();

// POST /api/auth/login  { username, password } -> { token, user }
router.post('/login', async (req, res, next) => {
  try {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!username || !password) return res.status(400).json({ error: 'Enter your username and password.' });
    if (username.length > 60 || password.length > 200) return res.status(400).json({ error: 'Username or password is too long.' });
    if (tooManyAttempts(username)) return res.status(429).json({ error: 'Too many failed attempts. Try again in 15 minutes.' });

    const { rows } = await pool.query('select * from employee where username = $1', [username]);
    const emp = rows[0];
    let ok = false;
    if (emp) {
      if (hasPasswordHash && emp.password_hash) ok = await bcrypt.compare(password, emp.password_hash);
      else if (process.env.DEMO_PASSWORD) ok = sameText(password, process.env.DEMO_PASSWORD);
    }
    if (!ok) {
      recordFailure(username);
      return res.status(401).json({ error: 'Username or password is incorrect.' });
    }
    failures.delete(username);
    const token = jwt.sign({ sub: emp.employee_id, role: emp.role }, SECRET, { expiresIn: '12h' });
    delete emp.password_hash;
    res.json({ token, user: toApp(BY_NAME.employee, emp) });
  } catch (e) { next(e); }
});

// GET /api/auth/directory -> names shown on the sign-in screen (no rates, no passwords)
router.get('/directory', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      'select employee_id, full_name, role, specialization, is_available, username from employee order by employee_id');
    res.json({ employee: rows.map((r) => toApp(BY_NAME.employee, r)) });
  } catch (e) { next(e); }
});

// Middleware: protected requests must send "Authorization: Bearer <token>"
async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Please sign in.' });
    let payload;
    try { payload = jwt.verify(token, SECRET); } catch { return res.status(401).json({ error: 'Your session has expired. Please sign in again.' }); }
    // The role is always read from the database, so a changed role applies immediately
    const { rows } = await pool.query('select employee_id, full_name, role from employee where employee_id = $1', [payload.sub]);
    if (!rows[0]) return res.status(401).json({ error: 'This account no longer exists.' });
    req.user = { id: rows[0].employee_id, name: rows[0].full_name, role: rows[0].role };
    next();
  } catch (e) { next(e); }
}

// Middleware factory: allow only some roles, e.g. requireRole('Supervisor')
function requireRole(...roles) {
  return (req, res, next) => (roles.includes(req.user?.role)
    ? next()
    : res.status(403).json({ error: `Only ${roles.join(' or ').toLowerCase()} accounts can do this.` }));
}

// GET /api/auth/me -> the signed-in employee
router.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));

module.exports = { router, requireAuth, requireRole, configure };
