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
| KI-15-01 | Medium | Open | Email verification confirmation endpoints and complete invitation acceptance flows are implemented at schema level but require a later end-to-end UI workflow. | Complete in the organisation/user management phase. |
| KI-15-02 | Medium | Open | Local email delivery logs reset tokens for development; this mode must never be enabled in production. | Production requires `EMAIL_DELIVERY_MODE=smtp` and SMTP credentials. |
| KI-16-01 | Medium | Open | Some organisation detail, learner, certificate, report, and settings screens still retain prototype/demo presentation controls while their core management APIs are now available. | Complete remaining server-backed UI wiring in later LMS phases. |
| KI-17-01 | Medium | Open | Lesson editor save creates a deterministic Digital Foundations hierarchy for the current prototype page rather than selecting an existing course/module. | Add explicit course/module selectors in a later content-navigation phase. |
| KI-18-01 | Medium | Open | The in-process worker queue is not yet a separately deployed durable broker; PostgreSQL records persist stage and retry state but queue delivery is managed by the application process. | Introduce Redis/BullMQ or Azure Service Bus as operational throughput requires. |
| KI-19-01 | Medium | Open | The learner dashboard does not yet calculate prerequisite/assessment-based course completion from configurable course rules. | Implement configurable progression in Phase 20/assessment workflow. |
