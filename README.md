# MediaVault preview

Local watch history, progress tracking, import tools and a Chromium companion. The sample uses original landscape graphics. No account exports or production credentials are included.

## Local setup

Use Node 22 and a disposable local PostgreSQL database. Run `npm ci` in backend, tests and frontend. Set DATABASE_URL to your test PostgreSQL URL and JWT_SECRET to a unique random value in the backend environment. Use a fresh database. Run `npm start` from backend and `npm run dev` from frontend. Open http://localhost:5173 in a separate browser profile. The API listens on loopback port 5000.

The optional unpacked extension in extension/ reads playback on the sites listed in its manifest. Enable it only for authorized test content. Use a throwaway browser profile and synthetic account. Watch links and positions can sync to your local API. External metadata requests can send title queries to AniList. Keep external AI keys unset for offline testing.

## Checks

From the root in PowerShell after installing dependencies

```powershell
$env:MEDIAVAULT_DB_TEST='1'
node --test tests/*.mjs backend/test/*.js frontend/test/*.mjs
npm run build --prefix frontend
```

The tests use simulated playback and a temporary local PostgreSQL engine. Live provider compatibility and hosted sync are outside this preview.
