# Phase 21 — Learning Progress, Competencies and Analytics

## 1. Implementation summary

Phase 21 adds event-based learner history, role-scoped analytics, competency
evidence, metric definitions, and organisation learner CSV export.

## 2. Database changes

Migration `008_progress_analytics.sql` adds learning events with unique
dedupe keys, learner/course/lesson applicable version fields, first-access
and demonstrated competency fields, and analytics indexes.

## 3. Metric definitions

- Active learner: distinct learner with at least one enrolment whose status is
  `active`.
- Course completion: learner/course progress status equals `completed`.
- Completion rate: completed eligible learners divided by active eligible
  enrolments, expressed as a percentage.
- Assessment pass rate: 100 for each passed recorded result and 0 for each
  failed recorded result, averaged across recorded results.
- Learners requiring support: not currently inferred from engagement alone;
  the UI and API must use explicit progress/assessment evidence.

## 4. API additions

- `POST /api/v1/learning-events`
- `GET /api/v1/analytics/learner/me`
- `GET /api/v1/analytics/instructor/cohorts`
- `GET /api/v1/analytics/organisation/:organisationId`
- `POST /api/v1/competencies/:competencyId/learner/:learnerId/evidence`
- `GET /api/v1/reports/organisation/:organisationId/learners.csv`

## 5. Access controls

Learner analytics use the authenticated learner identity. Instructor cohort
analytics require cohort assignment. Organisation analytics and CSV exports
require organisation administrator or authorised organisation membership.
Exports include only learner name, email, enrolment status, course, and
progress fields needed for the report.

## 6. Frontend integration

- Instructor Classes loads assigned-cohort totals and average progress.
- Organisation Reports loads server metrics and exports a filtered learner CSV.
- Learner dashboard continues to consume server-derived activity and counts.

## 7. Verification

| Check | Result |
|---|---|
| Migration 008 applied | PASS |
| Learning-event dedupe | PASS |
| Learner analytics | PASS |
| Organisation analytics | PASS |
| CSV export | PASS |
| Backend suite | PASS: 28/28 |
| PostgreSQL suite | PASS: 3/3 |
| React suite | PASS: 9/9 |
| React build | PASS |

STOP. Phase 21 is complete and awaiting explicit approval.
