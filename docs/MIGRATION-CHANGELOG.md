# Migration Changelog

Significant React migration decisions and source adjustments are recorded here.

## Phase 1 — Preservation and React foundation

- Created an exact pre-migration snapshot under `backup/pre-react/` before
  scaffolding the React application.
- Kept the original static site and reference template in their existing
  locations; the new Vite application lives under `react-app/` to avoid
  replacing the existing root `index.html` or page routes.
- Added a Vite/React shell with React Router routes for the existing `.html`
  paths. These routes display a foundation placeholder; no page content has
  been converted.
- Copied the original CSS hierarchy into `react-app/src/styles/legacy/`
  without modifying the source or copied CSS.
- Added React 19, React DOM, React Router 7, Vite 8, and the Vite React plugin.
- Added a root README with React development/build instructions.
- Recorded the verified source snapshot inventory, reference-template hashes,
  CSS-copy checks, build result, and browser-route checks in
  `docs/PHASE-1-VERIFICATION.md`.

## Phase 2 — Shared components and design-system foundation

- Imported the unchanged shared source stylesheets in their original order;
  added Font Awesome 6.4.0 and route-specific Google Fonts loading that
  preserves the source's Inter-only versus Inter + Caveat variants.
- Added reusable role-specific headers/navigation, a shared EdTech logo, and a
  shared language-toggle React context backed by the existing
  `edtech-language` storage key. Translation of page content remains deferred
  to the global-functionality phase.
- Added reusable buttons, cards, icon containers, summary cards, labeled
  inputs/selects, search controls, keyboard-operable tabs, one-wrapper data
  tables, progress bars, badges/tags, modals, and decorative graphics.
  Existing source class names are used; legacy CSS files were not edited.
- Replaced the Phase 1-only shell screen with a representative shared-component
  gallery on each original route. This is foundation validation, not page
  conversion.
- Captured and reviewed desktop and mobile renders for landing, public, auth,
  learner, instructor, organisation, and admin header variants. Evidence is
  recorded in `docs/PHASE-2-VERIFICATION.md`.

## Phase 3 — Public website migration

- Implemented the landing page, course catalogue, course detail, organisations,
  about, and contact pages in React while preserving their original routes and
  titles. The remaining 29 routes still use their Phase 2 preview.
- Added client-side course search and combined filters, the contact page's
  local-only demo submission state, and the landing introduction modal with
  close-button, backdrop, Escape, and focus-restoration behavior.
- Scoped the preserved landing-page stylesheet to the landing route. This
  prevents its landing-only heading and banner rules from leaking into public
  pages that use `public.css`.
- Re-captured all six routes against the Phase 0 desktop and mobile baselines
  at 1440 × 900 and 375 × 812. Routes, interactions, and image loading passed
  browser checks with zero console or page errors. Evidence is recorded in
  `docs/PHASE-3-VERIFICATION.md`.
- The React production build passes. No original HTML, CSS, or JavaScript files
  were modified.
- Phase 3 was explicitly approved; Phase 4 authentication migration began.

## Phase 4 — Authentication migration

- Implemented login, learner registration, organisation enquiry, and
  password-recovery views on their existing `.html` routes.
- Preserved required-field and email validation, role-based demo dashboard
  navigation, local-only form confirmations, auth navigation, titles, and the
  shared language toggle. No real authentication, account creation, or email
  delivery is claimed.
- Loaded the unchanged auth stylesheet only while an authentication page is
  mounted. Public-page styles are also now route-scoped to prevent their
  generic form-status styles from leaking into auth pages.
- Captured all three routes at desktop and mobile sizes and compared them with
  the Phase 0 baselines. Direct routes, refresh, validation, demo actions,
  navigation, and responsive overflow checks passed with zero browser errors.
  See `docs/PHASE-4-VERIFICATION.md`.
- The React production build passes. No original HTML, CSS, or JavaScript files
  were modified.
- Phase 4 is ready for explicit user approval; learner migration has not
  started.

## Phase 5 — Learner interface migration

- Implemented the seven learner routes in React: dashboard, my-learning,
  lesson, assessment, progress, certificates, and profile.
- Route-scoped the preserved learner stylesheet so the original learner layout
  and card, progress, lesson, assessment, and profile styles render without
  leaking into other role views.
