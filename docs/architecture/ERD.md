# EdTech LMS Entity Relationship Design

## Scope

This proposed PostgreSQL schema defines the production LMS. It is derived from
the Phase 12 baseline and will be implemented and migrated in later phases.
The prototype SQLite `lessons` table is represented by the course, lesson,
media, AI job, review, and translation concepts below; it is not copied
one-for-one.

## Core model

```mermaid
erDiagram
  users ||--o{ user_profiles : has
  users ||--o{ organisation_memberships : joins
  organisations ||--o{ organisation_memberships : contains
  organisations ||--o{ organisation_settings : has
  organisations ||--o{ organisation_invitations : issues
  organisations ||--o{ programmes : owns
  programmes ||--o{ programme_courses : includes
  courses ||--o{ programme_courses : appears_in
  courses ||--o{ modules : contains
  modules ||--o{ lessons : contains
  lessons ||--o{ lesson_versions : has
  lesson_versions ||--o{ lesson_translations : has
  lesson_versions ||--o{ lesson_media : has
  lessons ||--o{ lesson_competencies : develops

  programmes ||--o{ cohorts : has
  cohorts ||--o{ cohort_instructors : assigns
  users ||--o{ cohort_instructors : teaches
  users ||--o{ enrolments : receives
  programmes ||--o{ enrolments : contains
  cohorts ||--o{ enrolments : groups

  lessons ||--o{ video_uploads : source
  video_uploads ||--o{ processing_jobs : starts
  processing_jobs ||--o{ processing_job_events : emits
  processing_jobs ||--o{ generation_versions : produces
  processing_jobs ||--o{ generation_errors : records

  lesson_versions ||--o{ content_reviews : is_reviewed
  content_reviews ||--o{ review_comments : has
  content_reviews ||--o{ review_history : records
  lesson_versions ||--o{ publication_records : publishes

  courses ||--o{ assessments : defines
  assessments ||--o{ assessment_versions : has
  assessment_versions ||--o{ questions : contains
  questions ||--o{ question_options : offers
  assessments ||--o{ assessment_attempts : receives
  assessment_attempts ||--o{ assessment_responses : contains
  assessment_attempts ||--o{ assessment_results : produces
  assessment_attempts ||--o{ practical_submissions : receives
  practical_submissions ||--o{ practical_reviews : receives

  users ||--o{ lesson_activity : creates
  users ||--o{ lesson_progress : has
  users ||--o{ course_progress : has
  competency_frameworks ||--o{ competencies : contains
  competencies ||--o{ learner_competencies : assigned
  users ||--o{ learner_competencies : earns

  organisations ||--o{ certificate_templates : owns
  users ||--o{ certificate_issuances : receives
  certificate_templates ||--o{ certificate_issuances : uses
  certificate_issuances ||--o{ certificate_verification_events : has
  certificate_issuances ||--o{ certificate_revocations : may_have

  users ||--o{ audit_logs : acts
  users ||--o{ notifications : receives
  users ||--o{ consent_records : provides
  users ||--o{ offline_sync_records : creates
```

## Identity and access

| Table | Purpose | Key tenant rule |
|---|---|---|
| `users` | Canonical account identity and provider subject | Global unless explicitly restricted |
| `user_profiles` | Display name, locale, optional profile attributes | Owner and permitted administrators |
| `roles` | Platform role definitions | Platform-managed |
| `permissions` | Atomic authorization actions | Platform-managed |
| `role_permissions` | Role-to-permission mapping | Platform-managed |
| `user_sessions` | Refresh session and revocation state | Owner and server only |
| `password_reset_tokens` | Short-lived password reset proof | Never returned to general APIs |
| `email_verification_tokens` | Email ownership proof | Never returned to general APIs |
| `organisations` | Tenant and organisational account | `platform_admin` or members of it |
| `organisation_memberships` | User membership and organisation role | Organisation-scoped |
| `organisation_settings` | Tenant policy and configuration | Organisation-scoped |
| `organisation_invitations` | Pending membership invitation | Organisation administrator |

