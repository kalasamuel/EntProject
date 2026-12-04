# Phase 38 Verification: Notifications, Email and Invitations

## Delivered

- Added a shared notification service that persists in-app/email records and
  delivery state, respects channel and event preferences, and deduplicates
  repeated events per recipient and channel.
- Connected notifications to organisation invitations and acceptance,
  enrolments, class/cohort course assignments, assessment and practical
  feedback, certificate issuance, content-review requests and decisions, and
  failed AI lesson processing.
- Added email verification and password recovery links and React confirmation
  screens. Password-reset responses remain indistinguishable for known and
  unknown accounts, including when email delivery fails.
- Restricted local email simulation to non-production environments and removed
  recipient, subject, body, and token data from its logs. Production defaults
  to SMTP; the Compose deployment forwards SMTP configuration.
- Connected the notification bell to persisted records and read-state updates.
- SMS remains deferred as required.

## Verification

| Check | Result |
|---|---|
| Focused backend auth/email/notification/invitation/config tests | 12 passed, 8 skipped |
| Backend class/certificate/review/job-queue tests | 5 passed, 4 skipped |
| React tests (`npx vitest run --maxWorkers=1`) | 7 files and 27 tests passed |
| React production build | Passed; existing bundle-size warning remains |
| JavaScript syntax checks and `git diff --check` | Passed |

PostgreSQL variants were skipped because `TEST_DATABASE_URL` is unset. The full
backend suite reported 59 passing, 4 failing, and 41 skipped tests. Failures
were in the analytics completion-rate assertion, content lesson workflow,
programme-course assignment, and cohort-enrolment workflows. The analytics,
content, and cohort failures were already recorded as baseline failures; the
programme-course test also fails outside the changed Phase 38 routes.
`docker compose config --quiet` could not run because Docker is not installed
in this environment. SMTP delivery was not exercised against an external
provider.

## Gate

Phase 38 implementation and available verification are complete. No Phase 39
work has started; awaiting explicit user approval to proceed.
