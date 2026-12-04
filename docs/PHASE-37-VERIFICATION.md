# Phase 37 Verification: Offline-First PWA

## Scope delivered

- Added installable PWA metadata, a versioned service worker, precached
  production app assets, offline navigation fallback, and an offline page.
- Added learner-authorized offline lesson packages containing approved media,
  with optional video download subject to storage, size, and connection limits.
- Added IndexedDB persistence for lesson packages, media blobs, device
  revisions, and queued activities. Offline quiz attempts remain provisional
  and are not scored or used to grant competencies or certificates.
- Added CSRF-protected, idempotent, revision-aware sync with content-version
  and entitlement checks, partial results, and retained conflicts.
- Added account ownership checks, account-switch confirmation, and a sign-out
  gate that clears private offline data before server logout completes.

## Verification

| Check | Result |
|---|---|
| React/Vite test suite (`npx vitest run --maxWorkers=1` in `react-app`) | PASS — 7 files, 24 tests |
| Production build (`npm run build` in `react-app`) | PASS — Vite reports a non-blocking chunk-size warning |
| Targeted backend offline, learner quiz, and migration-parity tests | PASS — SQLite cases pass; PostgreSQL cases skipped |
| Backend syntax checks for changed JavaScript files | PASS |
| `git diff --check` | PASS |
| Full backend suite | 56 passed, 3 failed, 40 skipped; the same unrelated SQLite/analytics failures were already documented during Phase 36 |

The full backend failures are:

- `analytics.test.js`: the existing completion-rate definition assertion expects
  the word "eligible".
- `content.test.js`: the existing course/content workflow returns HTTP 500 at
  its lesson-progress assertion.
- `management.test.js`: the existing organisation-management workflow returns
  HTTP 500 at its cohort-enrolment assertion.

## Limitations

- PostgreSQL execution and schema parity could not be exercised because
  `TEST_DATABASE_URL` is not configured.
- The production build and service-worker behavior tests passed, but an
  installed-browser/offline-device run was not available in this verification
  environment.
- The frontend build emits a non-blocking warning that its JavaScript bundle is
  larger than 500 kB.

Phase 37 is complete. Stop here and wait for explicit approval before starting
Phase 38.