Every organisation-owned table includes `organisation_id` or a documented
immutable chain to one. Platform-owned content uses `organisation_id = NULL`
and `ownership_type = platform`.

## Learning structure

| Table | Purpose |
|---|---|
| `programmes` | Organisation-delivered training initiative |
| `programme_courses` | Ordered course membership in a programme |
| `cohorts` | Time-bounded learner group |
| `cohort_instructors` | Instructor assignment to a cohort |
| `enrolments` | Learner membership in a course or programme; uniqueness prevents duplicate active enrollment |
| `courses` | Reusable learning pathway, owned by platform or organisation |
| `course_versions` | Immutable or reviewable course revision |
| `modules` | Ordered course section |
| `lessons` | Canonical lesson identity |
| `lesson_versions` | English source and published/review status |
| `lesson_translations` | Language-specific lesson content |
| `lesson_media` | Object-storage reference for video, audio, documents, or images |
| `lesson_competencies` | Competencies assessed or taught by a lesson |

Enrolment uses one primary `scope_type` (`programme`, `cohort`, or `course`)
and exactly one matching scope ID. Database checks prevent ambiguous or
cross-organisation enrollment.

## AI and content review

| Table | Purpose |
|---|---|
| `video_uploads` | Upload metadata and storage key |
| `processing_jobs` | Durable job state and restart-safe progress |
| `processing_job_events` | Append-only processing timeline |
| `generation_versions` | Generated English/Luganda content snapshot |
| `generation_errors` | Sanitised failure information and retry stage |
| `content_reviews` | Review assignment and decision state |
| `review_comments` | Scoped review discussion |
| `review_history` | Immutable state transitions |
| `publication_records` | What version was published, when, and by whom |

## Assessments and learning records

| Table | Purpose |
|---|---|
| `assessments` | Assessment identity and course/module association |
| `assessment_versions` | Immutable published assessment revision |
| `questions` | Ordered question prompt and type |
| `question_options` | Options for choice questions |
| `assessment_attempts` | One learner attempt |
| `assessment_responses` | Raw learner answer |
| `assessment_results` | Derived score and pass result |
| `practical_submissions` | File or external submission reference |
| `practical_reviews` | Reviewer score and feedback |
| `lesson_activity` | Append-only lesson interactions |
| `lesson_progress` | Current lesson completion state |
| `course_progress` | Roll-up current course state |
| `competency_frameworks` | Versioned competency vocabulary |
| `competencies` | Atomic competency skill |
| `learner_competencies` | Learner evidence, level, and verification |

## Certificates and operations

| Table | Purpose |
|---|---|
| `certificate_templates` | Organisation or platform template |
| `certificate_issuances` | Verifiable issued credential |
| `certificate_verification_events` | Public verification lookup event |
| `certificate_revocations` | Revocation reason and timestamp |
| `audit_logs` | Security and administrative immutable event trail |
| `notifications` | In-app and delivery intent |
| `consent_records` | Recorded consent and policy version |
| `offline_sync_records` | Client version and conflict metadata |

## Required global conventions

- Use UUID primary keys.
- Use `created_at`, `updated_at`, `created_by`, and `organisation_id` where
  applicable.
- Prefer soft deletion with `deleted_at` for user-visible records; security
  records use append-only retention.
- Store JSON only for genuinely flexible provider/content payloads, not as a
  substitute for the indexed relational entities above.
- Add indexes for every organisation and foreign-key lookup path.
- Use database constraints for uniqueness and state transitions.
- Use row-level security only after pooling, connection identity, and
  application tenant context are designed and tested.

## Prototype migration mapping

| SQLite concept | Target |
|---|---|
| `lessons.id/title/description/status` | `lessons`, `lesson_versions`, and `processing_jobs` |
| `course_id` | `lesson_modules`, course/module relationships, and organisation ownership |
| `video_path` | `lesson_media` plus a durable object-storage key |
| `content_json` | Versioned English content in `lesson_versions` |
| `transcript_json`/`subtitles_json` | Media and translation records |
| `progress/error/failed_stage` | `processing_jobs`, `processing_job_events`, and `generation_errors` |
