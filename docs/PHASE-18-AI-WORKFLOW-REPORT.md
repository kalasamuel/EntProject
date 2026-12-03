# Phase 18 — AI Lesson Generation and Human Review

## 1. Implementation summary

Phase 18 completes the existing Whisper/Gemini pipeline without replacing it.
AI processing now stops at a pending-human-review editorial state. Publication
requires separate English and Luganda approvals.

## 2. Processing states

- queued
- uploading
- transcribing
- generating
- translating
- validating
- processing_complete
- failed

Processing state is persisted in `processing_jobs` and `lessons`. It is separate
from editorial state.

## 3. Editorial states

- draft
- pending_educational_review
- pending_language_review
- changes_requested
- approved
- rejected
- published
- unpublished

Publication is denied until:

- English educational review is approved.
- Luganda language review is approved.
- A platform or organisation publisher authorizes publication.

## 4. Upload validation

Instructor uploads validate:

- configured byte limit;
- MP4, MOV, or WebM extension;
- video MIME type;
- MP4/MOV `ftyp` or WebM EBML file signature;
- generated server filenames;
- instructor role and CSRF session.

## 5. AI generation and provenance

Gemini generation receives transcript, course/module context, learning
objectives, learner level, technical-vocabulary constraints, and desired
lesson structure. Prompts explicitly treat transcript text as untrusted source
material.

Completed versions preserve bilingual content, transcript/subtitle provenance,
generation time/source, and review decisions in lesson-version JSON and
database review records.

## 6. Review and publication APIs

- `GET /api/v1/lessons`
- `GET /api/v1/lessons/:lessonId/reviews`
- `POST /api/v1/lessons/:lessonId/reviews`
- `POST /api/v1/lessons/:lessonId/publish`
- `GET /api/v1/ai-jobs/:lessonId`

## 7. Future visual understanding

Representative frame extraction and visual analysis remain future capabilities.
They are not dependencies of the transcript-first English-to-Luganda workflow.

## 8. Verification

| Check | Result |
|---|---|
| Migration 005 applied | PASS |
| AI review gate test | PASS |
| Upload signature validation | PASS |
| Backend suite | PASS: 27/27 |
| PostgreSQL suite | PASS: 3/3 |
| React unit tests | PASS: 9/9 |
| React production build | PASS |

STOP. Phase 18 is complete and awaiting explicit approval.
