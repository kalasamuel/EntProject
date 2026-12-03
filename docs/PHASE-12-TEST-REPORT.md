# Phase 12 — Test Report

## Environment

| Tool | Value |
|---|---|
| OS | Windows |
| Node.js | 22.13.1 |
| npm | 11.2.0 |
| Python | 3.13.1 |
| Chromium | Playwright-managed |
| Integration mode | mock |

## Verification results

| Check | Result | Evidence |
|---|---|---:|
| React `npm ci` | PASS | 107 packages installed; 0 npm vulnerabilities |
| Backend `npm ci` | PASS | 108 packages installed; 0 npm vulnerabilities |
| React `npm test` | PASS | 3 files, 9 tests |
| React `npm run build` | PASS | Vite production bundle created |
| Backend `npm test` | PASS | 20 tests |
| Python environment | PASS | `faster-whisper` 1.2.1 dependencies installed |
| Python syntax | PASS | `compileall` completed with no errors |
| Playwright first run | FAIL | Backend was not running; 10/12 passed |
| Playwright with backend | PASS | 12/12 passed |
| Backend live probe | PASS | `GET /api/learner/lessons` returned 200 |
| Visual route matrix | PASS | 105 desktop/tablet/mobile captures |
| Source integrity | PASS | 191/191 preserved; 75/75 current source matches |

## Reproducing the browser baseline

Start the backend with a local test token, then run the frontend browser suite:

```powershell
cd backend
$env:INSTRUCTOR_API_TOKEN='phase12-local-verification-token-2026'
$env:PORT='3001'
$env:HOST='127.0.0.1'
npm start
```

In a second terminal:

```powershell
cd react-app
$env:INSTRUCTOR_API_TOKEN='phase12-local-verification-token-2026'
npm run test:e2e
```

Do not use real Gemini or Google credentials in ordinary automated tests.
