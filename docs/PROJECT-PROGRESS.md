# React Migration Progress Register

The original static application and reference template remain preserved. The
React app implements the 35 original page routes. Phases 0–10 are complete and
approved; Phase 11 is implemented and verified and is awaiting the user's
explicit final acceptance. See the [final quality-control report](./PHASE-11-VERIFICATION.md).

## Page register

The page statuses below reflect converted source content/layout/styles,
implemented page interactions, tested direct routes and browser console,
desktop visual comparison, mobile checks, and explicit phase authorization.
Phase 10's verification was approved when the user authorized Phase 11.

| # | Source page | React component | Status |
|---:|---|---|---|
| 1 | `index.html` | `LandingPage` | APPROVED |
| 2 | `pages/public/courses.html` | `CoursesPage` | APPROVED |
| 3 | `pages/public/course-detail.html` | `CourseDetailPage` | APPROVED |
| 4 | `pages/public/organisations.html` | `OrganisationsPage` | APPROVED |
| 5 | `pages/public/about.html` | `AboutPage` | APPROVED |
| 6 | `pages/public/contact.html` | `ContactPage` | APPROVED |
| 7 | `pages/auth/login.html` | `LoginPage` | APPROVED |
| 8 | `pages/auth/register.html` | `RegisterPage` | APPROVED |
| 9 | `pages/auth/forgot-password.html` | `ForgotPasswordPage` | APPROVED |
| 10 | `pages/learner/dashboard.html` | Learner `DashboardPage` | APPROVED |
| 11 | `pages/learner/my-learning.html` | `MyLearningPage` | APPROVED |
| 12 | `pages/learner/lesson.html` | `LessonPage` | APPROVED |
| 13 | `pages/learner/assessment.html` | `AssessmentPage` | APPROVED |
| 14 | `pages/learner/progress.html` | Learner `ProgressPage` | APPROVED |
| 15 | `pages/learner/certificates.html` | Learner `CertificatesPage` | APPROVED |
| 16 | `pages/learner/profile.html` | `ProfilePage` | APPROVED |
| 17 | `pages/instructor/dashboard.html` | Instructor `DashboardPage` | APPROVED |
| 18 | `pages/instructor/classes.html` | `ClassesPage` | APPROVED |
| 19 | `pages/instructor/class-detail.html` | `ClassDetailPage` | APPROVED |
| 20 | `pages/instructor/learner-detail.html` | `LearnerDetailPage` | APPROVED |
| 21 | `pages/instructor/reports.html` | Instructor `ReportsPage` | APPROVED |
| 22 | `pages/organisation/dashboard.html` | Organisation `DashboardPage` | APPROVED |
| 23 | `pages/organisation/programmes.html` | `ProgrammesPage` | APPROVED |
| 24 | `pages/organisation/cohort-detail.html` | `CohortDetailPage` | APPROVED |
| 25 | `pages/organisation/learners.html` | Organisation `LearnersPage` | APPROVED |
| 26 | `pages/organisation/reports.html` | Organisation `ReportsPage` | APPROVED |
| 27 | `pages/organisation/certificates.html` | Organisation `CertificatesPage` | APPROVED |
| 28 | `pages/organisation/settings.html` | `SettingsPage` | APPROVED |
| 29 | `pages/admin/dashboard.html` | Admin `DashboardPage` | APPROVED |
| 30 | `pages/admin/organisations.html` | Admin `OrganisationsPage` | APPROVED |
| 31 | `pages/admin/users.html` | `UsersPage` | APPROVED |
| 32 | `pages/admin/content-library.html` | `ContentLibraryPage` | APPROVED |
| 33 | `pages/admin/lesson-editor.html` | `LessonEditorPage` | APPROVED |
| 34 | `pages/admin/translations.html` | `TranslationsPage` | APPROVED |
| 35 | `pages/admin/certificates.html` | Admin `CertificatesPage` | APPROVED |

`/` and `/index.html` both render the landing page. There are 35 source pages
and 36 recognized route URLs when counting that alias.

## Phase register

