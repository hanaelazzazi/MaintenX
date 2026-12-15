# MaintenX API (backend)

Node.js + Express REST API for MaintenX, the integrated Maintenance (MMS) and
Inventory (IMS) system for AUC Pharma. It connects to the Supabase PostgreSQL
database (15 tables) and enforces the business rules on the server.

```
server/
  package.json        dependencies and start command
  .env.example        settings template (copy to .env)
  API.md              API documentation (also served at /api/docs)
  src/index.js        starts the server, health check, error handling
  src/db.js           database connection (uses DATABASE_URL)
  src/auth.js         sign-in, tokens, role checks
  src/tables.js       the 15 tables and their columns
  src/rules.js        business rules: state diagram, stock, costs, permissions
  src/routes/api.js   REST endpoints
```

## Run it on your computer

1. Install Node.js 20 or newer (nodejs.org, "LTS").
2. Open a terminal in this `server` folder and run `npm install`.
3. Copy `.env.example` to a new file named `.env` and fill in the values.
4. Run `npm start`, then open http://localhost:4000/api/health

## Deploy on Render

Web Service, Root Directory `server`, Build `npm install`, Start `npm start`,
Health Check Path `/api/health`, and the variables from `.env.example`.
