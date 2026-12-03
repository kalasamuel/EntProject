# Phase 17 — Course, Module, Lesson and Content Management

## 1. Implementation summary

Phase 17 adds the server-backed educational content-management core. Courses,
modules, lessons, lesson versions, bilingual translations, course ownership,
course licenses, reorder fields, and change reasons are stored in PostgreSQL.

## 2. Database changes

Migration `004_content_management.sql` adds course metadata, module
learning objectives/status, lesson objective/order/status fields,
course licensing, lesson change reasons, and content indexes.

## 3. API additions

- `GET/POST/PATCH /api/v1/courses`
- `GET /api/v1/courses/manage`
- `POST /api/v1/courses/:courseId/modules`
- `PATCH /api/v1/modules/:moduleId`
- `POST /api/v1/modules/:moduleId/lessons`
- `PATCH /api/v1/lessons/:lessonId`
- `POST /api/v1/lessons/:lessonId/translations`

## 4. Versioning and bilingual content

Course updates create a new course version. Lesson content updates create a
new lesson version and optional immutable change reason. English and Luganda
translations remain associated with the lesson version. Historical published
versions are preserved.

## 5. Ownership

Platform-owned courses are editable only by platform administrators.
Organisation-owned courses are editable by organisation administrators.
Organisations access platform courses through publication and explicit
course-license records.

## 6. Frontend integration

- Content library loads courses from PostgreSQL.
- Lesson editor saves English content and Luganda draft through the API.
- Module and lesson status, position, and hierarchy are sent to PostgreSQL.

## 7. Verification

| Check | Result |
|---|---|
| Migration 004 | PASS |
| Course/module/lesson/version test | PASS |
| English and Luganda translation | PASS |
| Change reason audit | PASS |
| Backend suite | PASS: 27/27 |
| PostgreSQL suite | PASS: 3/3 |
| React unit tests | PASS: 9/9 |
| React production build | PASS |
| npm audit | PASS: 0 vulnerabilities |

STOP. Phase 17 is complete and awaiting explicit approval.
