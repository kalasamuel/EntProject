# ADR-002: PostgreSQL Database

## Status

Accepted for Phase 13 planning.

## Context

SQLite is embedded and sufficient for one-process prototype jobs, but it does
not provide the organization, concurrency, migration, pooling, backup,
replication, or row security capabilities required by the LMS.

## Decision

Use PostgreSQL as the system of record. Define migrations independently from
application startup, keep SQLite compatibility only during the migration and
baseline freeze, and migrate data through a one-time/import or controlled
export-import process.

Use UUID identifiers, FK constraints, indexes, check constraints, transaction
boundaries, and append-only audit records. Tenant predicates are explicit in
repository queries first. RLS is deferred until connection/session pooling
identity is fully defined and tested.

## Alternatives

1. Keep SQLite: low cost but unsafe for multi-process and institutional scale.
2. Managed MySQL: viable, but PostgreSQL better matches expected JSON,
   constraints, RLS, and query/report requirements.
3. DynamoDB/document database: poor fit for course, cohort, enrollment,
   assessment, and report relationships.

## Consequences

- Phase 14 requires schema migrations, transaction integration, and data
  migration tests.
- The current SQLite lesson prototype must be converted and not renamed.
- Repository interfaces must isolate PostgreSQL-specific SQL.
- Backups, restore drills, migrations, and connection limits become operational
  requirements.
