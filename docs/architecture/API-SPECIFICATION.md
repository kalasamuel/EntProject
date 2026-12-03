# EdTech LMS API Specification

## Base contract

- Base path: `/api/v1`.
- JSON media type: `application/json`.
- Pagination: cursor-based; responses include `items`, `next_cursor`, and
  `has_more`.
- Time: UTC ISO-8601.
- IDs: UUID strings.
- Locale: `en` or `lg`.
- Authentication: bearer access token.
- Tenant context: derived from authenticated membership and enforced on the
  server. A caller-supplied organisation ID is never trusted by itself.
- Existing `/api/health` and prototype `/api/instructor/*` endpoints remain
  compatibility routes only until the v1 migration is complete.

## Common errors

| Status | Meaning |
|---|---|
| 400 | Request schema or field validation failed |
| 401 | Missing or invalid access token |
| 403 | Authenticated principal lacks the action or tenant scope |
| 404 | Resource does not exist or is outside the caller tenant |
| 409 | State transition or uniqueness conflict |
| 422 | Well-formed request cannot be processed semantically |
| 413 | Payload or file exceeds configured limit |
| 429 | Rate limit exceeded |
| 500 | Internal server failure with non-sensitive error ID |

Error shape:

```json
{
  "error": {
    "code": "RESOURCE_NOT_FOUND",
    "message": "Resource not found.",
    "request_id": "uuid",
    "fields": []
  }
}
```

## Roles

| Role | Scope |
|---|---|
| `platform_admin` | Platform-wide administration |
| `organisation_admin` | Full management inside one organisation |
| `programme_manager` | Programme and cohort operations inside an organisation |
| `instructor` | Assigned cohorts and published/draft content allowed by policy |
| `learner` | Enrolled courses and own progress/attempt/certificate records |
| `reviewer` | Assigned content/assessment review only |
| `public` | Public catalogue and certificate verification only |

## Endpoint catalog

### Authentication

| Method | Path | Purpose | Role | Public |
|---|---|---|---|---|
| POST | `/api/v1/auth/sessions` | Start OIDC/session exchange | public | Yes |
| POST | `/api/v1/auth/sessions/refresh` | Rotate refresh session | public | Yes |
| DELETE | `/api/v1/auth/sessions/current` | Revoke current session | authenticated | No |
| POST | `/api/v1/auth/password-reset/request` | Request reset email | public | Yes |
| POST | `/api/v1/auth/password-reset/confirm` | Complete password reset | public | Yes |
| POST | `/api/v1/auth/email-verification/confirm` | Verify email | public | Yes |

### Users and memberships

| Method | Path | Purpose | Role | Tenant |
|---|---|---|---|---|
| GET/PATCH | `/api/v1/users/me` | Read/update own profile | authenticated | own data |
| GET | `/api/v1/users` | Search platform users | platform_admin | global |
| POST | `/api/v1/memberships` | Invite or create membership | organisation_admin | organisation |
| PATCH | `/api/v1/memberships/{id}` | Change member role/status | organisation_admin | organisation |
| DELETE | `/api/v1/memberships/{id}` | Revoke membership | organisation_admin | organisation |

### Organisations and programmes

| Method | Path | Purpose | Role |
|---|---|---|---|
| POST/PATCH | `/api/v1/organisations` | Create/update organisation | platform_admin / organisation_admin |
| GET | `/api/v1/organisations/{id}` | Read organisation | member or public allowed fields |
| POST/PATCH | `/api/v1/programmes` | Create/update programme | organisation_admin or programme_manager |
| GET | `/api/v1/programmes/{id}` | Read permitted programme | member/learner |
| POST/DELETE | `/api/v1/programmes/{id}/courses/{courseId}` | Add/remove course | programme_manager |

### Courses, modules, and lessons

| Method | Path | Purpose | Role |
|---|---|---|---|
| GET | `/api/v1/courses` | List visible courses | public/learner |
| POST/PATCH | `/api/v1/courses` | Create/update course or draft version | organisation_admin/instructor |
| GET | `/api/v1/courses/{id}` | Read visible course | public/member |
| POST/PATCH | `/api/v1/modules` | Manage module structure | instructor/organisation_admin |
| POST/PATCH | `/api/v1/lessons` | Manage lesson draft | instructor/organisation_admin |
| POST | `/api/v1/lessons/{id}/media/upload` | Request signed upload or upload multipart | instructor |
| GET | `/api/v1/lessons/{id}/media/{mediaId}` | Read signed media URL | enrollee/instructor/reviewer |
| GET | `/api/v1/lessons/{id}/translations/{language}` | Read approved translation | permitted member |

### AI and content review

