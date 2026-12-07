# Known Issues

## Open

| ID | Severity | Status | Description | Disposition |
|---|---|---|---|---|
| KI-12-01 | Medium | Open | Playwright API-backed routes return proxy 502 responses if the backend is not running on `127.0.0.1:3001`. | Start backend before browser suite; document as reproducibility requirement. |
| KI-12-02 | High | Open | Authentication is prototype bearer-token access, not institutional identity, RBAC, sessions, or multi-tenancy. | Implement in Phase 15. |
| KI-12-03 | High | Open | SQLite remains the runtime prototype; PostgreSQL is not yet production-ready. | Implement in Phase 14. |
| KI-12-04 | Medium | Open | Real Gemini/Google and Faster-Whisper processing have not been exercised with confidential-free public media in ordinary automated verification. | Provider mocks are authoritative for unit tests; perform controlled authorized AI workflow validation before claiming external integration. |
| KI-12-05 | Low | Open | Local demo authentication and exports do not represent server-backed institutional workflows. | Replace during later LMS phases. |
| KI-13-01 | Medium | Open | PostgreSQL Row-Level Security remains deferred until connection pooling and tenant context behavior are implemented and tested. | Implement explicit repository tenant predicates in Phase 14; re-evaluate RLS in a later security phase. |
| KI-14-01 | Medium | Open | The prototype SQLite server remains selectable when `DATABASE_URL` is absent; PostgreSQL is enabled only by environment configuration. | Configure PostgreSQL in deployment and remove SQLite fallback after Phase 14 cutover. |
| KI-14-02 | Medium | Open | Existing object media remains referenced by its original local path until Azure Blob migration is implemented. | Preserve media IDs and migrate assets in a later media-storage phase. |
| KI-16-01 | Medium | Open | Some organisation detail, learner, certificate, report, and settings screens still retain prototype/demo presentation controls while their core management APIs are now available. | Complete remaining server-backed UI wiring in later LMS phases. |
| KI-17-01 | Medium | Open | Lesson editor save creates a deterministic Digital Foundations hierarchy for the current prototype page rather than selecting an existing course/module. | Add explicit course/module selectors in a later content-navigation phase. |
| KI-18-01 | Medium | Open | The in-process worker queue is not yet a separately deployed durable broker; PostgreSQL records persist stage and retry state but queue delivery is managed by the application process. | Introduce Redis/BullMQ or Azure Service Bus as operational throughput requires. |
| KI-19-01 | Medium | Open | The learner dashboard does not yet calculate prerequisite/assessment-based course completion from configurable course rules. | Implement configurable progression in Phase 20/assessment workflow. |
| KI-39-01 | High | Open | Backup encryption, scheduling, approved retention, and RPO/RTO are not enforced or established by the backup scripts; an operator confirmation is not proof of encryption. | Select and verify encrypted backup storage and approve scheduling, retention, ownership, and recovery objectives before production data is backed up. |
| KI-39-02 | High | Open | The repository Nginx configuration serves HTTP only; no HTTPS termination or HSTS is configured here. | Terminate TLS at an approved edge before production use; verify secure cookies, certificate renewal, and forwarded-proxy settings. |
| KI-39-03 | High | Open | Controller/processor responsibilities, lawful basis, guardian/school authorization, retention/deletion, rights handling, incident response, and provider transfer locations remain unapproved. | Obtain qualified Ugandan legal/data-protection and institutional safeguarding approval before processing real learner or child data. |
| KI-39-04 | Medium | Open | PostgreSQL cases are skipped when `TEST_DATABASE_URL` is unset; local E2E-01 verification passed with isolated schemas, but CI is not confirmed to provide the required database. | Configure a disposable PostgreSQL test database in CI and keep running the complete backend PostgreSQL suite. |
| KI-40-02 | High | Open | Production SMTP, approved TLS/certificate operation, and privacy/safeguarding authorization require real operator/provider verification. | Supply approved SMTP and TLS configuration, verify delivery and certificate renewal, and complete documented institutional/legal approvals before production. |
| KI-40-03 | High | Open | Azure Blob Storage has not been validated against a live Azure account; managed identity, private-container access, legacy import, playback/SAS, deletion, and recovery remain unverified in deployment. | Complete and record a controlled staging validation against the approved Azure account before production use. |
| KI-E2E01-01 | Medium | Open | Migration 012 can null an unmatched legacy lesson course ID and removes duplicate generation versions; populated historical data has not been rehearsed. | Back up and preflight lesson/module/course mappings and generation-version duplicates, document row dispositions, then rehearse migrations on a production-like copy. |
| KI-E2E01-02 | Medium | Open | Cohort/programme organisation equality and cohort-course membership are API-enforced but not fully constrained for direct database writes. | Validate existing rows and consider composite foreign keys or equivalent database constraints in a separately reviewed migration. |
| KI-E2E01-03 | Medium | Open | Competency evidence is upserted into one current-state row per learner/competency; previous evidence payloads are not retained as an append-only history. | Confirm the required evidence-retention policy; if historical evidence is required, design and migrate an append-only evidence model without discarding existing records. |

## Resolved

| ID | Severity | Description | Resolution |
|---|---|---|---|
| KI-15-01 | Medium | Email verification confirmation endpoints and complete invitation acceptance flows lacked an end-to-end UI workflow. | Completed in Phase 38. |
| KI-15-02 | Medium | Local email delivery could log reset tokens and was not blocked in production. | Phase 38 blocks local delivery in production and redacts message bodies from local logs. |
| KI-40-01 | Critical | ADR-004 Azure Blob Storage, private/signed access, tenant-scoped object lifecycle, and existing-media migration were not implemented. | Phase 40 implemented the private Azure provider, tenant-scoped keys, authorized streaming/SAS access, idempotent legacy-media migration, and protected attachment deletion. Live Azure validation remains open under KI-40-03. |
