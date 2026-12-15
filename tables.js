// ---------------------------------------------------------------------
// The 15 ERD tables and how each column maps to the field names the
// MaintenX user interface already uses.
//
// Each column is [interface field, database column, type].
// Types: text, int, num, bool, date (YYYY-MM-DD), ts (timestamp),
//        lines (list of steps stored as text, one per line),
//        role (supervisor <-> Supervisor)
// ---------------------------------------------------------------------

const TABLES = [
  {
    name: 'production_line', key: 'lines', route: 'production-lines', pk: ['line_id'],
    cols: [['id', 'line_id', 'text'], ['name', 'line_name', 'text'], ['area', 'area', 'text'], ['active', 'is_active', 'bool']],
  },
  {
    name: 'machine', key: 'machines', route: 'machines', pk: ['machine_id'],
    cols: [['id', 'machine_id', 'text'], ['lineId', 'line_id', 'text'], ['name', 'machine_name', 'text'],
      ['type', 'machine_type', 'text'], ['manufacturer', 'manufacturer', 'text'], ['installDate', 'install_date', 'date'],
      ['operatingHours', 'operating_hours', 'int'], ['avgDailyHours', 'avg_daily_hours', 'int'],
      ['criticality', 'criticality', 'text'], ['active', 'is_active', 'bool']],
  },
  {
    name: 'component', key: 'components', route: 'components', pk: ['component_id'],
    cols: [['id', 'component_id', 'text'], ['machineId', 'machine_id', 'text'], ['name', 'component_name', 'text'], ['active', 'is_active', 'bool']],
  },
  {
    name: 'employee', key: 'employees', route: 'employees', pk: ['employee_id'],
    cols: [['id', 'employee_id', 'text'], ['name', 'full_name', 'text'], ['role', 'role', 'role'],
      ['specialization', 'specialization', 'text'], ['hourlyRate', 'hourly_rate', 'num'],
      ['available', 'is_available', 'bool'], ['username', 'username', 'text']],
  },
  {
    name: 'maintenance_schedule', key: 'schedules', route: 'maintenance-schedules', pk: ['schedule_id'],
    cols: [['id', 'schedule_id', 'text'], ['machineId', 'machine_id', 'text'], ['componentId', 'component_id', 'text'],
      ['activity', 'required_activity', 'text'], ['instructions', 'instructions', 'lines'],
      ['thresholdHours', 'threshold_hours', 'int'], ['frequencyDays', 'frequency_days', 'int'],
      ['specialization', 'specialization', 'text'], ['priority', 'priority', 'text'], ['estHours', 'est_hours', 'num'],
      ['lastDoneDate', 'last_done_date', 'date'], ['lastDoneHours', 'last_done_hours', 'int'], ['active', 'is_active', 'bool']],
  },
  {
    name: 'schedule_requirement', key: 'scheduleReqs', route: 'schedule-requirements', pk: ['schedule_id', 'item_id'],
    cols: [['scheduleId', 'schedule_id', 'text'], ['itemId', 'item_id', 'text'], ['qty', 'planned_qty', 'int']],
  },
  {
    name: 'inventory_item', key: 'items', route: 'inventory-items', pk: ['item_id'],
    cols: [['id', 'item_id', 'text'], ['name', 'item_name', 'text'], ['category', 'category', 'text'], ['unit', 'unit', 'text'],
      ['unitCost', 'unit_cost', 'num'], ['onHand', 'qty_on_hand', 'int'], ['minStock', 'min_stock', 'int'], ['location', 'location', 'text']],
  },
  {
    name: 'work_order', key: 'workOrders', route: 'work-orders', pk: ['work_order_id'],
    cols: [['id', 'work_order_id', 'text'], ['type', 'work_order_type', 'text'], ['machineId', 'machine_id', 'text'],
      ['componentId', 'component_id', 'text'], ['scheduleId', 'schedule_id', 'text'], ['technicianId', 'technician_id', 'text'],
      ['supervisorId', 'supervisor_id', 'text'], ['title', 'title', 'text'], ['description', 'description', 'text'],
      ['specialization', 'specialization', 'text'], ['priority', 'priority', 'text'], ['status', 'status', 'text'],
      ['holdReason', 'hold_reason', 'text'], ['createdBy', 'created_by', 'text'], ['createdAt', 'created_at', 'ts'],
      ['dueDate', 'due_date', 'date'], ['startedAt', 'started_at', 'ts'], ['submittedAt', 'submitted_at', 'ts'], ['closedAt', 'closed_at', 'ts']],
  },
  {
    name: 'work_order_history', key: 'history', route: 'work-order-history', pk: ['work_order_id', 'changed_at'], insertOnly: true,
    cols: [['woId', 'work_order_id', 'text'], ['at', 'changed_at', 'ts'], ['from', 'from_status', 'text'],
      ['to', 'to_status', 'text'], ['by', 'changed_by', 'text'], ['note', 'note', 'text']],
  },
  {
    name: 'work_order_requirement', key: 'woReqs', route: 'work-order-requirements', pk: ['work_order_id', 'item_id'],
    cols: [['woId', 'work_order_id', 'text'], ['itemId', 'item_id', 'text'], ['qty', 'required_qty', 'int'],
      ['source', 'source', 'text'], ['preparedAt', 'prepared_at', 'ts']],
  },
  {
    name: 'inventory_transaction', key: 'txs', route: 'inventory-transactions', pk: ['transaction_id'], insertOnly: true,
    cols: [['id', 'transaction_id', 'text'], ['type', 'transaction_type', 'text'], ['woId', 'work_order_id', 'text'],
      ['storekeeperId', 'storekeeper_id', 'text'], ['technicianId', 'technician_id', 'text'],
      ['at', 'transaction_at', 'ts'], ['note', 'note', 'text']],
  },
  {
    name: 'transaction_line', key: 'txLines', route: 'transaction-lines', pk: ['transaction_id', 'item_id'], insertOnly: true,
    cols: [['txId', 'transaction_id', 'text'], ['itemId', 'item_id', 'text'], ['qty', 'quantity', 'int'], ['unitCost', 'unit_cost', 'num']],
  },
  {
    name: 'maintenance_record', key: 'records', route: 'maintenance-records', pk: ['work_order_id', 'recorded_at'], insertOnly: true,
    cols: [['woId', 'work_order_id', 'text'], ['at', 'recorded_at', 'ts'], ['technicianId', 'technician_id', 'text'],
      ['activity', 'activity_performed', 'text'], ['laborHours', 'labor_hours', 'num'], ['laborCost', 'labor_cost', 'num'],
      ['inventoryCost', 'inventory_cost', 'num'], ['totalCost', 'total_cost', 'num'], ['machineWorking', 'machine_working', 'bool']],
  },
  {
    name: 'part_consumption', key: 'usages', route: 'part-consumption', pk: ['work_order_id', 'recorded_at', 'item_id'], insertOnly: true,
    cols: [['woId', 'work_order_id', 'text'], ['at', 'recorded_at', 'ts'], ['itemId', 'item_id', 'text'],
      ['qty', 'qty_consumed', 'int'], ['unitCost', 'unit_cost', 'num'], ['cost', 'line_cost', 'num']],
  },
  {
    name: 'notification', key: 'notes', route: 'notifications', pk: ['notification_id'],
    cols: [['id', 'notification_id', 'text'], ['to', 'employee_id', 'text'], ['woId', 'work_order_id', 'text'],
      ['from', 'sender', 'text'], ['at', 'sent_at', 'ts'], ['text', 'message', 'text'], ['read', 'is_read', 'bool'],
      ['kind', 'kind', 'text'], ['page', 'link_page', 'text']],
  },
];

