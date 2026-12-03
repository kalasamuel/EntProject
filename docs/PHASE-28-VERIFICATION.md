# Phase 28 Verification Report

## Implementation summary

Phase 28 adds PostgreSQL relationship, version, processing-job, generation, media,
and migration integrity controls. PostgreSQL lesson retrieval now distinguishes
draft processing records from explicitly published lesson versions.

## Files created

- `backend/migrations/012_phase28_postgres_integrity.sql`
- `docs/PHASE-28-VERIFICATION.md`

## Files modified

- `backend/src/postgres-database.js`
- `backend/src/app.js`
- `backend/src/database.js`
- `backend/test/postgres.test.js`
- `docs/PROJECT-PROGRESS.md`

## Database changes

- Converts lesson `course_id` relationship to PostgreSQL `uuid` and adds a course foreign key.
- Adds lesson module/course consistency enforcement.
- Creates the unique published-version, generation-ID, and generation-version constraints.
- Protects published lesson-version content and editorial status from mutation.
- Validates published lesson pointers.
- Adds processing-job, lesson-media, and job-status indexes.
- Adds source-media and lesson-version links to processing jobs.
- Normalizes duplicate existing published and generation records before adding uniqueness.

## API endpoints affected

- `POST /api/instructor/lessons`
- `GET /api/instructor/lessons/:id`
- `PATCH /api/instructor/lessons/:id`
- `GET /api/learner/lessons/:id`
- `GET /api/learner/lessons/:id/video`
- `GET /api/learner/lessons/:id/subtitles/:language.vtt`

## React pages integrated

- No React UI changes were required.

## Tests executed

- Backend JavaScript syntax checks: passed.
- Backend test suite: 33 tests, 20 passed, 13 skipped, 0 failed.
- Added PostgreSQL constraint verification test; skipped because `DATABASE_URL` was not available.

## Security tests performed

- Existing published-lesson exposure test passed.
- Existing instructor upload protection test passed.
- Existing cross-origin and rate-limit tests remained at their pre-existing skip status.

## Visual verification

- Not applicable; no React UI or visual behavior was changed.

## Known limitations

- PostgreSQL runtime migration verification was not executed because no `DATABASE_URL` was configured.
- Local-upload storage is still persisted in PostgreSQL as media identity and metadata, while `original_path` remains a local staging reference. A future private-object-storage implementation must replace or promote that storage reference.

## Unresolved problems

- No unresolved application-test failures remain.
- PostgreSQL migration acceptance requires an authorized PostgreSQL environment for runtime validation.

## Acceptance criteria

- Relationships and version constraints are implemented in migration 012.
- Learner reads use explicitly published lesson versions.
- Processing jobs update the newest specific lesson job rather than all lesson jobs.
- AI completion creates a lesson generation history and links the specific job and version.
- Direct draft updates create new version records rather than overwriting published content.
- Migration records and checksums continue to use the existing migration runner.

Phase 28 implementation is complete and is awaiting explicit approval.
