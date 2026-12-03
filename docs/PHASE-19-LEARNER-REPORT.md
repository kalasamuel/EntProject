# Phase 19 — Learner Enrollment and Course Delivery

## 1. Implementation summary

Phase 19 connects learner enrollment, My Learning, the learner dashboard,
lesson delivery, lesson progress, and learner profile preferences to
PostgreSQL-backed APIs.

## 2. Database changes

Migration `006_learner_delivery.sql` adds course completion rules, enrollment
dates/completion, lesson and course completion timestamps, exercise
completion, learner activity timestamps, profile learning preferences, and
progress indexes.

## 3. Learner APIs

- `GET /api/v1/learner/enrolments/me`
- `GET /api/v1/learner/dashboard`
- `PUT /api/v1/learner/progress/lessons/:lessonId`
- Authenticated learner profile read/update through `/api/v1/users/me`
- Session-authorized published lesson detail, video, and subtitles

## 4. Delivery and access

Published lessons are returned only to authenticated sessions. Organisation
owned courses require an active enrollment. Video streaming supports HTTP
range requests for browser seeking and rejects unpublished media.

## 5. Frontend integration

- Learner dashboard loads actual course, lesson, activity, and certificate
  counts.
- My Learning loads active course enrollment records.
- Published lesson player loads server lesson data and persists 100%
  completion/exercise completion.
- Profile loads and saves name, interface language, and learning preferences.

## 6. Verification

| Check | Result |
|---|---|
| Migration 006 applied | PASS |
| Learner progress and dashboard test | PASS |
| Profile preference persistence | PASS |
| Published lesson access | PASS |
| Backend suite | PASS: 27/27 |
| React unit tests | PASS: 9/9 |
| React production build | PASS |

STOP. Phase 19 is complete and awaiting explicit approval.
