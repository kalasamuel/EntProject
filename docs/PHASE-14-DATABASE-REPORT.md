# Phase 14 — PostgreSQL Database and Data Migration

## 1. Implementation summary

Phase 14 introduced PostgreSQL 15 support to the Node/Express backend.
It added a versioned migration runner, the full LMS schema, PostgreSQL
pool/repository support, asynchronous database integration, and a transactional
SQLite lesson-import process.

The original SQLite database is never deleted. The import command creates a
timestamped backup before reading lesson rows. The prototype remains available
as a compatibility fallback when `DATABASE_URL` is not configured.

## 2. Database infrastructure

- PostgreSQL 15 local server verified on port 5432.
- Development/test database: `edtech_test`.
- Dedicated role: `edtech_app`.
- Environment variables: `DATABASE_URL`, `DB_POOL_MAX`, `SQLITE_DATABASE`.
- Credentials remain outside source control.

## 3. Migration framework

- Migration directory: `backend/migrations/`.
- Migration history table: `schema_migrations`.
- Sequential filename matching: `NNN_description.sql`.
- SHA-256 checksum mismatch rejection.
- Transactional migration execution with explicit rollback.
- Migration command: `npm run db:migrate`.

Applied migration:

- `001_create_lms_schema.sql`

## 4. Repository and service architecture

Added:

- `backend/src/postgres-database.js`
- `backend/src/migrations.js`
- `backend/src/migrate.js`
- `backend/src/migrate-sqlite.js`
- `backend/test/postgres.test.js`

Express routes and the AI pipeline now await database operations. SQLite
repository calls remain compatible, so the existing unit suite continues to
pass without PostgreSQL.

## 5. Schema

The migration creates identity, organisation, membership, programme, cohort,
course, module, lesson, media, AI job, review, assessment, attempt, progress,
competency, certificate, audit, notification, consent, and offline-sync tables.

Foreign keys, unique constraints, check constraints, UUID primary keys,
indexes, and timestamp fields are included.

## 6. SQLite migration evidence

A representative SQLite database containing:

- One queued lesson.
- One failed lesson.
- One published lesson.

was imported transactionally. Evidence:

- Source rows: 3.
- PostgreSQL lesson rows: 3.
- Media rows: 3.
- Processing-job rows: 3.
- Status counts: queued 1, failed 1, published 1.
- Timestamped SQLite backup created outside the repository.

The import preserves stable prototype lesson IDs and stores original video
paths in `lesson_media.original_path` plus a stable media identity.

## 7. Verification

| Check | Result |
|---|---|
| PostgreSQL server connection | PASS |
| Migration application | PASS |
| Migration history | PASS |
| Full backend suite | PASS: 20 applicable tests |
| PostgreSQL migration test | PASS: 3/3 |
| Foreign-key rejection | PASS |
| Transaction rollback | PASS |
| SQLite lesson import | PASS: 3/3 |
| Media/job import | PASS: 3/3 |
| PostgreSQL health API | PASS |
| PostgreSQL learner API | PASS |
| JavaScript syntax checks | PASS |

## 8. Files changed

Created:

- `backend/migrations/001_create_lms_schema.sql`
- `backend/src/migrations.js`
- `backend/src/migrate.js`
- `backend/src/migrate-sqlite.js`
- `backend/src/postgres-database.js`
- `backend/test/postgres.test.js`
- `docs/PHASE-14-DATABASE-REPORT.md`

Updated:

- `backend/package.json`
- `backend/package-lock.json`
- `backend/.env.example`
- `backend/src/config.js`
- `backend/src/server.js`
- `backend/src/app.js`
- `backend/src/pipeline.js`
- `backend/src/job-queue.js`
- `docs/PROJECT-PROGRESS.md`
- `docs/MIGRATION-CHANGELOG.md`
- `docs/KNOWN-ISSUES.md`

## 9. Database and API changes

- Added PostgreSQL environment configuration.
- Added LMS schema and migration history.
- Added `pg` pooling and repository methods.
- Added migration/import npm commands.
- No public `/api/v1` routes were implemented; those remain Phase 15+ work.

## 10. Acceptance criteria

- PostgreSQL starts and connects: MET
- All migrations work: MET
- Full LMS schema exists: MET
- Existing representative lesson records migrate: MET
- Foreign keys and constraints work: MET
- Integration tests pass: MET
- Transaction rollback verified: MET
- SQLite backup preserved: MET

STOP. Phase 14 is complete and awaiting explicit approval.