const BY_NAME = Object.fromEntries(TABLES.map((t) => [t.name, t]));

// Optional columns: notification.kind and notification.link_page are not in the
// approved ERD. If they are added later (ALTER TABLE), they are used
// automatically; until then they are worked out from the message text.
const OPTIONAL = { notification: ['kind', 'link_page'] };

// Called once at start-up: drops optional columns the database does not have.
async function loadSchema(pool) {
  const { rows } = await pool.query(
    "select table_name, column_name from information_schema.columns where table_schema = 'public'");
  const have = new Set(rows.map((r) => `${r.table_name}.${r.column_name}`));
  for (const t of TABLES) {
    const missing = t.cols.filter(([, col]) => !have.has(`${t.name}.${col}`));
    for (const [, col] of missing) {
      if (!(OPTIONAL[t.name] || []).includes(col)) throw new Error(`Database column ${t.name}.${col} is missing. Run the MaintenX schema script.`);
    }
    t.cols = t.cols.filter(([, col]) => have.has(`${t.name}.${col}`));
    t.derived = missing.map(([field]) => field);
  }
  return { hasPasswordHash: have.has('employee.password_hash') };
}

// Notification type and target screen, from the message text
function deriveNotification(n) {
  const text = n.text || '';
  const fromPerson = n.from && !['MMS', 'IMS'].includes(n.from);
  let kind = 'info';
  if (fromPerson && /^[^:]+ on WO-\d+: /.test(text)) kind = 'message';
  else if (/sent back|rejected|could not|failed/i.test(text)) kind = 'error';
  else if (/on hold|shortage|no available|still fails|only \d+|not enough/i.test(text)) kind = 'warning';
  else if (/ready at the store|approved|released|received/i.test(text)) kind = 'success';
  let page = null;
  if (!n.woId) {
    if (/pending issue/i.test(text)) page = 'pending';
    else if (/shortage/i.test(text)) page = 'shortages';
    else if (/will return/i.test(text)) page = 'returns';
    else if (/awaiting your approval/i.test(text)) page = 'approvals';
  }
  return { kind, page };
}
const BY_ROUTE = Object.fromEntries(TABLES.map((t) => [t.route, t]));

