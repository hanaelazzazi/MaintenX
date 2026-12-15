MaintenX REST API
=================

Integrated Maintenance (MMS) and Inventory (IMS) Management System for AUC Pharma.
Node.js + Express, PostgreSQL on Supabase. All data is JSON.

Base URL: this server's address, e.g. https://maintenx-api.onrender.com


1. Public endpoints
-------------------

GET  /api/health
     Checks that the API is running and the database answers.
     200 {"status":"ok","database":"connected","time":"...","work_orders":18}

GET  /api/docs
     This document.

POST /api/auth/login
     Body: {"username":"hany.farouk","password":"..."}
     200 {"token":"<JWT>","user":{...}}      401 wrong username or password
     429 after 10 failed attempts (15-minute lock for that username)
     The token is valid for 12 hours. Each employee signs in with their own
     username; the password is checked on the server only (DEMO_PASSWORD
     setting, or a per-person bcrypt hash if employee.password_hash is added).

GET  /api/auth/directory
     Names, roles and usernames for the sign-in screen (no rates or passwords).


2. Protected endpoints
----------------------

Send the token on every request:  Authorization: Bearer <JWT>
Missing or expired token -> 401.

GET  /api/auth/me                      The signed-in employee.
GET  /api/state                        All 15 tables in one consistent snapshot (what the interface loads).

Read one table (list), or one row by its id:
GET  /api/production-lines             GET /api/production-lines/:id
GET  /api/machines                     GET /api/machines/:id
GET  /api/components                   GET /api/components/:id
GET  /api/employees                    GET /api/employees/:id
GET  /api/maintenance-schedules        GET /api/maintenance-schedules/:id
GET  /api/schedule-requirements
GET  /api/inventory-items              GET /api/inventory-items/:id
GET  /api/work-orders                  GET /api/work-orders/:id
GET  /api/work-order-history
GET  /api/work-order-requirements
GET  /api/inventory-transactions       GET /api/inventory-transactions/:id
GET  /api/transaction-lines
GET  /api/maintenance-records
GET  /api/part-consumption
GET  /api/notifications                GET /api/notifications/:id

Reports:
GET  /api/reports/costs                (Supervisor only) Labor, inventory and total cost per work order, plus totals.
                                       Inventory cost counts consumed spare parts only.
GET  /api/work-orders/:id/reconciliation
                                       Issued, returned, consumed and outstanding quantity per item.


3. Saving changes
-----------------

POST /api/batch
     Body: {"writes":[{"path":"<table>/<key>","row":{...}}, ...]}

     Every button in the interface (report a problem, assign, issue items,
     record maintenance, approve, ...) sends the rows it creates or changes
     in one request. The server checks them and saves them in ONE database
     transaction: all rows are saved, or none.

     Example: a storekeeper receives 10 air filters
     {"writes":[
       {"path":"inventory_transaction/TX-0026","row":{"id":"TX-0026","type":"Receipt","woId":null,
         "storekeeperId":"E-200","technicianId":null,"at":"2026-12-15T09:00:00Z","note":"Supplier delivery"}},
       {"path":"transaction_line/TX-0026~SP-005","row":{"txId":"TX-0026","itemId":"SP-005","qty":10,"unitCost":120}},
       {"path":"inventory_item/SP-005","row":{"id":"SP-005","name":"Air Filter G4","category":"Spare Part",
         "unit":"pcs","unitCost":120,"onHand":15,"minStock":4,"location":"Bin C4"}}
     ]}

     200 {"ok":true,"saved":3}
     400 a business rule is broken (message explains which)
     403 your role may not make this change
     409 someone else changed the same data first; reload and try again

Rules enforced by the server on every save:
  - Role permissions: Supervisor (assets, schedules, employees, approvals),
    Technician (meter readings, execution, maintenance records, part consumption),
    Storekeeper (items, receipts, issues, returns). There is no Engineer role.
  - Work order states follow the state diagram only:
      Open -> On Hold (items short)          On Hold -> Open (stock received, storekeeper)
      Open -> Assigned (available technician)
      Assigned -> In Progress (assigned technician, all items collected)
      In Progress -> Done (at least one record, machine working)
      Done -> In Progress (supervisor rejects, feedback required)
      Done -> Closed (supervisor approves, store reconciled)
  - Every status change must come with its WORK_ORDER_HISTORY row.
  - Stock changes only through Receipt, Issue and Return transactions;
    it can never go negative; no item is issued beyond the requirement,
    and no more is returned or consumed than was issued.
  - Transactions, history, maintenance records and part consumption are
    insert-only: a repeated or duplicate save is rejected.
  - Labor cost = labor hours x the technician's hourly rate (saved on the record).
    Inventory cost = quantity consumed x unit cost. Total = labor + inventory.
    Only consumed spare parts count; tools cannot be consumed.
  - Only one open work order per maintenance schedule.
  - Concurrent edits: rows are locked during the save; if another user
    changed the same work order or stock first, the save is refused (409).

Error format: {"error":"<message>"}
