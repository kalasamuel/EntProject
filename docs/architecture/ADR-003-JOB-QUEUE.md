# ADR-003: Durable Job Queue

## Status

Accepted for Phase 13 planning.

## Context

The prototype maintains jobs in SQLite and requeues interrupted processing.
That model can lose isolation and cannot scale across workers reliably.
AI processing is long-running and must survive restarts, retries, and stage
failures.

## Decision

Use PostgreSQL-backed `processing_jobs` and `processing_job_events` as the
durable source of truth for long-running AI jobs. Workers claim jobs with
`FOR UPDATE SKIP LOCKED` or an equivalent guarded lease.

Add a Redis/BullMQ or managed queue adapter only if throughput or operational
requirements exceed the PostgreSQL queue. The domain model and provider worker
interface remain queue-implementation-independent.

## Alternatives

1. Continue in-memory queue with SQLite: restart recovery exists in prototype
   but does not scale safely.
2. Redis/BullMQ immediately: proven throughput but adds a second state store
   and operational dependency.
3. Azure Service Bus: managed reliability and scaling, but provider SDK and
   infrastructure dependency should follow observed throughput.

## Consequences

- Every job stores stage, progress, lease, retry count, provider attempt, and
  result reference.
- Worker callbacks update jobs only inside transactions or guarded transitions.
- Restart recovery is deterministic.
- If Redis or a broker is introduced later, PostgreSQL remains the audit/system
  state source unless a migration explicitly changes that rule.
