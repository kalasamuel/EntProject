# EdTech Deployment Guide

## Environment separation

Use separate credentials and databases for:

| Environment | PostgreSQL | Email | Gemini | Frontend origin |
|---|---|---|---|---|
| Local | `edtech_test` or personal database | local adapter | optional mock/local | `http://127.0.0.1:5173` |
| Automated test | disposable PostgreSQL database | local adapter | provider mocks | test server origin |
| Staging | dedicated staging database | staging SMTP | staging key | staging HTTPS origin |
| Production | dedicated production database | production SMTP | approved key | production HTTPS origin |

Never share production credentials with development or tests.

## Container runtime

The repository provides:

- `Dockerfile.backend`
- `Dockerfile.frontend`
- `nginx.conf`
- `docker-compose.yml`

Docker/Compose must be available on the deployment host.

Required environment variables:

- `POSTGRES_PASSWORD`
- `INSTRUCTOR_API_TOKEN`
- `DATABASE_URL`
- `FRONTEND_ORIGIN`
- `GEMINI_API_KEY`
- `EMAIL_DELIVERY_MODE` (defaults to `smtp` in the production Compose setup)
- SMTP variables when `EMAIL_DELIVERY_MODE=smtp`

Configure `SMTP_EMAIL_HOST`, `SMTP_EMAIL_PORT`, `SMTP_EMAIL_SECURE`,
`SMTP_EMAIL_USER`, `SMTP_EMAIL_PASS`, and `EMAIL_FROM` in the deployment
environment. Production does not permit local email simulation.

The shared instructor bearer token is not a production authentication mechanism.

## HTTPS and proxy boundary

The repository Nginx configuration listens on HTTP only. Terminate TLS at an
approved external load balancer or ingress before production use, and verify
that it forwards the original client address and HTTPS scheme to the app. Do
not expose the HTTP listener directly to the public internet. Configure
certificate issuance/renewal and HSTS at the TLS-terminating edge after the
HTTPS deployment is verified.

## Start

```powershell
$env:POSTGRES_PASSWORD="<strong-random-password>"
$env:INSTRUCTOR_API_TOKEN="<long-random-token>"
$env:FRONTEND_ORIGIN="<staging-or-production-origin>"
docker compose up -d --build
docker compose ps
```

## Migration

Run migrations before starting the backend against a migrated database:

```powershell
$env:DATABASE_URL="<postgresql-url>"
npm run db:migrate
```

## Health verification

- Backend: `GET /api/health`
- Frontend: direct load and one route refresh
- PostgreSQL: `pg_isready`
- Migration history: `schema_migrations`
- Storage: writable media/data volume
- Email: send a test message through the configured adapter

## Monitoring

Minimum alerts:

- API health unavailable for 2 checks.
- PostgreSQL connection failure.
- Worker failure or failed AI job.
- Disk-volume capacity above 80%.
- HTTP 5xx rate above agreed threshold.
- SMTP failure.
- Authentication or cross-tenant denied-request spike.

Application logs must not contain passwords, provider keys, reset tokens,
learner content, or private notification bodies.

## Database and media backups

Back up both PostgreSQL and the configured upload/media directory. Supply the
database URI through `EDTECH_BACKUP_DATABASE_URL` using the deployment secret
manager, and select an approved encrypted-at-rest destination:

```powershell
$env:EDTECH_BACKUP_DATABASE_URL = "<secret PostgreSQL connection URI>"
.\backend\scripts\backup-postgres.ps1 `
  -BackupDirectory "<approved encrypted backup path>" `
  -MediaDirectory "<configured upload directory>" `
  -RetentionDays 30 `
  -EncryptionAtRestConfirmed
```

`-EncryptionAtRestConfirmed` is an operator assertion; the script does not
encrypt or verify the destination. The script creates checksums and applies a
configurable file-retention default, but it does not schedule backups or define
an approved retention policy. Configure scheduling, off-site protection,
monitoring, restore ownership, retention, and RPO/RTO separately. Do not place
unapproved learner data in backups.

Restore only into a newly created, empty, isolated PostgreSQL database and an
empty media directory. The script verifies checksums and refuses non-empty
database/media targets; it does not use destructive `--clean` options.

```powershell
$env:EDTECH_RESTORE_DATABASE_URL = "<isolated disposable PostgreSQL URI>"
.\backend\scripts\restore-postgres.ps1 `
  -DumpFile "<backup dump path>" `
  -MediaArchive "<matching media archive path>" `
  -MediaRestoreDirectory "<empty isolated media path>" `
  -ConfirmTargetIsDisposable
```
