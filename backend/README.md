# EdTech local backend

This development backend accepts instructor video uploads, stores lesson/job
data in SQLite, transcribes English audio with local `faster-whisper`, and asks
Gemini to generate structured English lesson content, timestamped video
sections, and a quiz. Luganda is translated with Gemini. Sunbird translates
the objectives and every generated lesson section for each other selected
language; the remaining lesson fields and transcript stay in English.
Configure `SUNBIRD_AI_TRANSLATION` to use Sunbird AI for Acholi, Ateso,
Runyankole, Lusoga, and Lugbara. Lessons are published only after processing
succeeds and reviewers approve the English and selected-language versions.

The backend console logs lesson-job and pipeline stage events, including the
selected providers/models, stage durations, and translation language. Logs
exclude transcript text, media paths, API keys, and full provider response
bodies. Provider HTTP errors include only bounded, sanitized error code/status
and message fields.
English transcripts and generated lessons are checkpointed so translation
retries can resume without repeating transcription or generation.
Sunbird translates each objective first, followed by every generated section's
heading and content in separate plain-text requests, without markers. It waits
at least 10 seconds between requests. Completed Sunbird fields are checkpointed;
if a request fails, retry resumes from the first field that is not already
checkpointed. Luganda and its transcript are translated in full with Gemini.

This README describes local development, not a production deployment. Local
development defaults to local-disk media storage and a single-process job
queue. Production is configured to use private Azure Blob Storage; deployment
requirements and unverified cloud checks are documented in
[`docs/DEPLOYMENT.md`](../docs/DEPLOYMENT.md). Do not expose a local development
server to the internet or use real learner personal data.

## Database

`npm run dev` uses the SQLite file at `DATA_DIR/edtech.sqlite`, even when
`DATABASE_URL` is set in `.env`. Use `npm run dev:neon` to load `.env` and run
the local backend against the PostgreSQL database named by `DATABASE_URL`.
`npm start` also uses PostgreSQL when `DATABASE_URL` is set, and SQLite when
it is empty. Both databases run the same API and features.

Migrations run automatically when the server starts. The PostgreSQL files are
in `migrations/` and the SQLite versions with the same names are in
`migrations/sqlite/`. When you add a migration, add both files; a test checks
that the two schemas have the same tables and columns. `npm run db:migrate`
runs the PostgreSQL migrations without starting the server.

## Setup

1. Copy `.env.example` to `.env`.
2. Set `DATABASE_URL` for PostgreSQL when using `npm start` or `npm run dev:neon`.
   `npm run dev` uses SQLite for local testing.
3. Set `GEMINI_API_KEY` for lesson generation. Optionally set `GEMINI_MODEL`
   to select a Gemini model (the default is `gemini-3.5-flash-lite`). Luganda
   translation uses Gemini; set `SUNBIRD_AI_TRANSLATION` to enable Sunbird for
   the other local-language choices in the instructor lesson upload form. Keep
   all keys on the backend; never put them in the React app or commit `.env`.
4. Local email simulation is available only outside production. For production,
   configure `EMAIL_DELIVERY_MODE=smtp` and the `SMTP_EMAIL_*` values; the
   application refuses to start with local delivery in production.
5. Install Node dependencies with `npm install`.
6. Install Python dependencies with `python -m pip install -r requirements.txt`.
7. Run `npm run dev`.
8. Optionally run `npm run seed:content` to add the written lessons and draft
   assessments for the five platform courses. See `content/README.md`.

The Whisper model is downloaded by `faster-whisper` on first use. Local
transcription avoids a per-minute API charge but still uses the host's CPU,
memory, and disk. Set `DATA_DIR` to a private writable directory with enough
space for uploaded videos and, when used, the SQLite database. `MAX_PROCESSING_CHARS`
limits the combined transcript/translation input per lesson; it does not cap
Gemini usage, quotas, or spending. Configure provider limits and billing alerts.

The Gemini unpaid tier may use prompts and responses to improve Google's
products and may be reviewed by people. Use only public or synthetic test
videos, with permission, and no personal or confidential content.

## API

Every request is authenticated with the session cookie set by
`POST /api/v1/auth/sessions`. Requests that change data must also send the
`X-CSRF-Token` header with the value of the `edtech_csrf` cookie.

Organisations and invitations:

- `GET /api/v1/plans`: the available plans, their yearly price and limits.
  The plans follow the business plan's institution packages. Small is priced
  at UGX 10,000 per learner a year, Medium gives a volume discount. The limits
  are a proposal for the team to confirm; change them in a new migration.

  | Plan | Price | Instructors | Learners | Classes |
  | --- | --- | --- | --- | --- |
  | Free trial | Free | 2 | 30 | 2 |
  | Small | UGX 1,000,000 a year | 5 | 100 | no limit |
  | Medium | UGX 2,500,000 a year | 15 | 300 | no limit |
  | Large | UGX 5,000,000 a year | no limit | no limit | no limit |

  The older Standard and Premium plans are retired; their subscriptions moved
  to Medium and Large.
- `POST /api/v1/auth/register-organisation`: create an organisation, its
  administrator account and its plan, then sign in.
- `GET` and `PUT /api/v1/organisations/:id/subscription`: the current plan,
  seat usage, and plan changes. A plan smaller than current usage is refused.
- `POST /api/v1/organisations/:id/invitations`: invite instructors by email.
  Each result includes an `inviteUrl` that can be copied.
- `GET /api/v1/organisations/:id/invitations`, `POST .../:invitationId/resend`
  and `DELETE .../:invitationId`: list, resend and revoke invitations.
