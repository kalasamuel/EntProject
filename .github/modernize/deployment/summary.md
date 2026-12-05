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
  dependency readiness. Production readiness intentionally returns 503 while
  only local-disk media storage is implemented.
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
- Full backend test suite: 63 passed, 6 failed, 44 skipped. Failures observed
  in analytics/management/class/content/job-queue tests:
  `learning events deduplicate and organisation metrics are scoped`,
  `instructors create classes, add students by email and assign lessons`,
  `platform administrator creates course, module, lesson, translation and
  version`, `organisations manage settings, programme courses and cohort
  courses`, `keeps background failures measurable without logging their
  messages`, and `organisation, programme, cohort, instructor, and learner
  management`. These failures are outside the deployment-only scope and were
  not modified.

## Explicit blockers / not claimed

- Docker and Nginx executables are unavailable locally; image builds,
  `docker compose config`, and Nginx runtime/config validation were not run.
- No local `pip-audit` executable or PostgreSQL service was available.
- Azure Blob private/signed access, tenant-scoped upload/stream/delete
  lifecycle and existing-media migration remain unimplemented. This is
  intentional: no provider implementation was evidenced, and fabricating one
  would violate ADR-004 and the privacy boundary. The readiness gate remains
  closed in production.
- No Azure, SMTP delivery, TLS certificate/renewal, or privacy/safeguarding
  external success is claimed. Child-media processing remains disabled by
  default; required approvals remain outstanding.
- Required `appmod-version-control` tooling was not exposed, no branch was
  provided, and no direct Git command was run. Branch preparation/final commit
  remain blocked on the mandated version-control tool.
- The appmod plan/preview tools were also not exposed; planning artifacts were
  prepared from direct repository inspection and reviewed locally.
- No Phase 41 work was started.
