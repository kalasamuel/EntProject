# Phase 16 — Organisation, User, Programme and Cohort Management

## 1. Implementation summary

Phase 16 adds server-backed organisation, membership, programme, cohort,
instructor assignment, and learner enrollment management. It preserves the
existing React layouts and route structure while replacing representative
organisation dashboard and programme views with API-backed data.

## 2. Database changes

Migration `003_management.sql` adds:

- Organisation description, type, contact, location, and status fields.
- Programme objectives, audience, duration, dates, and lifecycle status.
- Active cohort enrollment uniqueness.
- Cohort, programme, organisation, and instructor indexes.

## 3. API additions

- `POST/GET/PATCH /api/v1/organisations`
- `GET /api/v1/organisations/:organisationId/members`
- `PATCH /api/v1/memberships/:membershipId`
- `GET/POST/PATCH /api/v1/programmes`
- `GET/POST/PATCH /api/v1/cohorts`
- `POST /api/v1/cohorts/:cohortId/instructors`
- `POST/DELETE /api/v1/cohorts/:cohortId/enrolments/:learnerId`

Every mutation requires a valid CSRF session and organisation membership.
Organisation administrators are restricted to their organisation.
Platform administrators can manage global organisation records.

## 4. Frontend integration

- Organisation dashboard loads organisation, programme, and cohort totals.
- Programme cards are loaded from the authenticated organisation API.
- Existing programme filters and card layouts remain unchanged.
- Unavailable API data does not replace the layout with fabricated success.

## 5. Verification

| Check | Result |
|---|---|
| Management migration | PASS |
| Organisation/programme/cohort lifecycle test | PASS |
| Instructor assignment | PASS |
| Learner enrollment | PASS |
| Backend suite | PASS: 26/26 |
| PostgreSQL suite | PASS: 3/3 |
| React unit tests | PASS: 9/9 |
| React production build | PASS |
| npm audit | PASS: 0 vulnerabilities |

## 6. Security

- Organisation IDs supplied by the client are compared with session memberships.
- Cross-organisation programme/cohort operations are denied.
- Active learner enrollment is unique by cohort.
- Membership changes and organisation/programme/cohort mutations are auditable.
- Member and cohort operations require organisation administrator roles.

## 7. Files changed

Created:

- `backend/migrations/003_management.sql`
- `backend/test/management.test.js`
- `docs/PHASE-16-MANAGEMENT-REPORT.md`

Updated:

- `backend/src/app.js`
- `react-app/src/pages/OrganisationPages.jsx`
- `docs/PROJECT-PROGRESS.md`
- `docs/MIGRATION-CHANGELOG.md`
- `docs/KNOWN-ISSUES.md`

STOP. Phase 16 is complete and awaiting explicit approval.
