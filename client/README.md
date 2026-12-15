# MaintenX frontend

The existing MaintenX interface, connected to the MaintenX REST API.

    index.html        the MaintenX interface (unchanged design)
    maintenx-api.js   connects the interface to the API: sign-in, loading, saving, live refresh
    config.js         the API address (https://maintenx-backend-fbdi.onrender.com)
    vercel.json       Vercel settings (no caching, so updates show at once)

No build step is needed. All application data comes from the API (Supabase);
the browser keeps only the sign-in token. No database credentials or secrets
are in these files.

Deploy: Vercel > Add New > Project > import the repository > Root Directory
"client" > Framework Preset "Other" > Deploy. Then on Render set CORS_ORIGIN
to the Vercel address.
