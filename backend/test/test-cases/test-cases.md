# Test Cases

## Metadata

| Field | Value |
|-------|-------|
| Project | EdTech |
| Module | backend |
| Migration Scope | Preserve the current Express and SQLite AI lesson workflow during later LMS implementation |
| Created At | 2026-12-03 |
| Status | baseline (frozen) |
| Testing Conventions | Node.js `node:test`, `assert/strict`, isolated temporary SQLite databases and upload directories, mocked queues/providers |

## Existing Test Coverage

| Entry Point | Existing Test (FQ name) | Categories Covered |
|---|---|---|
| `POST /api/instructor/lessons` | `backend/test/app.test.js#protects instructor endpoints and queues valid uploads without exposing paths` | happy-path, failure |
| `GET /api/instructor/lessons` | `backend/test/app.test.js#protects instructor endpoints` | happy-path, failure |
| `GET /api/instructor/lessons/:id` | `backend/test/app.test.js#supports editing and unpublishing a completed lesson` | happy-path, failure |
| `PATCH /api/instructor/lessons/:id` | `backend/test/app.test.js#supports editing and unpublishing a completed lesson` | happy-path, boundary |
| `POST /api/instructor/lessons/:id/retry` | `backend/test/pipeline.test.js#retries failed lesson generation without transcribing the video again` | happy-path, failure |
| `POST /api/instructor/lessons/:id/regenerate` | `backend/test/pipeline.test.js#retries translation from saved English content` | happy-path, special-input |
| `GET /api/learner/lessons` | `backend/test/app.test.js#learner lesson listing` | happy-path, boundary |
| `GET /api/learner/lessons/:id` | `backend/test/app.test.js#does not expose unpublished lessons to learners` | happy-path, failure |
| `GET /api/learner/lessons/:id/video` | `backend/test/app.test.js#streams published lesson video` | happy-path, failure |
| `GET /api/learner/lessons/:id/subtitles/:language.vtt` | `backend/test/app.test.js#serves lesson subtitles` | happy-path, failure |

## Entry-Point Inventory

| Entry Point | Type | Source (file:symbol) | Covered by |
|---|---|---|---|
| `POST /api/instructor/lessons` | HTTP | `backend/src/app.js:createApp` | existing + TC-BACKEND-001 |
| `GET /api/instructor/lessons` | HTTP | `backend/src/app.js:createApp` | existing |
| `GET /api/instructor/lessons/:id` | HTTP | `backend/src/app.js:createApp` | existing |
| `PATCH /api/instructor/lessons/:id` | HTTP | `backend/src/app.js:createApp` | existing |
| `POST /api/instructor/lessons/:id/retry` | HTTP | `backend/src/app.js:createApp` | existing |
| `POST /api/instructor/lessons/:id/regenerate` | HTTP | `backend/src/app.js:createApp` | existing |
| `GET /api/learner/lessons` | HTTP | `backend/src/app.js:createApp` | existing |
| `GET /api/learner/lessons/:id` | HTTP | `backend/src/app.js:createApp` | existing |
| `GET /api/learner/lessons/:id/video` | Streaming | `backend/src/app.js:createApp` | existing |
| `GET /api/learner/lessons/:id/subtitles/:language.vtt` | HTTP | `backend/src/app.js:createApp` | existing |

## Test Cases

### TC-BACKEND-001 — Valid instructor upload — happy-path

| Field | Value |
|-------|-------|
| ID | TC-BACKEND-001 |
| Category | happy-path |
| Entry Point Type | HTTP |
| Entry Point | `POST /api/instructor/lessons` |
| Description | A valid authenticated multipart upload creates one queued lesson and does not expose an internal video path. |

**Trigger**

Send `Authorization: Bearer <configured-instructor-token>` and a multipart body containing `title=Digital safety` and the file payload in `testdata/inputs/lesson-upload.mp4`.

**Preconditions**

- The configured instructor token is a 24-character or longer non-placeholder value.
- The database has no lesson with id `queued-lesson`.
- The data upload directory exists.

**Expected Response**

HTTP 202 with JSON status `queued`; body fields include lesson `id`, `title=Digital safety`, and `status=queued`; no `video_path` field is present.

