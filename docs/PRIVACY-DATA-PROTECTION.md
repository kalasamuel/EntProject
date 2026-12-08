# EdTech Data Protection Assessment

## Scope

EdTech learners may include minors, teachers, organisations, and platform
administrators. Real personal data must not be uploaded before formal
institutional and legal approval.

This is an implementation-level privacy and safeguarding assessment, not legal
advice, a completed DPIA, or evidence of compliance with Ugandan law. It is
based on repository code and documentation; no production data, credentials, or
provider accounts were inspected.

## Data inventory and processing

- Identity and account data: learner/staff names, email addresses, password
  hashes, account state, verification/reset state, and session records.
- Institutional data: organisation membership, roles, programmes, cohorts,
  class enrolments, and invitations.
- Learning data: lesson access/progress, assessment answers and scores,
  competency evidence, practical submissions, feedback, and certificates.
- Media and derived content: uploaded lesson videos, transcripts, generated
  lesson material, and translation outputs. These may contain learner or other
  identifiable information if real media is uploaded.
- Operational data: notifications, audit events, consent records, offline
  packages/sync state, and queue/job metadata.
- Security data: request and authentication events, rate-limit state, and
  session/verification tokens. New verification, recovery, and invitation
  tokens are placed in URL fragments; new invitation previews use a POST body.

Likely processing paths include the application/API and database, configured
SMTP delivery, and optional AI/media providers. The actual provider list,
processor terms, hosting regions, retention, support access, and cross-border
transfer locations have not been established for a production deployment.

## Minimum safeguards

- collect only fields required for the learning workflow;
- separate public course information from private learner records;
- restrict data exports to authorized organisation roles;
- keep verification links from exposing email or assessment history;
- provide access, correction, deletion, and revocation procedures;
- retain audit evidence separately from secret provider payloads;
- encrypt database and backups at rest and use TLS in transit;
- isolate development, staging, and production credentials.

## Children and safeguarding

- Treat learner media, transcripts, assessment answers, and identity data as
  sensitive operational data; do not use real child data in development or
  tests.
- AI/media processing is enabled by default. Set
  `CHILD_MEDIA_PROCESSING_ENABLED=false` to disable it. Record institutional
  safeguarding approval before processing learner media; the code does not
  verify approval or establish a guardian-consent model.
- Restrict staff access by organisation and role, use private media storage,
  and do not expose raw provider errors or token-bearing URLs in routine logs.
- Before a pilot, document age-appropriate notices, guardian/school
  authorization, permitted media, human review, escalation, and deletion
  processes. These operational decisions are not implemented by the feature
  gate alone.

## Rights, retention, incidents, and transfers

The application has role-protected workflows and audit events, but this
assessment did not establish a complete, tested operational process for
responding to access, correction, export, objection, erasure, or consent
withdrawal requests. Define accountable contacts, identity verification,
response timelines, exceptions, backups, and appeal/escalation handling.

No approved retention schedule, deletion job, incident-response procedure,
breach assessment/notification runbook, provider inventory, or transfer
assessment was evidenced. The backup script's configurable 30-day default is
an operational script default, not an approved retention policy. The script
requires the operator to assert that the destination is encrypted; it does not
provide or verify encryption.

## Decisions required before real-data pilot

The institution and qualified Ugandan counsel/data-protection support must
confirm:

- lawful basis and consent/guardian arrangements;
- school and platform responsibilities;
- notice and transparency wording;
- retention and deletion schedules;
- cross-border processor transfers;
- registration obligations;
- incident-notification duties;
- child-safeguarding obligations.

Also assign the controller/processor roles and contacts, approve the processor
and hosting inventory, specify backup destination/encryption/schedule/retention
and recovery objectives, and approve a privacy-rights and incident-response
procedure. No legal compliance determination is made here.