- Added the learner interactions defined by the original static JavaScript:
  tab switching in My Learning, lesson exercise answer selection with feedback,
  assessment option selection with feedback, and certificate modal open/close.
- Kept the original source HTML, CSS, and JavaScript files unchanged while
  migrating the learner experience into matching React components and route
  handlers.
- Verified the learner routes build successfully and load with the correct
  titles, navigation, and content. Full evidence is recorded in
  `docs/PHASE-5-VERIFICATION.md`.
- Phase 5 is complete and ready for explicit approval before Phase 6 begins.

## Phase 6 — Instructor interface migration

- Implemented the five instructor routes in React: dashboard, classes, class
  detail, learner detail, and reports.
- Loaded the preserved instructor stylesheet only when instructor routes are
  mounted, preventing bleeding into other role styles.
- Recreated the instructor interactions from the original static JavaScript:
  class filtering, export-to-CSV demo report actions, and route-driven
  navigation between the cohort and learner drill-down views.
- Preserved the original route paths and titles while keeping the static source
  files unchanged.
- Verified the instructor routes build successfully and load with the expected
  content and navigation behavior. This work is now ready for explicit Phase 6
  approval before the organisation/admin phases begin.

## Phase 7 — Organisation administration migration

- Implemented the seven organisation routes in React: dashboard, programmes,
  cohort detail, learners, reports, certificates, and settings.
- Scoped the preserved organisation stylesheet to the organisation routes so the
  dashboard, programme cards, reports, certificate register, and settings all
  render without style leakage.
- Recreated the organisation interactions from the original static JavaScript:
  programme search filtering, certificate export actions, and the route-based
  programme/learner views.
- Kept the legacy organisation HTML, CSS, and JavaScript untouched while
  continuing the React migration on the original `.html` paths.
- Verified the organisation routes build successfully and load with the expected
  content, reporting cards, and navigation flow. This phase is now ready for
  explicit approval before the admin migration begins.

## Phase 8 — Platform administration migration

- Implemented the seven admin routes in React: dashboard, organisations,
  users, content library, lesson editor, translations, and certificates.
- Scoped the preserved admin stylesheet to the admin routes so the dashboard,
  table views, content cards, lesson editor, translation queue, and certificate
  registry all render without global style leakage.
- Recreated the admin interactions represented by the legacy screens: data
  tables, course and translation review links, lesson editing layout, and
  certificate registry filtering.
- Kept the legacy admin HTML, CSS, and JavaScript untouched while continuing
  the React migration on the original `.html` paths.
- Verified the admin routes build successfully and resolve correctly. This phase
  is now ready for explicit approval before any later global integration work.

## Phase 9 — Global integration and functionality

- Added the complete 456-entry legacy Luganda phrasebook to the React app and
  verified every key/value against the original JavaScript dictionary.
- Added React-tree localization for page content, shared navigation, accessible
  labels, placeholders, and text passed through reusable components. The
  original protected-content rules are retained for logos, SVG/hidden content,
  protected course titles, and explicitly protected language content.
- Kept English as the source representation so toggling back restores the
  original wording; the existing `edtech-language` preference persists across
  route changes and refreshes, and translated page titles update with language.
- Kept translations in the React render path so state-generated exercise
  feedback is localized without a DOM observer or duplicate legacy handlers.
- Reconnected admin organisation/user/certificate filtering and translation
  queue filters/review messages to React state where the existing legacy
  `admin.js` implemented those interactions.
- Fixed textarea content to use React `defaultValue`, removing React console
  warnings while keeping the original visible text.
- Added Playwright browser validation for all 35 legacy paths, refreshes,
  language switching, cross-route persistence, dynamic feedback, and key
  navigation/filter/modal flows. Added representative desktop screenshots.
- No legacy HTML, JavaScript, or CSS was changed. Full screenshot comparison
  and responsive validation remain Phase 10 work.

## Phase 10 — Full visual regression and responsive validation

- Captured all 35 React routes in Chromium at the source baseline desktop,
  tablet, and mobile viewports; compared all 105 screenshots to their
  corresponding source images.
- Matched source viewport dimensions and page titles on every capture. No
  page errors, console errors, or failed requests remained.
- Corrected role-header actions so dashboard-only buttons do not appear on
  other pages in the same role.
- Restored source-specific card background variants on programme and public
  organisation cards.
