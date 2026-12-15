// ---------------------------------------------------------------------
// Saving a user action.
//
// Every button in the interface produces a small set of row changes
// (for example "Issue items" = 1 inventory_transaction, its
// transaction_lines, updated stock and a notification). The interface
// sends that set to POST /api/batch. This file checks the whole set
// against the business rules of the project report and saves it in ONE
// database transaction: either everything is saved or nothing is.
// ---------------------------------------------------------------------
const { BY_NAME, toDb, pkFromPath } = require('./tables');

class RuleError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const fail = (msg, status) => { throw new RuleError(msg, status); };

// Work order state diagram (Diagram 5). START is "no order yet".
const TRANSITIONS = {
  START: ['Open'],
  Open: ['On Hold', 'Assigned'],
  'On Hold': ['Open'],
  Assigned: ['In Progress'],
  'In Progress': ['Done'],
  Done: ['In Progress', 'Closed'],
  Closed: [],
};

// Which role may write which table
const WRITE_ACCESS = {
  Supervisor: ['production_line', 'machine', 'component', 'employee', 'maintenance_schedule', 'schedule_requirement',
    'work_order', 'work_order_history', 'work_order_requirement', 'notification'],
  Technician: ['machine', 'work_order', 'work_order_history', 'work_order_requirement',
    'maintenance_record', 'part_consumption', 'notification'],
  Storekeeper: ['inventory_item', 'inventory_transaction', 'transaction_line',
    'work_order', 'work_order_history', 'work_order_requirement', 'notification'],
};
// Only these rows can ever be deleted (editing a schedule's planned items)
const DELETABLE = { schedule_requirement: ['Supervisor'] };

// Order used when writing, parents before children
const ORDER = ['production_line', 'machine', 'component', 'employee', 'inventory_item', 'maintenance_schedule',
  'schedule_requirement', 'work_order', 'work_order_history', 'work_order_requirement', 'inventory_transaction',
  'transaction_line', 'maintenance_record', 'part_consumption', 'notification'];

const SYSTEM_ACTORS = ['MMS', 'IMS'];
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.011;

async function lockRows(client, table, ids) {
  if (!ids.length) return new Map();
  const pk = table.pk[0];
  const { rows } = await client.query(`select * from ${table.name} where ${pk} = any($1) for update`, [ids]);
  return new Map(rows.map((r) => [r[pk], r]));
}