| Phase | Scope | Status |
|---|---|---|
| 0 | Source audit, route/conversion matrix, English screenshot baseline | APPROVED |
| 1 | Source preservation and React/Vite foundation | APPROVED |
| 2 | Shared React components and design-system foundation | APPROVED |
| 3 | Public website migration | APPROVED |
| 4 | Authentication migration | APPROVED |
| 5 | Learner migration | APPROVED |
| 6 | Instructor migration | APPROVED |
| 7 | Organisation administration migration | APPROVED |
| 8 | Platform administration migration | APPROVED |
| 9 | Global integration and functionality | APPROVED |
| 10 | Full visual regression and responsive validation | APPROVED |
| 11 | Final quality control and documentation | IMPLEMENTED AND VERIFIED — awaiting user approval |
| 12 | Reproducibility and integration verification | APPROVED |
| 13 | Architecture and API specification | IMPLEMENTED AND VERIFIED — awaiting user approval |
| 14 | PostgreSQL database and data migration | IMPLEMENTED AND VERIFIED — awaiting user approval |
| 15 | Authentication, RBAC and multi-tenancy | IMPLEMENTED AND VERIFIED — awaiting user approval |
| 16 | Organisation, user, programme and cohort management | IMPLEMENTED AND VERIFIED — awaiting user approval |
| 17 | Course and content management | IMPLEMENTED AND VERIFIED — awaiting user approval |
| 18 | AI lesson-generation workflow | IMPLEMENTED AND VERIFIED — awaiting user approval |
| 19 | Learner enrolment and course delivery | IMPLEMENTED AND VERIFIED — awaiting user approval |
| 20 | Assessments and competency evaluation | IMPLEMENTED AND VERIFIED — awaiting user approval |
| 21 | Learning progress, competencies and analytics | IMPLEMENTED AND VERIFIED — awaiting user approval |
| 22 | Certificate generation and verification | APPROVED |
| 23 | Offline-first PWA | APPROVED |
| 24 | Notifications and communication | IMPLEMENTED AND VERIFIED — awaiting user approval |
| 25 | Security, privacy, accessibility and operational readiness | IMPLEMENTED AND VERIFIED — awaiting user approval |
| 26 | Integration, deployment and institutional pilot | IMPLEMENTED AND VERIFIED — pilot execution pending approved environment |
| 27 | Critical security and data-integrity remediation | APPROVED |
| 28 | PostgreSQL, media relationships and data consistency | APPROVED |
| 29 | Complete authentication and multi-tenant user management | APPROVED |
| 30 | Organisation and training-programme management | APPROVED |
| 31 | Course and educational content management | APPROVED |
| 32 | AI video-to-lesson generation and editorial approval | APPROVED |
| 33 | Learner enrolment and complete course delivery | APPROVED |
| 34 | Assessments and practical competency evaluation | APPROVED |
| 35 | Learning progress and institutional analytics | APPROVED |
| 36 | Certificate issuance, eligibility and verification | APPROVED |
| 37 | Offline-first installable PWA and private offline learning | IMPLEMENTED AND VERIFIED — awaiting user approval |
| 38 | Notifications, email, account verification and invitations | IMPLEMENTED AND VERIFIED — awaiting user approval |
| 39 | Security, privacy and operational hardening | APPROVED |
| 40 | Deployment readiness and private media storage | APPROVED |
| 41 | Institutional workflow verification and pilot readiness | IMPLEMENTED AND VERIFIED — live pilot pending approvals |

## Verification evidence

- Phase 0 captured 35 source pages at desktop (1440 × 900), tablet
  (768 × 1024), and mobile (375 × 812), for 105 English baselines.
- Phase 9 verified all 35 direct page routes, refresh behavior, language
  persistence, and representative page interactions.
- Phase 10 compared 105 React screenshots against the matching source
  baselines in Chromium at device scale factor 1. All dimensions matched;
  mean RGB absolute difference was 0.169/255 desktop, 0.104/255 tablet,
  and 0.163/255 mobile. No capture-time page/console errors or failed
  requests remained. The seven admin logo font changes implement the
  separately requested Caveat consistency correction.
- Phase 11 added and ran browser checks for English/Luganda controls on all
  35 routes and same-origin links and in-page anchor targets across all pages.
  Final run results and the final visual matrix are recorded in
  [PHASE-11-VERIFICATION.md](./PHASE-11-VERIFICATION.md).
- Phase 37 added versioned offline packages, provisional offline quizzes,
  revisioned/idempotent synchronization, shared-device cleanup, and a versioned
  service worker. Verification results and remaining environment limitations
  are recorded in [PHASE-37-VERIFICATION.md](./PHASE-37-VERIFICATION.md).
- Phase 38 added persisted, preference-aware notifications for platform events,
  production-safe email delivery, account verification and password recovery
  screens, and invitation notifications. Test results and environment limits
  are recorded in [PHASE-38-VERIFICATION.md](./PHASE-38-VERIFICATION.md).
- Phase 39 added focused security controls, operational metrics/readiness,
  private-media containment, safer token handling, and database/media backup
  verification. Privacy, security-review evidence, and unresolved deployment
  approvals are recorded in [VERIFICATION-REPORT.md](./VERIFICATION-REPORT.md).
- Phase 40 added deployment CI/container scaffolding, private Azure Blob media
  storage, tenant-scoped upload keys, authorized streaming/SAS access, legacy
  media migration and attachment deletion. Verification results and
  environment/production limitations are recorded in
  [PHASE-40-VERIFICATION.md](./PHASE-40-VERIFICATION.md).
- Phase 41 verified the synthetic institutional workflow against SQLite and
  PostgreSQL, repaired cross-database regressions, and recorded pilot blockers.
  No institution or learners participated; see
  [PHASE-41-VERIFICATION.md](./PHASE-41-VERIFICATION.md).

See the [route map](./ROUTE-MAP.md), [component map](./REACT-CONVERSION-MAP.md),
[functionality register](./FUNCTIONALITY.md), and
[migration changelog](./MIGRATION-CHANGELOG.md) for implementation details.

## E2E audit register

| E2E | Scope | Status |
|---|---|---|
| E2E-01 | Database and business-rule foundation | Pre-merge full backend suite passed (139/139); E2E-01-focused checks on `9fb6af6` passed (30/30). Partially verified pending populated-database migration rehearsal and confirmation of competency-evidence history requirements. See [E2E business rules](./E2E-BUSINESS-RULES.md). |
| E2E-02 | Not in scope for this task | Not started |