- Restored the source document titles for the lesson editor and teaching
  reports, and the Caveat font import on the instructor dashboard.
- Verified original page, asset (including CSS/JS), reference-template, and
  selected root source files against the immutable pre-migration backup.
- At the time of this phase's initial verification, Phase 11 final quality
  control had not started. The user later approved Phase 10 by authorizing
  Phase 11; the final QC record is in `docs/PHASE-11-VERIFICATION.md`.

## 2026-11-18 — Admin logo font consistency

- Enabled the existing Caveat font import in the shared admin layout because
  the shared `.logo` style specifies Caveat; this makes the logo render with
  the same intended typeface used on pages that already load that font.
- Kept the shared logo markup and legacy CSS unchanged. This narrowly scoped
  font-loading adjustment was compared in the Phase 10 visual regression.

## Phase 11 — Final quality control and documentation

- Added all-route browser checks for English/Luganda controls, same-origin
  links, and in-page anchor targets.
- Added horizontal document overflow assertions to each of the 105
  desktop/tablet/mobile visual captures.
- Updated the root README and project documentation to reflect the completed
  React app, actual component grouping, route map, implemented interactions,
  Phase 10 approval, and Phase 11 status.
- Added final quality-control and original-source integrity reports.
- Kept original HTML/CSS/JavaScript and reference-template files unchanged;
  verified their hashes against the preserved pre-migration snapshot.
- Phase 11 is implemented and verified and awaits explicit final user
  acceptance. See `docs/PHASE-11-VERIFICATION.md`.

## Phase 12 — Reproducibility and integration verification

- Reinstalled React and backend dependencies with npm lockfiles.
- Created an isolated Python virtual environment and installed
  `faster-whisper` dependencies.
- Ran React unit tests, the React production build, backend Node tests,
  Python syntax compilation, and the complete Playwright suite.
- Started the local backend to verify API-backed browser routes and reran the
  browser suite successfully with 12/12 tests passing.
- Verified that ordinary automated tests use provider mocks and no Gemini or
  Google API credentials.
- Recorded source and environment findings in
  `docs/PHASE-12-AUDIT.md`, `docs/PHASE-12-TEST-REPORT.md`, and
  `docs/KNOWN-ISSUES.md`.

## Phase 13 — System architecture and API specification

- Added a complete proposed PostgreSQL LMS ERD and Mermaid relationship diagram.
- Added the modular-monolith functional architecture and 20-domain boundaries.
- Defined organisation-scoped multi-tenancy, role/permission guidance,
  enrollment relationships, and server-side resource restrictions.
- Added a versioned `/api/v1` endpoint catalog and OpenAPI 3.1 specification.
- Recorded architecture decisions for Express, PostgreSQL, durable jobs,
  Azure Blob media storage, and OIDC authentication.

## Phase 14 — PostgreSQL database and data migration

- Added the `pg` PostgreSQL driver and environment-driven database pooling.
- Added a checksum-verified sequential migration runner.
- Added migration `001_create_lms_schema.sql` covering the LMS identity,
  organisation, learning, AI, review, assessment, progress, certificate,
  notification, consent, audit, and offline-sync schema.
- Added PostgreSQL repository support and asynchronous database calls in the
  Express app and processing pipeline.
- Added a SQLite-to-PostgreSQL import command that copies the source SQLite
  file to a timestamped backup before transactionally importing lesson records.
- Preserved lesson metadata, status, course ID, title, description, video path,
  media identity, progress, failures, and available JSON content/transcripts.
- Added PostgreSQL migration, foreign-key, and transaction-rollback tests.

## Phase 15 — Real authentication, RBAC and multi-tenancy

- Added PostgreSQL authentication migration `002_add_authentication.sql`.
- Seeded learner, instructor, organisation administrator, and platform
  administrator roles plus atomic permissions.
- Added bcrypt password hashing, database-backed sessions, logout, password
  reset, email verification fields, account locking, CSRF protection, and
  HTTP-only session cookies.
- Added `/api/v1/auth/register`, session login/logout, password recovery,
  profile, and organisation membership invitation endpoints.
- Replaced frontend demo login selection with authenticated role routing.
- Connected learner registration and password recovery to real API calls.
- Added CSRF credentials to instructor lesson mutations.
- Added local and SMTP email delivery adapters.
- Added authenticated cross-organisation denial tests.

