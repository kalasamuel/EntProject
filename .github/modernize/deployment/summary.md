# Phase 40 — Deployment and Production Readiness Summary

## Completed

- Corrected backend image source layout, including the actual
  `backend/src/transcribe.py` path; added production Node dependencies,
  isolated Python virtualenv/dependencies, ffmpeg and a non-root runtime.
- Added root `.dockerignore` protections against local environments, test
  data, credentials, generated files and bulky repository paths; corrected
  `.gitignore` exclusions for dependency trees, local data and build output.
- Added a PostgreSQL-health-gated one-shot Compose migration service and made
  production backend startup skip automatic migrations; backend startup waits
  for successful migration completion.
- Split liveness (`/api/health/live`, with `/api/health` compatibility) from
  dependency readiness. Production readiness checks the configured Azure
  media container; production rejects local-disk media storage.
- Added private Azure Blob storage for production, including tenant-scoped
  uploads, authorized proxy/range streaming, short-lived read-only SAS access,
  attachment deletion with ownership/audit checks, and idempotent legacy-media
  import that retains the local originals.
- Tightened production SMTP configuration with a valid non-local sender and
  required STARTTLS unless implicit TLS is configured.
- Hardened Nginx upload/streaming proxy settings and secure headers; supplied
  an optional TLS template and documented certificate mounting and trusted
  forwarding requirements.
- Added CI workflow for dependency installation, backend/frontend tests,
  PostgreSQL migrations, frontend build, JS/Python dependency audits, image
  builds and Compose/Nginx validation.
- Updated deployment and known-issues documentation; added focused readiness
  and SMTP tests.

## Verification

- Focused backend SMTP/security tests: 6 passed, 0 failed, 3 PostgreSQL tests
  skipped because `TEST_DATABASE_URL` is unset.
- Migration parity/schema tests: 9 passed, 0 failed, 13 skipped, including
  PostgreSQL-only checks without a configured PostgreSQL service.
- Frontend tests: 27 passed.
- Frontend production build: passed; Vite reports the main JS bundle
  (548.33 kB) exceeds its 500 kB advisory threshold.
- Backend and frontend `npm audit --audit-level=high`: 0 vulnerabilities each.
- Compose and CI YAML parsed successfully; Docker input paths checked.
- No lint command is configured in the backend or frontend package scripts, so
  the CI workflow runs the configured test/build tasks without inventing a
  lint command.
- Full backend test suite: 72 passed, 5 failed, 46 skipped. Failures observed
  in analytics/management/class/content/job-queue tests:
  `learning events deduplicate and organisation metrics are scoped`,
  `instructors create classes, add students by email and assign lessons`,
  `platform administrator creates course, module, lesson, translation and
  version`, `organisations manage settings, programme courses and cohort
  courses`, and `organisation, programme, cohort, instructor, and learner
  management`. These previously recorded baseline failures are outside the
  deployment scope and were not modified.
- Focused Azure SDK/storage, migration, ownership, range-streaming and
  learner-media tests pass with provider fakes. Frontend standalone validation
  passed its build, 27 tests and two HTTP route probes. Backend standalone
  syntax and liveness/readiness probes passed; its full-suite assertion fails
  on the five baseline failures.
- Backend and frontend high-severity dependency audits each report zero
  vulnerabilities.

## Explicit blockers / not claimed

- Docker and Nginx executables are unavailable locally; image builds,
  `docker compose config`, and Nginx runtime/config validation were not run.
- No local `pip-audit` executable or PostgreSQL service was available.
- Azure SDK behavior was tested with an SDK fake, not a live account. Azure
  identity/container permissions, migration cutover, actual SAS access,
  backup/lifecycle, Docker/Compose and Nginx execution, CI workflow execution,
  SMTP delivery, TLS renewal and privacy/safeguarding approval remain
  unverified or operator-owned.
- PostgreSQL application variants were skipped locally because
  `TEST_DATABASE_URL` is unset. Child-media processing remains disabled by
  default in production.
- Phase 40 is approved. Phase 41 is authorized by the user, but its detailed
  scope has not been supplied in the repository or current phase instructions.
