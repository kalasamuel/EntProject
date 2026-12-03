# Performance and Reliability Targets

These are initial pilot targets, not claims of production scale:

| Operation | Pilot target |
|---|---|
| API health | Response within 1 second |
| Catalogue/dashboard | Initial response within 3 seconds |
| Organisation report | Initial response within 5 seconds |
| File upload validation | Immediate validation; provider processing asynchronous |
| Video streaming | HTTP 206 range requests and seek without full-file retry |
| Database migration | Explicit success and migration-history verification |
| Synchronisation batch | 100 queued client changes processed within 30 seconds |
| AI job status | Durable stage/progress updates |

## Required load test before institutional pilot

Use synthetic accounts and synthetic teaching media:

- 20 concurrent learner requests;
- 5 concurrent video uploads;
- 3 concurrent AI jobs;
- organisation report with 500 synthetic learner records;
- 100 offline synchronisation changes;
- database backup and restore drill.

No claim of multi-thousand-user capacity is made until measured.
