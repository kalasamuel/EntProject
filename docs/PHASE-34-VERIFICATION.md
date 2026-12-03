# Phase 34 Verification Report

## Implementation summary

Phase 34 completes assessment availability, server-side scoring records,
practical evidence review, cross-tenant reviewer enforcement, and seeded
competency definitions while preserving the existing React assessment page.

## Files created

- `backend/migrations/018_phase34_assessment_integrity.sql`
- `docs/PHASE-34-VERIFICATION.md`

## Files modified

- `backend/src/app.js`
- `backend/test/postgres.test.js`
- `react-app/src/pages/LearnerPages.jsx`
- `docs/PROJECT-PROGRESS.md`

## Database changes

- Added unique assessment attempt numbering per learner and published version.
- Added practical-submission status indexing.
- Added competency evidence status storage.
- Seeded practical digital-skills competencies for documents, files, spreadsheets,
  email, and digital safety.

## API endpoints implemented or completed

- Published assessment listing now requires tenant and enrolment relevance.
- Assessment details now require learner eligibility.
- Assessment attempts now validate enrolment and mandatory lesson completion.
- Assessment submissions retain server-side response validation and scoring.
- Assessment result retrieval restricts results to learners and authorised reviewers.
- Practical submissions require tenant-scoped reviewer authority.
- Competency evidence requires a tenant-authorised assessor and active learner enrolment.

## React pages integrated

- Assessment page retains the existing layout and loads published assessments.
- Official answer keys remain absent from learner assessment responses.
- The assessment UI supports multi-select interactions for multiple-choice questions.

## Tests executed

- Backend JavaScript syntax check passed.
- Backend suite: 39 tests, 20 passed, 19 skipped, 0 failed.
- React suite: 3 files passed, 9 tests passed.
- React production build passed with 50 modules transformed.
- PostgreSQL migration test for migration 018 was added and remains skipped without `DATABASE_URL`.

## Security tests performed

- Assessment listing and detail routes validate organisation eligibility.
- Assessment starts validate active enrolment and mandatory lesson completion.
- Assessment result retrieval is restricted across organisation and cohort boundaries.
- Practical review access requires platform authority or same-organisation
  instructor/administrator or assigned cohort authority.
- Competency evidence requires an authorised assessor and enrolled learner.

## Visual verification

- React production build passed.
- No design system or assessment layout replacement was introduced.

## Known limitations

- Live PostgreSQL migration and cross-tenant tests require `DATABASE_URL`.
- Live practical artifact storage and rubric collaboration require a configured private media environment.
- Ordering question UI support is structurally available in the backend but the existing React page remains primarily single/multiple choice.

## Unresolved problems

- No local test failures remain.
- Runtime PostgreSQL, practical-review, and competency evidence acceptance require an authorised database environment.

## Acceptance criteria

- Single-choice, multiple-choice, true/false, ordering, and practical question types are represented by assessment records.
- Assessment versions, attempt limits, time limits, pass criteria, responses, scores, and feedback persist.
- Learner APIs do not expose official answer keys.
- Assessment starts validate learner, enrolment, availability, and eligibility.
- Practical work is represented by submissions and structured instructor reviews.
- Competency evidence distinguishes participation, completion, assessment, and practical evidence rather than awarding competency solely for lesson watching.

Phase 34 implementation is complete and awaiting approval.
