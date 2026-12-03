# Test Cases

## Metadata

| Field | Value |
|-------|-------|
| Project | EdTech |
| Module | react-app |
| Migration Scope | Preserve React route, interaction, localization, and visual behavior during later LMS implementation |
| Created At | 2026-12-03 |
| Status | baseline (frozen) |
| Testing Conventions | Playwright Test, Chromium, 1440x900/768x1024/375x812 viewports, Vitest/jsdom for components |

## Existing Test Coverage

| Entry Point | Existing Test (FQ name) | Categories Covered |
|---|---|---|
| `Browser route matrix` | `react-app/e2e/routes.e2e.js#all legacy paths render directly and survive refresh without page errors` | happy-path, boundary |
| `English/Luganda controls` | `react-app/e2e/final-quality.e2e.js#all source pages expose working English and Luganda language controls` | happy-path, special-input |
| `Internal links and anchors` | `react-app/e2e/final-quality.e2e.js#all internal links resolve to source routes and existing in-page targets` | happy-path, boundary |
| `Catalogue and landing interactions` | `react-app/e2e/interactions.e2e.js#catalogue filters, course routing, and landing modal work together` | happy-path, boundary |
| `Learner and auth interactions` | `react-app/e2e/interactions.e2e.js#demo login routes by role and learner tabs and assessment feedback update` | happy-path, special-input |
| `Visual regressions` | `react-app/e2e/visual-regression.e2e.js#capture all pages at the source baseline viewports` | happy-path, boundary |
| `Backend proxy dependencies` | `react-app/e2e/routes.e2e.js` plus all route and interaction suites | failure |

## Entry-Point Inventory

| Entry Point | Type | Source (file:symbol) | Covered by |
|---|---|---|---|
| Browser route matrix for all 35 legacy paths | HTTP | `react-app/e2e/routes.e2e.js:routes` | existing |
| `GET /api/learner/lessons` | HTTP | `react-app/src/pages/LearnerPages.jsx` | existing Playwright learner suites |
| `GET /api/instructor/lessons` | HTTP | `react-app/src/pages/InstructorLessonWorkflow.jsx` | existing Playwright instructor suites |
| English and Luganda language controls | Public method | `react-app/src/context/LanguageContext.jsx` | existing |
| Catalogue search/filter/modal flows | Public method | `react-app/src/pages/PublicPages.jsx` | existing |
| Visual viewport matrix | HTTP | `react-app/e2e/visual-regression.e2e.js` | existing |

## Test Cases

### TC-FE-001 — Direct legacy route and refresh — happy-path

| Field | Value |
|-------|-------|
| ID | TC-FE-001 |
| Category | happy-path |
| Entry Point Type | HTTP |
| Entry Point | Browser route matrix for all 35 legacy paths |
| Description | Every recognized legacy path renders `main`, has a visible `h1`, has a non-empty title, and survives direct refresh. |

**Trigger**

Navigate Chromium to each route listed in `testdata/inputs/legacy-routes.json`, wait for `commit`, assert the page surface, reload, and assert the page surface again.

**Preconditions**

- The Vite frontend is running on `http://127.0.0.1:5173`.
- The backend API is running on `127.0.0.1:3001` for API-backed route responses.
- No real provider credentials are required.

**Expected Response**

For each route, HTTP 200; `main` and `h1` remain visible; the document title is non-empty; the browser reports zero page errors and zero console errors.

**Resource Verification**

- No external state mutation occurs.
- The route content remains available after refresh.

**Negative Verification**

- No navigation opens a blank page.
- No route refresh produces a document title of empty string.
- No page error or console error is recorded.

**Data References**

- `testdata/inputs/legacy-routes.json`

### TC-FE-002 — Route matrix boundary viewports — boundary

| Field | Value |
|-------|-------|
| ID | TC-FE-002 |
| Category | boundary |
| Entry Point Type | HTTP |
| Entry Point | Visual viewport matrix |
| Description | All 35 routes render without horizontal overflow at the minimum, tablet, and desktop baseline viewports. |

**Trigger**

Capture each route at 1440x900, 768x1024, and 375x812 and compare dimensions and diagnostics to the immutable source baselines.

**Preconditions**

- Chromium device scale factor is 1.
- Baselines exist under `docs/visual-baselines/`.
- React captures exist under `docs/phase-10-screenshots/`.

**Expected Response**

105 captures complete; every document has `scrollWidth <= clientWidth`; no page error, console error, failed request, or exhausted retry is recorded.

**Resource Verification**

- Exactly 105 viewport captures are produced for the 35 routes and three viewports.
- Each route title and selected language state match the expected baseline.

**Negative Verification**

- No capture has horizontal overflow.
- No baseline image is regenerated from React output.

**Data References**

- `testdata/inputs/viewport-matrix.json`

### TC-FE-003 — Language toggle with unicode — special-input

| Field | Value |
|-------|-------|
| ID | TC-FE-003 |
| Category | special-input |
| Entry Point Type | Public method |
| Entry Point | English and Luganda language controls |
| Description | Luganda text, including reserved characters and unicode, persists across route navigation and refresh. |

**Trigger**

Open a route containing translated labels, select Luganda, navigate to another route, and reload the browser.

**Preconditions**

- Browser local storage is available.
- No stored language preference exists before the trigger.

**Expected Response**

The selected language control equals Luganda and translated text remains active after navigation and reload; switching back restores English.

**Resource Verification**

- Local storage key `edtech-language` equals `lg` after Luganda selection.
- Local storage key `edtech-language` equals `en` after switching back.

**Negative Verification**

- No route loses the selected language control.
- No protected brand or source-string element is translated.

**Data References**

- `testdata/inputs/language-values.json`

### TC-FE-004 — Backend unavailable — failure

| Field | Value |
|-------|-------|
| ID | TC-FE-004 |
| Category | failure |
| Entry Point Type | HTTP |
| Entry Point | `GET /api/learner/lessons` |
| Description | API-backed browser views do not report false success when the backend proxy is unavailable. |

**Trigger**

Run the frontend while port 3001 has no listening backend process and navigate to `/pages/learner/dashboard.html`.

**Preconditions**

- Vite is running on port 5173.
- Port 3001 has no backend listener.

**Expected Response**

Vite proxy returns a connection failure rather than a learner-lessons success payload; the route does not claim that API lessons loaded.

**Resource Verification**

- No browser-side lesson data is marked loaded or published.
- No database or upload resource is changed.

**Negative Verification**

- No published lesson is shown when the API is unavailable.
- No successful API 200 response is fabricated.

**Data References**

- None.

## Required Field Checklist (Freeze Gate)

- [x] IDs unique and formatted `TC-FE-NNN`.
- [x] Categories use only the four allowed values.
- [x] Entry Point Type labels match the catalog.
- [x] Entry points are exact routes or public interfaces.
- [x] Triggers specify navigation, viewport, or API state.
- [x] Preconditions state frontend/backend state.
- [x] Expected responses state exact route, status, or UI outcome.
- [x] Resource verification names browser state or storage state.
- [x] Failure negative verification names prohibited outcomes.
- [x] All data references exist.

## Coverage Gate

- [x] Existing Playwright tests cover the route and interaction entry points.
- [x] Happy, boundary, special-input, and failure buckets are represented.