| Method | Path | Purpose | Role |
|---|---|---|---|
| POST | `/api/v1/ai-jobs` | Create lesson-generation job | instructor |
| GET | `/api/v1/ai-jobs/{id}` | Read status/progress | instructor |
| POST | `/api/v1/ai-jobs/{id}/retry` | Retry failed stage | instructor |
| POST | `/api/v1/ai-jobs/{id}/cancel` | Cancel pending job | instructor |
| POST | `/api/v1/content-reviews` | Submit or assign review | instructor/reviewer |
| PATCH | `/api/v1/content-reviews/{id}/decision` | Approve/reject/request changes | reviewer |
| GET | `/api/v1/content-reviews/{id}/history` | Read review timeline | reviewer/organisation_admin |
| POST | `/api/v1/lessons/{id}/publish` | Publish approved version | organisation_admin/reviewer |

### Cohorts and enrolments

| Method | Path | Purpose | Role |
|---|---|---|---|
| POST/PATCH | `/api/v1/cohorts` | Create/update cohort | programme_manager |
| POST/DELETE | `/api/v1/cohorts/{id}/instructors/{userId}` | Assign/remove instructor | organisation_admin/programme_manager |
| POST | `/api/v1/enrolments` | Enrol learner | programme_manager/organisation_admin |
| PATCH/DELETE | `/api/v1/enrolments/{id}` | Change/revoke enrolment | programme_manager |
| GET | `/api/v1/enrolments/me` | Read own enrolments | learner |

### Assessments and attempts

| Method | Path | Purpose | Role |
|---|---|---|---|
| POST/PATCH | `/api/v1/assessments` | Create/update assessment draft | instructor |
| POST | `/api/v1/assessments/{id}/publish` | Publish assessment version | organisation_admin |
| POST | `/api/v1/attempts` | Start attempt | learner |
| PUT | `/api/v1/attempts/{id}/responses` | Submit all or incremental responses | learner |
| POST | `/api/v1/attempts/{id}/submit` | Finalise attempt | learner |
| GET | `/api/v1/attempts/{id}/result` | Read own or permitted result | learner/instructor |
| POST | `/api/v1/practical-submissions` | Create practical submission | learner |
| PATCH | `/api/v1/practical-submissions/{id}/review` | Score practical work | instructor/reviewer |

### Progress, competencies, certificates, reports

| Method | Path | Purpose | Role |
|---|---|---|---|
| PUT | `/api/v1/progress/lessons/{id}` | Update lesson progress | learner |
| GET | `/api/v1/progress/me` | Read own progress | learner |
| GET | `/api/v1/progress/cohorts/{id}` | Read cohort progress | instructor/programme_manager |
| POST | `/api/v1/competencies/evidence` | Record verified evidence | learner/instructor |
| GET | `/api/v1/competencies/me` | Read own competency state | learner |
| POST | `/api/v1/certificates/issuances` | Issue approved certificate | organisation_admin |
| GET | `/api/v1/certificates/me` | Read own certificates | learner |
| GET | `/api/v1/certificates/{id}/verify` | Verify public certificate | public |
| POST | `/api/v1/certificates/{id}/revoke` | Revoke credential | organisation_admin/platform_admin |
| GET | `/api/v1/reports/{kind}` | Generate organisation/platform report | permitted role |

### Notifications and offline synchronisation

| Method | Path | Purpose | Role |
|---|---|---|---|
| GET/PATCH | `/api/v1/notifications` | Read/update notification state | authenticated |
| POST | `/api/v1/offline-sync/sessions` | Start sync and receive server cursor | learner |
| POST | `/api/v1/offline-sync/changes` | Upload versioned changes | learner |
| POST | `/api/v1/offline-sync/resolve` | Resolve explicit conflict | learner/instructor |

## Validation and state rules

- `title`: 1–200 characters.
- `description`: 0–2000 characters.
- Upload: multipart video or signed upload; file type and size validated
  before durable processing starts.
- AI job: only failed jobs may retry; completed, cancelling, and cancelled
  jobs reject retry.
- Publication: only approved content with complete required translations may
  publish.
- Assessment submission: answers must be valid for the exact published
  assessment version; response edits stop at submission.
- Enrolment: organisation, cohort, course, and learner scope must agree.
- Progress: monotonic lesson progress is `0 <= value <= 100`; regressions
  require an explicit reset or reset audit rule.
- Certificate issuance: learner must satisfy the course or competency policy.
- Offline sync: every change carries client ID and base revision; conflicts
  are never silently overwritten.

## Tenant restrictions

Every organisation-scoped endpoint:

1. requires an authenticated organisation membership;
2. derives allowed organisation IDs from membership and role;
3. requires a matching organisation or a signed global content relationship;
4. denies cross-organisation IDs with 404 or 403 rather than leaking existence;
5. applies PostgreSQL tenant predicates in repository/service queries;
6. writes `organisation_id`, actor, request ID, and result to audit logs.

An organisation-specific platform-admin action is permitted only with the
`platform_admin` role and is separately audited.
