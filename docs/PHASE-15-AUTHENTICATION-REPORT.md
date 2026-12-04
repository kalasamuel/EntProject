# Phase 15 — Authentication, RBAC and Multi-Tenancy

## 1. Implementation summary

Phase 15 replaced the shared instructor token as the normal production
authentication mechanism. PostgreSQL now stores user credentials, sessions,
reset tokens, roles, permissions, organisation memberships, and consent.

Browser authentication uses an HTTP-only, SameSite=Lax session cookie and a
separate non-HTTP-only CSRF cookie/header. Passwords use bcrypt with 12 rounds.
Sessions expire after eight hours and are revoked on logout or password reset.

The existing shared instructor bearer token remains only as a development
compatibility fallback when `NODE_ENV` is not `production`.

## 2. Authentication behavior

- Learner registration validates name, email, 12–128 character password,
  duplicate email, terms, and privacy acceptance.
- Login verifies bcrypt credentials and locks an account for 15 minutes after
  five failed attempts.
- Logout revokes the current database session.
- Password reset queues a 30-minute one-time token and revokes all sessions
  after confirmation.
- Password recovery delivery supports local development or SMTP.
- Profiles use the authenticated session and no caller-supplied identity.

## 3. Roles and permissions

Seeded roles:

- `learner`
- `instructor`
- `organisation_admin`
- `platform_admin`

Atomic permission rows and role mappings are created in migration
`002_add_authentication.sql`. Organisation membership is role-scoped to one
organisation. The API derives organisation access from authenticated
memberships instead of trusting frontend organisation IDs.

## 4. Tenant enforcement

Organisation invitation creation requires an authenticated
`organisation_admin` or `platform_admin` membership in the requested
organisation. Cross-tenant requests are denied and privileged denials are
written to `audit_logs`.

Protected organisation and lesson operations require session membership.
The frontend does not determine authorization; it only routes based on returned
roles after server authentication.

## 5. Frontend integration

- Login calls `/api/v1/auth/sessions` and routes by authenticated role.
- Registration calls `/api/v1/auth/register`.
- Password recovery calls `/api/v1/auth/password-reset/request`.
- Instructor lesson upload, retry, regenerate, and publish operations include
  credentials and the CSRF header.
- Prototype demo-role selection was removed from login.

## 6. Email delivery

`EMAIL_DELIVERY_MODE=local` simulates delivery in development without logging
message bodies or reset tokens.
`EMAIL_DELIVERY_MODE=smtp` uses SMTP host, port, TLS, user, password, and sender
environment variables:

- `SMTP_EMAIL_HOST`
- `SMTP_EMAIL_PORT`
- `SMTP_EMAIL_SECURE`
- `SMTP_EMAIL_USER`
- `SMTP_EMAIL_PASS`
- `EMAIL_FROM`

Production defaults to SMTP and refuses local delivery. SMTP credentials must
be configured before deploying.

## 7. Files changed

Created:

- `backend/migrations/002_add_authentication.sql`
- `backend/src/auth.js`
- `backend/src/email.js`
- `backend/test/auth.test.js`
- `docs/PHASE-15-AUTHENTICATION-REPORT.md`

Updated:

- `backend/src/app.js`
- `backend/src/config.js`
- `backend/src/server.js`
- `backend/.env.example`
- `backend/package.json`
- `backend/package-lock.json`
- `react-app/src/pages/AuthPages.jsx`
- `react-app/src/pages/InstructorLessonWorkflow.jsx`
- `docs/PROJECT-PROGRESS.md`
- `docs/MIGRATION-CHANGELOG.md`
- `docs/KNOWN-ISSUES.md`

## 8. Verification

| Check | Result |
|---|---|
| Auth migration applied | PASS |
| Registration/login/profile/logout/reset | PASS |
| Password reset revokes old credentials | PASS |
| Cross-tenant organisation invitation denied | PASS |
| Backend suite | PASS: 25/25 |
| PostgreSQL suite | PASS: 3/3 |
| React unit tests | PASS: 9/9 |
| React production build | PASS |
| npm production audit | PASS: 0 vulnerabilities |

## 9. Acceptance criteria

- Real login works: MET
- Real logout works: MET
- Password recovery works through the configured adapter: MET
- User sessions persist securely: MET
- Roles are enforced: MET
- Organisation boundaries are enforced: MET
- Cross-tenant security tests pass: MET
- Demo instructor token is not production authentication: MET

STOP. Phase 15 is complete and awaiting explicit approval.
