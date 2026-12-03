# Phase 13 — Architecture and API Specification Report

## 1. Implementation summary

Phase 13 defines the production LMS architecture without changing application
runtime code. The result is a modular-monolith design with PostgreSQL as the
system of record, a durable PostgreSQL-backed job source, Azure Blob media
storage, OIDC authentication, and server-enforced organisation tenancy.

The schema design distinguishes courses, programmes, cohorts, and enrolments.
It includes identity, organisation, content, AI generation, review,
assessment, progress, competency, certificate, notification, offline-sync,
and audit domains. API contracts use `/api/v1`, UUID identifiers, UTC
timestamps, cursor pagination, common error shapes, and explicit tenant roles.

## 2. Files created

- `docs/architecture/ARCHITECTURE.md`
- `docs/architecture/ERD.md`
- `docs/architecture/API-SPECIFICATION.md`
- `docs/architecture/openapi.yaml`
- `docs/architecture/ADR-001-BACKEND-STACK.md`
- `docs/architecture/ADR-002-DATABASE.md`
- `docs/architecture/ADR-003-JOB-QUEUE.md`
- `docs/architecture/ADR-004-MEDIA-STORAGE.md`
- `docs/architecture/ADR-005-AUTHENTICATION.md`
- `docs/PHASE-13-ARCHITECTURE-REPORT.md`

## 3. Updated files

- `docs/PROJECT-PROGRESS.md`
- `docs/MIGRATION-CHANGELOG.md`
- `docs/KNOWN-ISSUES.md`

## 4. Database changes

No runtime database or migration changes were made. Phase 13 is a specification
phase; Phase 14 owns PostgreSQL implementation and SQLite migration.

## 5. API and frontend integration

No API or frontend code was changed. Existing prototype endpoints remain outside
the versioned `/api/v1` target and are compatibility paths until migration.

## 6. Architecture decisions

- Backend: Node.js/Express modular monolith.
- Database: PostgreSQL system of record.
- Queue: PostgreSQL-backed durable jobs initially.
- Media: Azure Blob Storage with signed or proxied access.
- Authentication: OIDC with short-lived bearer tokens and server-side sessions.
- Tenancy: explicit organisation membership and resource predicates.

## 7. Verification

- ERD paths and the Mermaid diagram cover the requested domain entities.
- API catalog covers authentication, organisations, memberships, programmes,
  cohorts, courses, modules, lessons, AI jobs, reviews, enrolments,
  assessments, attempts, progress, competencies, certificates, reports,
  notifications, and offline sync.
- OpenAPI YAML syntax validation completed.
- Markdown whitespace and diff validation completed.
- No implementation code was run or changed because this is a specification
  phase.

## 8. Acceptance criteria

- Complete proposed ERD: MET
- Clear multi-tenant design: MET
- Documented API contracts: MET
- Documented roles and permissions: MET
- Backend framework decision justified: MET
- PostgreSQL migration approach defined: MET
- Queue and storage strategy selected: MET
- Contradictory architectural decisions: NONE FOUND

STOP. Phase 13 is complete and awaiting explicit approval.
