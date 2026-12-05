# Phase 40 — Deployment and Production Readiness Plan

## Application analysis

- Backend: Node.js 22 / Express, PostgreSQL primary with SQLite test/development
  support; migrations are in `backend/migrations/`, with checksums tracked by
  `backend/src/migrations.js`.
- The server currently applies migrations during backend startup. Compose waits
  for PostgreSQL, but has no separate migration job.
- `Dockerfile.backend` installs Node dependencies but not the Python
  `faster-whisper` requirements, and copies a nonexistent
  `backend/transcribe.py`; the actual script is `backend/src/transcribe.py`.
- Frontend is React/Vite, built by `Dockerfile.frontend`; Docker build contexts
  are the repository root and there is no `.dockerignore`.
- Existing media writes to backend-local disk and learner media routes proxy
  private files after application access checks. No Azure Blob client, signed
  URL flow, or object-storage abstraction exists. ADR-004 requires Azure Blob
  Storage in production. Do not claim or emulate its implementation; preserve
  the current privacy restrictions and report Azure storage as a production
  blocker.
- SMTP is already selected by default in production and local email simulation
  is rejected there; require a valid production sender as an additional
  configuration check.
- Nginx currently serves React and `/api/` over HTTP with some secure headers.
  HTTPS is documented as an approved external TLS termination boundary.
- Existing backend Node tests and React Vitest tests are configured. PostgreSQL
  migration tests are conditional on `TEST_DATABASE_URL`; no lint command is
  configured in either package.
- Do not enable child-media processing or claim completion of privacy,
  safeguarding, Azure, SMTP, or TLS approval.

## Scope and artifacts

1. `Dockerfile.backend`: correct source paths, install runtime Python
   dependencies into a dedicated venv, include ffmpeg, production-only runtime
   dependencies, and run as a non-root user.
2. `Dockerfile.frontend` and root `.dockerignore`: keep root build contexts
   small and exclude virtual environments, node_modules, local data, and
   credentials.
3. `docker-compose.yml`: add a PostgreSQL-health-gated one-shot migration
   service; make backend depend on successful migration completion; use
   readiness for backend health; keep processing disabled by default.
4. `backend/src/server.js`: allow the production server to skip automatic
   migrations after the one-shot job; retain migration behavior for tests and
   local development.
5. `backend/src/app.js`: expose distinct liveness and readiness endpoints
   while preserving existing health-route compatibility.
6. `backend/src/email.js` and focused tests: require a non-placeholder sender
   for production SMTP.
7. `nginx.conf` and `nginx-https.conf.example`: retain React/API/certificate
   routes, set upload limits, streaming/upload proxy behavior, and secure
   headers. TLS remains an operator-configured approved edge/template; no
   certificate or HTTPS success will be claimed.
8. `.github/workflows/deployment-readiness.yml`: install dependencies, run
   backend/frontend tests, run PostgreSQL migration tests, build frontend and
   Docker images, audit dependencies, and validate Compose/Nginx configuration.
9. `docs/DEPLOYMENT.md`: document the migration process, HTTPS boundary,
   object-storage blocker and operational prerequisites.
10. Add tests for readiness/liveness and production SMTP sender validation.
11. Keep production readiness blocked while the only media provider is local
    disk; a production health check must not represent that as compliant with
    ADR-004.

## Explicitly out of scope / blocked

- Implementing Azure Blob Storage, SAS issuance, provider streaming/deletion,
  media-key migrations, or tenant-scoped object lifecycle is not safe to
  substitute with an unverified local or fake provider. It remains required
  before production; current privacy/safeguarding approvals remain required.
- No cloud deployment, certificate provisioning, live SMTP test, real media
  processing, or Phase 41 work.

## Validation

- `npm test` from `backend/`.
- `npm test` and `npm run build` from `react-app/`.
- PostgreSQL migration tests when a disposable PostgreSQL service is available.
- Validate the Compose model with a validation-only environment value, Nginx
  config with the built image, Docker builds when Docker is available, and
  dependency audits where network/package audit services are available.
- Record unavailable services and exact failures; do not infer external success.
