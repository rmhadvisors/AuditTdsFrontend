# Audit TDS – frontend

React (Vite) page to upload the Tally `Master.json` and `Transactions.json`, wait while the backend processes them,
and download the TDS working Excel.

## Run
Easiest: double-click `start.bat` in the AuditTDS folder (starts backend + frontend and opens the browser).

Manually:
```
# terminal 1
cd backend
uvicorn app.main:app --port 8000

# terminal 2
cd frontend
npm install        # first time only
npm run dev        # http://localhost:5173
```
Requests to `/api` are forwarded to the backend on port 8000 (see `vite.config.js`).
To point at a backend elsewhere, set `VITE_API_URL` (e.g. `VITE_API_URL=http://server:8000 npm run build`).
