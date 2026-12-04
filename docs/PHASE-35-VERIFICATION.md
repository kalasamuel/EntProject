# Phase 35 Verification Report

## Implementation summary

Phase 35 strengthens persistent learning activity, reconciles learner and
institutional progress metrics, expands instructor analytics, and authorizes
CSV/PDF learner-report exports.

## Files created

- `backend/migrations/019_phase35_analytics_integrity.sql`
- `docs/PHASE-35-VERIFICATION.md`

## Files modified

- `backend/src/app.js`
- `backend/test/postgres.test.js`
- `react-app/src/pages/OrganisationPages.jsx`
- `react-app/src/pages/InstructorPages.jsx`
- `docs/PROJECT-PROGRESS.md`

## Database changes

- Added analytics metric snapshot storage with numerator and denominator fields.
- Added organisation/type/time learning-event index support.
- Reused existing deduplicated learning-event records for idempotent activity processing.

## API endpoints implemented or completed

- Learner analytics now include outstanding published lessons.
- Instructor cohort analytics include incomplete learners and pending practical submissions.
- Organisation analytics include programmes, competency acquisition, and course-performance rows.
- CSV learner reports remain organisation-authorized.
- Added `GET /api/v1/reports/organisation/:organisationId/learners.pdf`.

## React pages integrated

- Instructor class cards display incomplete-learner and practical-review counts.
- Organisation report page exposes CSV and PDF export controls.
- Existing report cards remain connected to organisation analytics data.

## Tests executed

- Backend JavaScript syntax check passed.
- Backend suite: 40 tests, 20 passed, 20 skipped, 0 failed.
- React suite: 3 files passed, 9 tests passed.
- React production build passed with 50 modules transformed.
- PostgreSQL migration test for migration 019 was added and remains skipped without `DATABASE_URL`.

## Security tests performed

- Organisation analytics require organisation or authorised instructor access.
- Organisation CSV and PDF exports require organisation administrator access.
- Learning events use unique dedupe keys for idempotent processing.
- Practical and competency activity records remain learner and organisation scoped.

## Metric definitions

- Active learner: distinct learner with an active enrolment in the organisation.
- Course completion: distinct active enrolled learners with completed course progress divided by distinct active enrolled learners for that course.
- Organisation completion rate: completed active-enrolled learners divided by eligible active-enrolled learners.
- Assessment pass rate: average of assessment attempts, with passed attempts at 100 and failed attempts at 0.
- Competency learners: distinct active-enrolled learners with at least one competency record.

## Visual verification

- React production build passed.
- Existing dashboard, instructor, and organisation layouts remain unchanged.

## Known limitations

- Live PostgreSQL runtime and metric reconciliation require `DATABASE_URL`.
- Location comparisons require authoritative location values that are not yet present in every learner record.
- PDF export is a server-generated minimal PDF document without advanced styling or charts.

## Unresolved problems

- No local test failures remain.
- Runtime cross-institution metric reconciliation requires PostgreSQL data.

## Acceptance criteria

- Activity types use existing learning-event records with dedupe protection.
- Learner progress exposes courses, lesson completion, outstanding lessons, assessments, competencies, and status.
- Instructor analytics expose assigned cohorts, progress, incomplete activity, assessment performance, practical queues, and support indicators.
- Organisation analytics expose learner totals, active learners, programmes, cohorts, completion rates, assessment results, competencies, and course performance.
- CSV and PDF exports are organisation-authorized and filtered to organisation records.

Phase 35 implementation is complete and awaiting approval.
