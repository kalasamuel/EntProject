# E2E-01 Database and Business Rules Audit

## Scope and outcome

This report covers E2E-01 only. E2E-02 has not been started.

The PostgreSQL schema, API business rules, published-lesson retrieval, and
isolated migration/test paths were inspected and exercised. Before the
repository advanced to current HEAD `9fb6af6`, the complete backend suite
passed with PostgreSQL enabled (139 tests, 0 failures, 0 skips). After that
merge, the E2E-01-focused checks were rerun on `9fb6af6` (30 tests, 0 failures,
0 skips). No E2E-02 feature suite was run or audited. No production data was
used or migrated, so this audit does not certify historical-data preservation
on a populated deployment database.

## Business rules and enforcement

| Rule | Database enforcement | API/service enforcement | Verification |
|---|---|---|---|
| An organisation owns its programmes; users access it through memberships. | Foreign keys and unique `(organisation_id, user_id)` membership. | Management routes require an active session and the matching organisation role. | PostgreSQL foreign-key and cross-tenant tests; institutional workflow. |
| A cohort belongs to a programme and organisation. | Cohort has separate foreign keys to both rows. The database does not assert that the programme and cohort have the same `organisation_id`. | Cohort creation looks up the programme using both its ID and organisation ID. | Organisation/programme/cohort management tests. |
| Programme courses must be available to the organisation. | Junction-table foreign keys, primary key, and unique position. | Assignment accepts platform courses, organisation-owned courses, or courses with an active licence; replacement is transactional. | Programme and cohort course-management tests. |
| Cohort courses must first be assigned to that cohort's programme. | `cohort_courses` has foreign keys and unique positions, but no database constraint tying the course to the cohort's programme. | The assignment route checks `programme_courses` inside a transaction. | Institutional workflow and cohort course-management tests. |
| Cohort instructors and learners must be active members with the corresponding role in the same organisation. | Foreign keys protect the referenced user, organisation, and cohort. | Instructor and enrolment routes check active organisation membership and role. | PostgreSQL institutional workflow and management tests. |
| Active enrolments are unique within their course, cohort, or programme scope. | Partial unique indexes cover active course, cohort, and programme enrolments. | The API creates/removes enrolments and records corresponding learning events. | PostgreSQL enrolment and institutional workflow tests. |
| A lesson's authoritative course is the course of its module. | The PostgreSQL trigger derives `lessons.course_id` from the module and rejects new writes without a valid module; foreign keys protect the referenced course/module. | `createLesson` verifies that the module exists and rejects a conflicting requested course. | PostgreSQL lesson integrity tests and lesson-store checks. |
| Learners receive only the published lesson version. | Published-version uniqueness, pointer validation, and immutability triggers protect version integrity. | `getPublishedLesson` follows `published_lesson_version_id`; drafts do not replace the live version until publication. | Published-lesson workflow tests on SQLite and PostgreSQL. |
| Competency assessment records evidence and a verified current level. | `learner_competencies` has learner/competency foreign keys and one row per learner/competency. | The evidence route checks assessor authority, organisation enrolment, and level range, then upserts the current evidence fields. | Competency evidence and institutional workflow tests. |

### Enforcement boundary

Several cross-row tenant and programme rules are currently enforced in API
transactions, not by composite database constraints. Direct SQL writes that
bypass those APIs could create a cohort whose organisation differs from its
programme, or a cohort course that is not in the programme. This is recorded
as a follow-up because adding constraints safely requires checking and
reconciling any existing rows first.

`learner_competencies` is a current-state record, not an append-only evidence
ledger. A new assessment for the same learner/competency overwrites the
previous `evidence_json`, type, reference, status, and verification timestamp.
`learning_events` records achievement status/level but does not preserve the
full prior evidence payload. If E2E-01 requires immutable evidence history,
the current model does not satisfy that requirement.

## Migration and data-preservation review

- The migration runner applies filename-ordered migrations individually in
  transactions, records SHA-256 checksums, rejects changed applied migrations,
  and rolls back a failed migration. PostgreSQL/SQLite migration coverage and
  schema parity are exercised by the backend tests.
- Migration `012_phase28_postgres_integrity.sql` derives a lesson's course from
  its module, or retains an existing course ID only when it is a valid UUID.
  It then replaces the former text `course_id` column. A legacy lesson without
  a resolvable module and with a non-UUID course ID can therefore lose that
  course reference. The trigger constrains later writes but does not repair
  historical orphan rows.
- The same migration removes extra `generation_versions` rows for a job,
  retaining the most recently created row to establish one version per job.
  This is a deliberate deduplication but discards the other rows.
- The SQLite quiz-language migration copies all legacy quiz-attempt columns
  into the constrained replacement table before dropping the legacy table.
  Migration execution is transactional; however, no populated legacy
  production database was available for an end-to-end migration rehearsal.

Before applying these data-shaping migrations to a populated deployment,
back up the database and run a preflight that identifies lessons without a
valid module/course mapping and jobs with multiple generation versions.
Resolve and record the disposition of those rows before applying the
migration. Do not treat a fresh-schema migration test as evidence that
historical records were preserved.

## Verification evidence

| Check | Result |
|---|---|
| Pre-merge backend suite with `TEST_DATABASE_URL` set to the local `edtech_test` database | Passed: 139/139, 0 skipped |
| E2E-01-focused database, migration-parity, lesson-publishing, and institutional-workflow checks on `9fb6af6` | Passed: 30/30, 0 skipped |
| PostgreSQL migration, foreign-key, rollback, lesson integrity, and institutional workflow checks | Passed within the suite using disposable per-test schemas |
| SQLite/PostgreSQL schema parity and migration-file coverage | Passed within the suite |
| Published lesson retrieval and draft/publish lifecycle | Passed on both backends |
| Populated production/legacy database migration rehearsal | Not run |
| Full standalone runtime plan | Earlier 7/7 run passed before `TEST_DATABASE_URL` was configured; PostgreSQL cases were skipped. A rerun was blocked during setup because `npm ci` could not unlink the Vite native binding while a Vite process was active. |

The PostgreSQL test helper creates a random schema for each test and drops it
at cleanup. The three migration assertions that previously queried the
unconfigured public schema now use that same isolated helper and are enabled
by `TEST_DATABASE_URL`; this avoids depending on a pre-migrated default
database.

## E2E-01 disposition

The automated database/API checks pass, and the business rules are documented.
E2E-01 remains **partially verified** until a populated-database migration
preflight/rehearsal is completed and the expected evidence-history policy is
confirmed. No E2E-02 work has begun.
