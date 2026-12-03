# Phase 25 — Security, Privacy and Operational Readiness

## API security

- PostgreSQL-backed bearer/session authentication is required for protected APIs.
- Organisation and resource authorization is server-side.
- Mutating API requests require CSRF session validation.
- CORS accepts only the configured frontend origin.
- JSON payload limits are 1 MB.
- Mutating requests are limited to 60 per client/IP/path per minute.
- Security headers include `X-Frame-Options`, CSP, referrer policy,
  permissions policy, and content-type protection.
- Internal unhandled-error stack traces are not returned to clients.

## Dependency and secret state

- Backend npm audit: 0 vulnerabilities.
- Frontend npm audit: 0 vulnerabilities.
- Database, SMTP, and provider secrets remain environment variables.
- `.env.example` contains placeholders only.
- Prototype instructor bearer token remains a development fallback only and is
  rejected as a production authentication mechanism.

## File security

- Uploads validate extension, MIME type, configured size limit, and actual
  MP4/MOV/WebM signature.
- Server filenames are generated with UUIDs.
- Media access is published/approved and enrolment-checked in PostgreSQL mode.
- Production private-object-storage signed access is planned for deployment.

## Uganda privacy and safeguarding

No real learner or child personal data should be processed until:

- the applicable lawful basis and guardian-consent model are confirmed;
- school and platform controller/processor responsibilities are assigned;
- retention and deletion periods are approved;
- cross-border provider transfers are assessed;
- PDPO registration requirements are evaluated;
- incident, access, correction, and deletion procedures are approved.

This implementation does not claim Uganda data-protection compliance merely
because these controls exist.

## Audit and backup

Audit records cover authentication, membership, course, content, review,
certificate, role, and privileged export operations. Sensitive provider
payloads and password material are not stored in audit metadata.

PostgreSQL backup:

- `backend/scripts/backup-postgres.ps1`
- `backend/scripts/restore-postgres.ps1`

A backup restoration must be tested in an isolated database before production
pilot approval.