**Resource Verification**

- Exactly one row exists in `lessons` with title `Digital safety` and status `queued`.
- Exactly one file exists in the configured upload directory for the lesson.

**Negative Verification**

- No lesson row is created with status `published`.
- The response body contains no absolute or relative server file path.

**Data References**

- `testdata/inputs/lesson-upload.mp4`

### TC-BACKEND-002 — Missing upload file — boundary

| Field | Value |
|-------|-------|
| ID | TC-BACKEND-002 |
| Category | boundary |
| Entry Point Type | HTTP |
| Entry Point | `POST /api/instructor/lessons` |
| Description | An authenticated upload with no video file is rejected without creating state. |

**Trigger**

Send `Authorization: Bearer <configured-instructor-token>` and a multipart body containing only `title=Digital safety`.

**Preconditions**

- The configured instructor token is valid.
- The lesson database is empty.

**Expected Response**

HTTP 400 with an exact validation error body from the upload validator.

**Resource Verification**

- Zero rows exist in `lessons`.
- Zero files exist in the upload directory.

**Negative Verification**

- No job is enqueued.
- No new upload file is written.

**Data References**

- None.

### TC-BACKEND-003 — Luganda text containing reserved characters — special-input

| Field | Value |
|-------|-------|
| ID | TC-BACKEND-003 |
| Category | special-input |
| Entry Point Type | HTTP |
| Entry Point | `PATCH /api/instructor/lessons/:id` |
| Description | Reserved characters in Luganda content are preserved while quiz answer indices remain unchanged. |

**Trigger**

PATCH an existing completed lesson with the content in `testdata/inputs/luganda-edit.json`.

**Preconditions**

- One lesson exists with id `luganda-special`, status `completed`.
- The lesson already has four English quiz options and one Luganda translation.

**Expected Response**

HTTP 200; the Luganda title and section text exactly equal `testdata/expectations/luganda-edit.json`.

**Resource Verification**

- The `lessons` row `luganda-special` contains the exact Luganda strings.
- Its quiz `correctAnswerIndex` remains `1`.

**Negative Verification**

- No additional lesson row is created.
- No quiz option is reordered.

**Data References**

- `testdata/inputs/luganda-edit.json`
- `testdata/expectations/luganda-edit.json`

### TC-BACKEND-004 — Provider failure marks lesson failed — failure

| Field | Value |
|-------|-------|
| ID | TC-BACKEND-004 |
| Category | failure |
| Entry Point Type | HTTP |
| Entry Point | `POST /api/instructor/lessons/:id/retry` |
| Description | A retry that fails in lesson generation does not publish or expose partial content. |

**Trigger**

POST retry for lesson id `provider-failure` while the generation provider returns a simulated provider error.

**Preconditions**

- One lesson exists with id `provider-failure`, status `failed`.
- Saved transcript content exists for the lesson.
- Gemini provider is mocked to return an error.

**Expected Response**

HTTP 200 with lesson status `queued` or `processing` immediately after retry queueing; no partial lesson content is returned.

**Resource Verification**

- The lesson row `provider-failure` eventually has status `failed` and a non-empty error field.
- No published English or Luganda content exists for the lesson.

**Negative Verification**

- The learner API does not return the failed lesson.
- No subtitle object is created for `provider-failure`.
- No published lesson row is created.

**Data References**

- `testdata/inputs/provider-failure.json`

## Required Field Checklist (Freeze Gate)

- [x] IDs unique and formatted `TC-BACKEND-NNN`.
- [x] Categories use only the four allowed values.
- [x] Entry Point Type labels match the catalog.
- [x] Entry points are exact HTTP or streaming identifiers.
- [x] Triggers state method, headers, and payload references.
- [x] Preconditions enumerate application and resource state.
- [x] Expected responses state exact status or result shape.
- [x] Resource verification names exact resources and field-level state.
- [x] Failure negative verification names prohibited outcomes.
- [x] All data references are created below.

## Coverage Gate

- [x] Existing tests or new cases provide happy-path and failure coverage for entry points.
- [x] Backend happy, boundary, special-input, and failure buckets are represented.