- `GET /api/v1/invitations/:token`: preview an invitation.
- `POST /api/v1/memberships/invitations/accept`: accept an invitation, creating
  the account if needed.
- `GET /api/v1/auth/session`: the signed-in user and their organisations.

Instructor lessons:

- `GET /api/instructor/modules`: the modules you can upload to. Each
  organisation always has a "Class lessons" module.
- `POST /api/instructor/lessons`: multipart upload: `video`, `title`,
  `moduleId`, one or more `targetLanguages` (`lg`, `ach`, `teo`, `nyn`, `xog`,
  or `lgg`), and an optional `description`; returns `202` with the queued
  lesson. Luganda (`lg`) is the default for older clients. The description is
  passed to the AI as context.
- `GET /api/instructor/lessons`: list the lessons in your organisations.
- `GET /api/instructor/lessons/:id`: retrieve the lesson, transcript, and
  generated language versions, including stage progress and its message.
- `PATCH /api/instructor/lessons/:id`: save edits to the title, description or
  generated content as a new draft.
- `POST /api/instructor/lessons/:id/submit`: send the latest version for
  organisation review. Lessons carry a `review` object with its state.
- `GET /api/instructor/lessons/:id/results`: learners' best quiz scores.
- `POST /api/instructor/lessons/:id/translate-field`: translate one untranslated
  section heading or body into a selected local language while editing. Save
  the lesson draft to keep the returned translation.
- `POST /api/instructor/lessons/:id/retry`: retry a failed processing job from
  its failed stage. Successful English transcription and lesson generation
  stages are saved and reused.
- `POST /api/instructor/lessons/:id/regenerate`: add timestamps to a published
  lesson that predates timed sections, reusing its saved transcript.

Lesson review (organisation admins, and platform admins):

- `GET /api/v1/organisations/:id/lessons/review`: lessons waiting for review
  with both language versions, and the published lessons.
- `GET /api/v1/platform/lessons/review`: the same queue for the platform
  courses. Platform admins only; only they review and publish those lessons.
- `POST /api/v1/lessons/:id/reviews`: `reviewType` `educational` approves the
  English version and `language` approves all selected local-language
  translations; `decision` is
  `approved`, `changes_requested` or `rejected`, with optional `comments`.
- `POST /api/v1/lessons/:id/publish` once English and selected-language
  translations are approved, and
  `POST /api/v1/lessons/:id/unpublish`.

Classes:

- `GET` and `POST /api/v1/classes`, `GET` and `PATCH /api/v1/classes/:id`.
- `POST /api/v1/classes/:id/students`: add students by email. Students without
  an account get an invitation link.
- `PUT` and `DELETE /api/v1/classes/:id/lessons/:lessonId`: assign or remove a
  lesson. Instructors can assign their organisation's lessons and published
  platform lessons.
- `GET /api/instructor/library`: published platform lessons that instructors
  can assign to their classes.
- `GET /api/v1/classes/:id/results`: quiz results for the class.
- `GET /api/v1/classes/:id/students/:learnerId`: one student's best score on
  each lesson in the class.

Dashboards (read only):

- `GET /api/v1/admin/summary`, `/api/v1/admin/organisations`,
  `/api/v1/admin/users` (`?role=`, `limit`, `offset`) and
  `/api/v1/admin/certificates`: platform counts and registers. Platform admins
  only.
- `GET /api/v1/organisations/:id/members`: members with their classes and how
  many assigned lessons they have taken a quiz on.
- `GET /api/v1/organisations/:id/certificates`: certificates the organisation
  issued. Organisation admins only.

Learners:

- `GET /api/learner/lessons`: published lessons assigned to the learner's
  classes, with their best score.
- `GET /api/learner/lessons/:id`: lesson content. Quiz answers are not sent.
  A learner opens a lesson through their organisation: a class it is assigned
  to, or an active enrolment in its course. This holds for platform lessons
  too.
- `PUT /api/v1/learner/progress/lessons/:id`: lesson progress. The course is
  complete once every published lesson in it is complete; until then its
  progress is the share of those lessons finished.
- `POST /api/learner/lessons/:id/quiz-attempts`: submit answers. The server
  scores and saves the attempt and returns per-question feedback.
- `GET /api/learner/lessons/:id/video` and
  `GET /api/learner/lessons/:id/subtitles/:language.vtt`: video and WebVTT
  subtitles for the generated language versions. Video access is checked against lesson assignment
  before private media is streamed; `?signed=1` requests a short-lived Azure
  read URL.
- `DELETE /api/v1/lessons/:lessonId/media/:mediaId`: organisation
  administrators can delete non-source lesson media for their organisation.
  Tenant ownership is checked and source lesson videos are protected.

The prototype assumes adult-only access while Gemini API is configured.

## Tests

Run `npm test` from this directory. Tests use provider fakes and do not require
API keys, Python packages, or network access. They run against SQLite, and
also against PostgreSQL when `TEST_DATABASE_URL` points to a dedicated
disposable test database. PostgreSQL tests create and drop isolated schemas;
never use a production database for `TEST_DATABASE_URL`.

```bash
TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:5432/edtech_test npm test
```

To make two live Sunbird requests for a synthetic Acholi lesson section (one
each for its heading and body), run `npm run test:sunbird`. The script reads
`SUNBIRD_AI_TRANSLATION` from this directory's `.env`, waits 10 seconds between
requests, does not print the key or translated text, and reports safe response
diagnostics. Live requests may count toward Sunbird usage or billing.
