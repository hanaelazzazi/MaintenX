/*
 * MaintenX API connector
 * ----------------------
 * Connects the existing MaintenX interface (index.html) to the Express API.
 * The interface was built to talk to a "db" service with
 *   db.collection(table).onSnapshot(callback)   -> live table data
 *   db.doc("table/key").set(row) / .delete()     -> save a row
 * This file provides that service on top of the REST API:
 *   - reads:  GET  /api/state      (all 15 tables; refreshed every few seconds,
 *                                   so changes made on other devices appear)
 *   - writes: POST /api/batch      (all rows of one user action, saved in one
 *                                   database transaction)
 *   - login:  POST /api/auth/login (token kept for 12 hours)
 * Browser storage holds only the sign-in token and who is signed in.
 * No business data is stored in the browser.
 */
(function () {
  'use strict';

  var API = String(window.MAINTENX_API_URL || '').replace(/\/+$/, '');
  var TOKEN_KEY = 'maintenx-token';
  var SESSION_KEY = 'maintenx-session-v5';
  var POLL_MS = 5000;

  // Remove anything the old prototype saved in this browser
  try {
    localStorage.removeItem('maintenx-state-v5');
    localStorage.removeItem('maintenx-state-v5-prefer');
  } catch (e) { /* storage blocked: nothing to remove */ }

  function getToken() { try { return localStorage.getItem(TOKEN_KEY); } catch (e) { return null; } }
  function setToken(t) { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ } }

  // A remembered user without a valid sign-in token must sign in again
  if (!getToken()) { try { localStorage.removeItem(SESSION_KEY); } catch (e) { /* ignore */ } }

  function signOutAndReload() {
    setToken(null);
    try { localStorage.removeItem(SESSION_KEY); } catch (e) { /* ignore */ }
    window.location.reload();
  }

  async function request(method, path, body) {
    var headers = { 'Content-Type': 'application/json' };
    var token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    var res;
    try {
      res = await fetch(API + path, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined });
    } catch (e) {
      var netErr = new Error('The MaintenX server is starting up or unreachable. Please wait a moment and try again.');
      netErr.code = 'network';
      throw netErr;
    }
    var data = null;
    try { data = await res.json(); } catch (e) { /* empty body */ }
    if (res.status === 401 && token && path !== '/api/auth/login') { signOutAndReload(); }
    if (!res.ok) {
      var err = new Error((data && data.error) || ('The server answered with error ' + res.status + '.'));
      err.status = res.status;
      err.code = 'server_rejected';
      throw err;
    }
    return data;
  }

  // ---------------------------------------------------------------- reads
  var subscribers = {};   // table name -> [{ next, error }]
  var lastSent = {};      // table name -> JSON last delivered
  var pendingWrites = 0;
  var writeEpoch = 0;
  var timer = null;
  var polling = false;

  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(poll, ms);
  }

  function deliver(state) {
    Object.keys(subscribers).forEach(function (name) {
      var rows = state[name] || [];
      var json = JSON.stringify(rows);
      if (json === lastSent[name]) return; // unchanged: no need to redraw
      lastSent[name] = json;
      var snapshot = {
        docs: rows.map(function (r) { return { data: function () { return r; } }; }),
        metadata: { fromCache: false },
      };
      subscribers[name].forEach(function (s) { s.next(snapshot); });
    });
  }

  async function poll() {
    if (polling) return;
    if (pendingWrites > 0) { schedule(500); return; }
    polling = true;
    var epoch = writeEpoch;
    try {
      var signedIn = !!getToken();
      var state = await request('GET', signedIn ? '/api/state' : '/api/auth/directory');
      // Ignore a refresh that started before a save finished (it would be out of date)
      if (epoch === writeEpoch && pendingWrites === 0) deliver(state);
      schedule(signedIn ? POLL_MS : 30000);
    } catch (e) {
      // Server waking up or connection lost: keep trying quietly
      schedule(3000);
    } finally {
      polling = false;
    }
  }

  // --------------------------------------------------------------- writes
  var queue = [];
  var flushQueued = false;
  var lastError = null;

  function enqueue(path, row) {
    return new Promise(function (resolve, reject) {
      queue.push({ path: path, row: row, resolve: resolve, reject: reject });
      if (!flushQueued) {
        flushQueued = true;
        // All rows of one user action are queued in the same moment -> one request
        Promise.resolve().then(flush);
      }
    });
  }

  async function flush() {
    flushQueued = false;
    var batch = queue;
    queue = [];
    if (!batch.length) return;
    pendingWrites++;
    writeEpoch++;
    try {
      await request('POST', '/api/batch', {
        writes: batch.map(function (w) { return { path: w.path, row: w.row }; }),
      });
      batch.forEach(function (w) { w.resolve(); });
    } catch (e) {
      lastError = e.message;
      batch.forEach(function (w) { w.reject(e); });
    } finally {
      pendingWrites--;
      // Reload from the database: shows the saved result, or undoes a refused change
      Object.keys(lastSent).forEach(function (k) { delete lastSent[k]; });
      schedule(0);
    }
  }

  // ------------------------------------------------ the "db" the UI expects
  var db = {
    collection: function (name) {
      return {
        onSnapshot: function (next, error) {
          (subscribers[name] = subscribers[name] || []).push({ next: next, error: error });
          schedule(0);
          return function unsubscribe() {
            subscribers[name] = (subscribers[name] || []).filter(function (s) { return s.next !== next; });
          };
        },
      };
    },
    doc: function (path) {
      return {
        set: function (row) { return enqueue(path, row); },
        delete: function () { return enqueue(path, null); },
      };
    },
  };

  window.claude = Object.assign({}, window.claude, {
    use: function (name) { return Promise.resolve(name === 'db' ? db : null); },
  });

  // ------------------------------------------- used by the sign-in screen
  window.MaintenX = {
    apiUrl: API,
    login: async function (username, password) {
      var data = await request('POST', '/api/auth/login', { username: username, password: password });
      setToken(data.token);
      // Reload once signed in, so the full data set loads with the new token
      setTimeout(function () { window.location.reload(); }, 250);
      return data.user;
    },
    logout: signOutAndReload,
    takeError: function () { var e = lastError; lastError = null; return e; },
    refresh: function () { schedule(0); },
  };
})();