// Database row -> interface row
function toApp(table, dbRow) {
  const out = {};
  for (const [field, col, type] of table.cols) {
    let v = dbRow[col];
    if (v === undefined) v = null;
    if (type === 'lines') v = v ? String(v).split('\n') : [];
    else if (type === 'role' && v) v = v.toLowerCase();
    out[field] = v;
  }
  if (table.name === 'notification' && (table.derived || []).length) {
    const d = deriveNotification(out);
    if (table.derived.includes('kind')) out.kind = d.kind;
    if (table.derived.includes('page')) out.page = d.page;
  }
  return out;
}

// Interface row -> database row (unknown fields are ignored)
function toDb(table, appRow) {
  const out = {};
  for (const [field, col, type] of table.cols) {
    let v = appRow[field];
    if (v === undefined) v = null;
    // empty choices from forms ("no component") are stored as NULL
    if (v === '' && (type !== 'text' || col.endsWith('_id'))) v = null;
    if (v !== null) {
      if (type === 'lines') v = Array.isArray(v) ? v.join('\n') : String(v);
      else if (type === 'role') v = String(v).charAt(0).toUpperCase() + String(v).slice(1).toLowerCase();
      else if (type === 'int') v = Number.isFinite(Number(v)) ? Math.round(Number(v)) : null;
      else if (type === 'num') v = Number.isFinite(Number(v)) ? Number(v) : null;
      else if (type === 'bool') v = Boolean(v);
      else v = String(v);
    }
    out[col] = v;
  }
  return out;
}

// "S-001~SP-002" -> { schedule_id: 'S-001', item_id: 'SP-002' }
function pkFromPath(table, key) {
  const parts = table.pk.length === 1 ? [key] : key.split(/[~@]/);
  if (parts.length !== table.pk.length) return null;
  return Object.fromEntries(table.pk.map((c, i) => [c, parts[i]]));
}

module.exports = { TABLES, BY_NAME, BY_ROUTE, toApp, toDb, pkFromPath, loadSchema };