async function saveBatch(client, user, writes) {
  if (!Array.isArray(writes) || !writes.length) fail('Nothing to save.');
  if (writes.length > 500) fail('Too many changes in one request.');

  // 1. Read the request: which table, which row, upsert or delete
  const up = {}; const del = {};
  for (const w of writes) {
    const path = String(w?.path || '');
    const slash = path.indexOf('/');
    const table = BY_NAME[path.slice(0, slash)];
    if (!table || slash < 0) fail(`Unknown table in "${path}".`);
    if (w.row === null || w.row === undefined) {
      if (!(DELETABLE[table.name] || []).includes(user.role)) fail(`Rows in ${table.name} cannot be deleted.`, 403);
      const key = pkFromPath(table, path.slice(slash + 1));
      if (!key) fail(`Invalid key in "${path}".`);
      (del[table.name] ||= []).push(key);
    } else {
      if (typeof w.row !== 'object') fail('Each change must be a row.');
      (up[table.name] ||= []).push(toDb(table, w.row));
    }
  }

  // 2. Role permissions
  for (const name of Object.keys(up)) {
    if (!WRITE_ACCESS[user.role].includes(name)) fail(`A ${user.role.toLowerCase()} cannot change ${name.replace(/_/g, ' ')} records.`, 403);
  }
  const rows = (name) => up[name] || [];

  // 3. Lock the current versions of the rows being changed (stops two users overwriting each other)
  const oldWO = await lockRows(client, BY_NAME.work_order, rows('work_order').map((r) => r.work_order_id));
  const oldItems = await lockRows(client, BY_NAME.inventory_item, rows('inventory_item').map((r) => r.item_id));
  const oldNotes = await lockRows(client, BY_NAME.notification, rows('notification').map((r) => r.notification_id));
  const oldMachines = await lockRows(client, BY_NAME.machine, rows('machine').map((r) => r.machine_id));

  // 4. Checks before saving --------------------------------------------

  // 4a. Audit fields can only name the signed-in user or the automatic MMS / IMS
  const actorOk = (v) => v === user.id || SYSTEM_ACTORS.includes(v);
  for (const h of rows('work_order_history')) if (!actorOk(h.changed_by)) fail('History can only be recorded in your own name.', 403);
  for (const wo of rows('work_order')) if (!oldWO.has(wo.work_order_id) && !actorOk(wo.created_by)) fail('Work orders can only be created in your own name.', 403);

  // 4b. Work order status changes must follow the state diagram and be written to WORK_ORDER_HISTORY
  const histByWO = {};
  for (const h of rows('work_order_history')) (histByWO[h.work_order_id] ||= []).push(h);
  const transitions = []; // { wo, from, to }
  for (const wo of rows('work_order')) {
    const old = oldWO.get(wo.work_order_id);
    if (old && old.created_at && wo.created_at && new Date(old.created_at).getTime() !== new Date(wo.created_at).getTime()) {
      fail(`${wo.work_order_id} was just created by another user. Your screen has been refreshed; please try again.`, 409);
    }
    const changes = (histByWO[wo.work_order_id] || [])
      .filter((h) => h.from_status !== h.to_status)
      .sort((a, b) => new Date(a.changed_at) - new Date(b.changed_at));
    let current = old ? old.status : null;
    for (const h of changes) {
      if ((h.from_status || null) !== current) {
        fail(`${wo.work_order_id} was changed by someone else (it is now ${current || 'new'}). Your screen has been refreshed; please try again.`, 409);
      }
      if (!TRANSITIONS[current || 'START'].includes(h.to_status)) {
        fail(`${wo.work_order_id} cannot move from ${current || 'creation'} to ${h.to_status}.`);
      }
      transitions.push({ wo, from: current, to: h.to_status, note: h.note });
      current = h.to_status;
    }
    if (current !== wo.status) fail(`The status change of ${wo.work_order_id} was not recorded in its history.`);
  }
  // History rows for orders that are not being saved must not change a status
  for (const [woId, hs] of Object.entries(histByWO)) {
    if (!rows('work_order').some((w) => w.work_order_id === woId) && hs.some((h) => h.from_status !== h.to_status)) {
      fail(`The status change of ${woId} was sent without the work order.`);
    }
  }

  // 4c. Who may make each move
  for (const t of transitions) {
    const key = `${t.from || 'START'}>${t.to}`;
    if ((key === 'Assigned>In Progress' || key === 'In Progress>Done') &&
        !(user.role === 'Technician' && t.wo.technician_id === user.id)) {
      fail('Only the assigned technician can start or complete this work order.', 403);
    }
    if ((key === 'Done>Closed' || key === 'Done>In Progress') && user.role !== 'Supervisor') {
      fail('Only the maintenance supervisor can approve or reject completed work.', 403);
    }
    if (key === 'On Hold>Open' && user.role !== 'Storekeeper') {
      fail('Only the store can release a work order from hold.', 403);
    }
    if (key === 'Done>In Progress' && String(t.note || '').replace(/^Rejected:\s*/, '').trim().length < 5) {
      fail('Rejection needs written feedback for the technician.');
    }
  }

  // 4d. Technicians may only update a machine's meter reading, and only upwards
  if (user.role === 'Technician') {
    for (const m of rows('machine')) {
      const old = oldMachines.get(m.machine_id);
      if (!old) fail('Technicians cannot add machines.', 403);
      for (const col of Object.keys(m)) {
        if (col !== 'operating_hours' && String(m[col] ?? null) !== String(old[col] ?? null)) {
          fail('Technicians can only record meter readings.', 403);
        }
      }
    }
  }
  for (const m of rows('machine')) {
    const old = oldMachines.get(m.machine_id);
    if (old && m.operating_hours < old.operating_hours) fail(`The meter reading must be at least the current ${old.operating_hours} h.`);
  }

  // 4e. Notifications: new ones are sent in your own name; existing ones can only be marked read by their recipient
  for (const n of rows('notification')) {
    const old = oldNotes.get(n.notification_id);
    if (!old) {
      if (!actorOk(n.sender)) fail('Notifications can only be sent in your own name.', 403);
    } else {
      if (old.employee_id !== user.id) fail('You can only mark your own notifications as read.', 403);
      Object.assign(n, { ...old, is_read: n.is_read }); // nothing else can change
    }
  }

  // 4f. Stock: quantities change only through receipts, issues and returns
  const txById = Object.fromEntries(rows('inventory_transaction').map((t) => [t.transaction_id, t]));
  for (const t of rows('inventory_transaction')) {
    if (t.storekeeper_id !== user.id) fail('Stock transactions are recorded in the storekeeper\'s own name.', 403);
  }
  const movement = {}; // item_id -> net change
  for (const l of rows('transaction_line')) {
    const tx = txById[l.transaction_id];
    if (!tx) fail(`Transaction lines must be saved together with transaction ${l.transaction_id}.`);
    const sign = tx.transaction_type === 'Issue' ? -1 : 1;
    movement[l.item_id] = (movement[l.item_id] || 0) + sign * l.quantity;
  }
  const itemIds = new Set([...Object.keys(movement), ...rows('inventory_item').map((i) => i.item_id)]);
  const extraOld = await lockRows(client, BY_NAME.inventory_item, [...itemIds].filter((id) => !oldItems.has(id)));
  for (const id of itemIds) {
    const old = oldItems.get(id) || extraOld.get(id);
    const incoming = rows('inventory_item').find((i) => i.item_id === id);
    if (!old) continue; // new catalog item with its opening quantity
    const expected = old.qty_on_hand + (movement[id] || 0);
    const actual = incoming ? incoming.qty_on_hand : old.qty_on_hand;
    if (!movement[id] && actual !== old.qty_on_hand) {
      fail(`Stock of ${old.item_name} can only change through receipts, issues and returns.`);
    }
    if (actual !== expected) {
      fail(`Stock of ${old.item_name} changed in the meantime (now ${old.qty_on_hand}). Your screen has been refreshed; please try again.`, 409);
    }
    if (expected < 0) fail(`Not enough ${old.item_name} in stock.`);
  }

  // 4g. Costs: labor = hours x the technician's hourly rate; parts = quantity consumed x unit cost
  const usagesByRecord = {};
  for (const u of rows('part_consumption')) {
    if (!near(u.line_cost, u.qty_consumed * u.unit_cost)) fail('Part cost must equal quantity consumed x unit cost.');
    (usagesByRecord[`${u.work_order_id}@${u.recorded_at}`] ||= []).push(u);
  }
  for (const r of rows('maintenance_record')) {
    if (r.technician_id !== user.id) fail('Maintenance records are saved in the technician\'s own name.', 403);
    const { rows: emp } = await client.query('select hourly_rate from employee where employee_id = $1', [r.technician_id]);
    if (!near(r.labor_cost, r.labor_hours * emp[0].hourly_rate)) fail('Labor cost must equal labor hours x hourly rate.');
    const parts = (usagesByRecord[`${r.work_order_id}@${r.recorded_at}`] || []).reduce((s, u) => s + Number(u.line_cost), 0);
    if (!near(r.inventory_cost, parts)) fail('Inventory cost must equal the cost of the parts consumed.');
    if (!near(r.total_cost, Number(r.labor_cost) + Number(r.inventory_cost))) fail('Total cost must equal labor cost + inventory cost.');
  }

  // 5. Save --------------------------------------------------------------
  for (const [name, keys] of Object.entries(del)) {
    const t = BY_NAME[name];
    for (const key of keys) {
      const where = t.pk.map((c, i) => `${c} = $${i + 1}`).join(' and ');
      await client.query(`delete from ${name} where ${where}`, t.pk.map((c) => key[c]));
    }
  }
  for (const name of ORDER) {
    const t = BY_NAME[name];
    for (const row of rows(name)) {
      const cols = Object.keys(row);
      const vals = cols.map((c) => row[c]);
      const ph = cols.map((_, i) => `$${i + 1}`).join(', ');
      let sql = `insert into ${name} (${cols.join(', ')}) values (${ph})`;
      if (!t.insertOnly) {
        const set = cols.filter((c) => !t.pk.includes(c)).map((c) => `${c} = excluded.${c}`).join(', ');
        sql += ` on conflict (${t.pk.join(', ')}) do update set ${set}`;
      }
      try {
        await client.query(sql, vals);
      } catch (e) {
        if (e.code === '23505') fail(`This was already recorded (${name.replace(/_/g, ' ')} ${t.pk.map((c) => row[c]).join(' / ')}). Your screen has been refreshed.`, 409);
        throw e;
      }
    }
  }

  // 6. Checks after saving (they see the database as it will be committed)
  const touchedWO = new Set([
    ...rows('work_order').map((w) => w.work_order_id),
    ...rows('inventory_transaction').map((t) => t.work_order_id).filter(Boolean),
  ]);
  for (const t of transitions) {
    const id = t.wo.work_order_id;
    if (t.to === 'Assigned') {
      const { rows: tech } = await client.query('select role, is_available, full_name from employee where employee_id = $1', [t.wo.technician_id]);
      if (!tech[0] || tech[0].role !== 'Technician') fail(`${id} must be assigned to a technician.`);
      if (!tech[0].is_available) fail(`${tech[0].full_name} is not available.`);
    }
    if (t.to === 'In Progress' && t.from === 'Assigned') {
      const { rows: pending } = await client.query(`
        select i.item_name, r.required_qty - coalesce(iss.qty, 0) as missing
        from work_order_requirement r join inventory_item i using (item_id)
        left join (select tl.item_id, sum(tl.quantity) qty from inventory_transaction t
                   join transaction_line tl using (transaction_id)
                   where t.work_order_id = $1 and t.transaction_type = 'Issue' group by tl.item_id) iss using (item_id)
        where r.work_order_id = $1 and r.required_qty > coalesce(iss.qty, 0)`, [id]);
      if (pending.length) fail(`Collect the items from the store first: ${pending.map((p) => `${p.missing} ${p.item_name}`).join(', ')}.`);
    }
    if (t.to === 'Done') {
      const { rows: recs } = await client.query(
        'select machine_working from maintenance_record where work_order_id = $1 order by recorded_at desc limit 1', [id]);
      if (!recs.length) fail('Add at least one maintenance record before submitting.');
      if (!recs[0].machine_working) fail('The latest record says the machine is not working.');
    }
    if (t.to === 'Closed') {
      const outstanding = await reconciliation(client, id);
      const open = outstanding.filter((o) => o.outstanding !== 0);
      if (open.length) fail(`Store reconciliation is not complete for ${id}: ${open.map((o) => `${o.outstanding} ${o.item_name}`).join(', ')} not returned.`);
    }
  }
  for (const id of touchedWO) {
    // Never more consumed and returned than issued, never more issued than required
    for (const o of await reconciliation(client, id)) {
      if (o.outstanding < 0) fail(`More ${o.item_name} returned or consumed than was issued for ${id}.`);
      if (o.required !== null && o.issued > o.required) fail(`More ${o.item_name} issued than ${id} requires.`);
    }
    const { rows: wo } = await client.query('select status, technician_id from work_order where work_order_id = $1', [id]);
    const { rows: issues } = await client.query(
      `select technician_id from inventory_transaction where work_order_id = $1 and transaction_type = 'Issue' and transaction_id = any($2)`,
      [id, Object.keys(txById)]);
    for (const iss of issues) {
      if (!['Assigned', 'In Progress'].includes(wo[0].status)) fail(`Items can only be issued to an Assigned or In Progress work order (${id} is ${wo[0].status}).`);
      if (iss.technician_id !== wo[0].technician_id) fail(`Only the assigned technician can collect items for ${id}.`);
    }
  }
  for (const u of rows('part_consumption')) {
    const { rows: it } = await client.query('select category, item_name from inventory_item where item_id = $1', [u.item_id]);
    if (it[0]?.category !== 'Spare Part') fail(`${it[0]?.item_name || u.item_id} is a tool; tools are returned, not consumed.`);
  }
  // One open work order per schedule
  const { rows: dup } = await client.query(`
    select schedule_id from work_order where schedule_id is not null and status <> 'Closed'
    group by schedule_id having count(*) > 1`);
  if (dup.length) fail(`Schedule ${dup[0].schedule_id} already has an open work order. Your screen has been refreshed.`, 409);

  return { saved: writes.length };
}

// issued / returned / consumed per item for one work order
async function reconciliation(client, woId) {
  const { rows } = await client.query(`
    with mv as (
      select tl.item_id,
             sum(case when t.transaction_type = 'Issue'  then tl.quantity else 0 end)::int as issued,
             sum(case when t.transaction_type = 'Return' then tl.quantity else 0 end)::int as returned
      from inventory_transaction t join transaction_line tl using (transaction_id)
      where t.work_order_id = $1 group by tl.item_id),
    c as (select item_id, sum(qty_consumed)::int as consumed from part_consumption where work_order_id = $1 group by item_id)
    select i.item_name, mv.issued, mv.returned, coalesce(c.consumed, 0) as consumed, r.required_qty as required,
           (mv.issued - mv.returned - coalesce(c.consumed, 0)) as outstanding
    from mv join inventory_item i using (item_id)
    left join c using (item_id)
    left join work_order_requirement r on r.work_order_id = $1 and r.item_id = mv.item_id`, [woId]);
  return rows;
}

module.exports = { saveBatch, RuleError, TRANSITIONS, reconciliation };