## Phase 16 — Organisation, user, programme and cohort management

- Added migration `003_management.sql` for organisation metadata, programme
  fields, cohort status, active-enrollment uniqueness, and management indexes.
- Added organisation create/list/update/status APIs.
- Added organisation member listing and membership role/status APIs.
- Added programme create/update/list APIs.
- Added cohort create/update/list APIs.
- Added cohort instructor assignment and learner enrollment/removal APIs.
- Added server-side organisation authorization and audit events.
- Replaced organisation dashboard programme summary and programme cards with
  API-backed loading where an authenticated organisation is available.

## Phase 17 — Course, module, lesson and content management

- Added migration `004_content_management.sql` for course metadata, module
  learning objectives/status, lesson ordering/objectives, course licenses,
  and lesson change reasons.
- Added course create/update/manage and module/lesson create/update APIs.
- Added English/Luganda lesson translation draft storage and lesson version
  creation with change reasons.
- Added course/module/lesson ownership enforcement and platform-admin/
  organisation-admin authorization.
- Replaced content-library demo course cards with API-backed course loading.
- Connected the lesson editor Save draft action to course, module, lesson,
  and Luganda translation APIs.

## Phase 18 — AI-assisted lesson generation and human review

- Added migration `005_ai_review_workflow.sql` for persistent processing-job
  fields, editorial state, bilingual approvals, provenance, publication
  authorization, and review decisions.
- Retained Whisper and Gemini providers and added course/module context to
  generation prompts.
- Added video file-signature validation alongside MIME and extension checks.
- Changed successful AI processing to enter draft/pending-review state instead
  of automatically publishing.
- Added English educational review and Luganda language review endpoints.
- Added publication authorization requiring both approvals.
- Added lesson review history, processing-job listing, lesson listing, and
  persisted publication records.
- Connected the translation review interface to real lesson/review APIs.

## Phase 19 — Learner enrolment, course delivery and learning experience

- Added migration `006_learner_delivery.sql` for completion timestamps,
  configurable course rules, learner preferences, and progression indexes.
- Added learner enrolment, dashboard, and server-synchronised lesson progress APIs.
- Added authenticated published-lesson access and organisation enrollment checks.
- Added HTTP byte-range video streaming and subtitle authorization.
- Connected learner dashboard metrics, My Learning course cards, published
  lesson language/player, and profile preferences to backend APIs.

## Phase 20 — Assessments, quizzes and competency evaluation

- Added migration `007_assessment_system.sql` for pass marks, attempt limits,
  time limits, eligibility, result feedback, practical reviews, and rubric data.
- Added versioned assessment, question, and answer-option APIs.
- Added authenticated assessment attempts, server-side response saving,
  submit evaluation, pass/fail calculation, and persisted result records.
- Ensured correct-answer flags are excluded from learner attempt payloads.
- Added practical submission and instructor rubric review endpoints.
- Replaced the assessment demo flow with API-backed attempt and server-result handling.

## Phase 21 — Learning progress, competencies and analytics

- Added migration `008_progress_analytics.sql` for unique learning events,
  first-access/completion provenance, competency evidence, and analytics indexes.
- Added learner, instructor, and organisation analytics APIs.
- Added de-duplicated course/lesson/assessment event recording.
- Added organisation-specific learner CSV export with permission checks.
- Added competency evidence recording by authorised instructors and administrators.
- Documented completion, active learner, and assessment pass-rate metric definitions.
- Connected assigned-cohort analytics and organisation report cards/exports.

## Phase 22 — Certificate generation, issuance and verification

- Added migration `009_certificates.sql` for certificate type, template,
  issuance evidence, secure verification codes, print storage, and status.
- Added completion and assessed-competency certificate templates.
- Added eligibility checking against course completion and progress evidence.
- Added organisation-authorised issuance and auditable revocation.
- Added public verification without private learner contact or assessment history.
- Added print-ready HTML certificate output and public React verification route.

## Phase 23 — Offline-first PWA

- Added migration `010_offline_sync.sql` for offline content packages,
  sync records, and provisional offline quiz attempts.
- Added web manifest, SVG application icon, and native service worker.
- Added IndexedDB stores for downloaded lessons, pending changes, and sync records.
- Added offline download and reconnect synchronisation utilities.
- Added global online/offline status and shared-device local-data cleanup support.
- Added server endpoints for lesson package download, offline changes, and sync status.
- Offline quiz submissions remain provisional until server validation.

