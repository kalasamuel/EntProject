# Phase 26 — Integration, Deployment and Institutional Pilot

## 1. Implementation summary

Phase 26 adds container and deployment configuration, environment guidance,
health/monitoring requirements, pilot design, measurable performance targets,
and final institutional acceptance criteria.

## 2. Container integration

- React/Nginx frontend container
- Node/Express API container
- Python-capable backend image for Whisper worker
- PostgreSQL container
- Persistent PostgreSQL volume
- Persistent backend data/upload volume
- Nginx API proxy

Docker is not installed on this verification machine, so the container runtime
could not be built or started here. Configuration syntax and runtime behavior
must be verified on the deployment host.

## 3. Environment readiness

- Development, test, staging, and production definitions are documented.
- Production secrets remain environment variables.
- SMTP, database, frontend origin, Gemini, and instructor credentials are
  separated by environment.
- SQLite fallback remains development compatibility only.

## 4. Monitoring

Monitor API health, database connectivity, failed jobs, storage availability,
AI/provider failures, processing duration, HTTP 5xx, and usage/cost. Do not
log private learner content or secrets.

## 5. Backup readiness

PostgreSQL custom-format backup and SHA-256 checksum scripts exist. A local
backup succeeded. A restoration target could not be created because the
`edtech_app` test role lacks CREATE DATABASE permission. Final restore evidence
must be performed by a database administrator before production pilot.

## 6. Pilot readiness

The pilot plan begins with a small 20–50 learner controlled cohort using
approved English/Luganda curriculum and synthetic or authorised media.

## 7. Acceptance status

| Criterion | Status |
|---|---|
| Container configuration prepared | MET |
| Container runtime verified | BLOCKED — Docker unavailable on this host |
| API/frontend integration tests | MET |
| Security tests | MET |
| Backup script | MET |
| Restore test | BLOCKED — restore-role permissions and target required |
| Controlled pilot | NOT STARTED — requires approved institution |
| Production accreditation claim | NOT CLAIMED |

STOP. Phase 26 complete as a deployment/pilot readiness report. Final
institutional deployment and live pilot require explicit operational approval
and execution outside this local verification environment.