## Phase 24 — Notifications and communication

- Added migration `011_notifications.sql` for notification records,
  preferences, delivery attempts, read state, destinations, and dedupe keys.
- Added authenticated notification list, read, read-all, preference, and
  authorised send APIs.
- Added local and SMTP email delivery through the existing email adapter.
- Added a notification bell and in-page unread/list interface to role headers.
- SMS is not enabled for the first release.

## Phase 25 — Security, privacy and operational readiness

- Added exact-origin CORS enforcement, security headers, 60-request-per-minute
  mutation rate limiting, and generic request-ID error responses.
- Corrected content-type security header spelling.
- Added a PowerShell PostgreSQL custom-format backup script and SHA-256 manifest.
- Added a restore procedure script for database administrator use.
- Added privacy/data-protection and safeguarding assessment documentation.
- Added foreign-origin, security-header, rate-limit, and secret-placeholder tests.

## Phase 39 — Security, privacy and operational hardening

- Moved newly generated verification, recovery, and invitation tokens into
  URL fragments; invitation previews now submit tokens in a POST body while
  the legacy GET endpoint remains available for compatibility.
- Bounded authentication/rate-limit state, sanitized provider and queue error
  logging, and added readiness plus authorized queue-operational metrics.
- Disabled child-media AI processing by default in production, constrained
  private video paths to the uploads directory, and marked API responses
  non-cacheable.
- Hardened reverse-proxy headers and access logging, and added a safer
  PostgreSQL/media backup and isolated restore workflow with checksums.
- Expanded the privacy assessment and recorded unresolved legal, safeguarding,
  HTTPS, backup-encryption, retention, and recovery-policy decisions. Phase 39
  verification evidence is in `docs/VERIFICATION-REPORT.md`.

## Phase 40 — Deployment readiness and private media storage

- Added backend/frontend container and deployment scaffolding, health checks,
  SMTP configuration, a production migration gate, and a deployment-readiness
  GitHub Actions workflow.
- Added private Azure Blob Storage for production, tenant-scoped object keys,
  authorized lesson-media streaming and short-lived read-only SAS URLs.
- Added idempotent migration of legacy local media and protected deletion of
  approved attachments with tenant checks and audit logging.
- Recorded live Azure, Docker/Compose, Nginx/TLS, SMTP, backup, and approval
  limitations in `docs/PHASE-40-VERIFICATION.md`.

## Phase 41 — Institutional workflow verification and pilot readiness

- Fixed cross-database issues found by the synthetic institutional workflow:
  SQLite partial-index conflict targets and `UPDATE` aliases, PostgreSQL
  timestamp typing, assessment defaults, offline-sync status ordering, and
  accurate enrolment, lesson-access, and analytics rules.
- Corrected class invitation test token extraction to match the Phase 39 URL
  fragment format and normalized a PostgreSQL aggregate count in its assertion.
- Verified the institutional workflow on SQLite and PostgreSQL and ran the
  complete backend suite with 122 passing tests, 3 skipped, and none failing.
  React unit tests, production build, and the recorded public course browser
  flow passed; the existing broader browser suite and live deployment checks
  remain limitations.
- No institution or learner participated. The pilot has not been executed;
  readiness blockers and the evidence matrix are in
  `docs/PHASE-41-VERIFICATION.md`.

## E2E-01 — Database and business-rule foundation audit

- The complete backend suite passed against the pre-merge tree with
  PostgreSQL enabled: 139 passed, 0 failed, 0 skipped.
- After current HEAD advanced to `9fb6af6`, reran only E2E-01 database, migration-parity,
  lesson-publishing, and institutional-workflow checks: 30 passed, 0 failed,
  0 skipped. PostgreSQL cases used disposable per-test schemas; the broader
  feature suite was not run.
- Corrected three migration assertions to use the isolated PostgreSQL helper
  instead of assuming a pre-migrated public schema.
- Documented entity relationships, API/database enforcement boundaries,
  published-version behavior, and migration data-shaping risks in
  `docs/E2E-BUSINESS-RULES.md`.
- The audit remains partially verified: populated-database migration rehearsal
  and competency-evidence history requirements remain open. E2E-02 was not
  started.
