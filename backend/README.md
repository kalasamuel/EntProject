# EdTech local backend

This development backend accepts instructor video uploads, stores lesson/job
data in SQLite, transcribes English audio with local `faster-whisper`, asks
Gemini to generate structured English lesson content, timestamped video
sections, and a quiz, translates the lesson and transcript to Luganda with
Gemini, and publishes only after every processing step succeeds. If
`GOOGLE_TRANSLATE_API_KEY` is configured, Google Cloud Translation is used
instead.

It is a local prototype, not a production deployment. It uses a shared
instructor bearer token, local disk storage, and a single-process job queue.
Do not expose it to the internet or use real learner personal data. Add proper
user authentication, object storage, and a durable job queue before deployment.

## Setup

1. Copy `.env.example` to `.env` and set a long random `INSTRUCTOR_API_TOKEN`.
2. Set `GEMINI_API_KEY` and a long random `INSTRUCTOR_API_TOKEN`. Gemini is
   used for both lesson generation and Luganda translation. Optionally set
   `GEMINI_MODEL` to select a Gemini model (the default is
   `gemini-3.5-flash-lite`), or set `GOOGLE_TRANSLATE_API_KEY` to use Google
   Cloud Translation instead. Keep all keys on the backend; never put them in
   the React app or commit `.env`.
3. Install Node dependencies with `npm install`.
4. Install Python dependencies with `python -m pip install -r requirements.txt`.
5. Run `npm run dev`.

The Whisper model is downloaded by `faster-whisper` on first use. Local
transcription avoids a per-minute API charge but still uses the host's CPU,
memory, and disk. Set `DATA_DIR` to a private writable directory with enough
space for uploaded videos and the SQLite database. `MAX_PROCESSING_CHARS`
limits the combined transcript/translation input per lesson; it does not cap
Gemini usage, quotas, or spending. Configure provider limits and billing alerts.

The Gemini unpaid tier may use prompts and responses to improve Google's
products and may be reviewed by people. Use only public or synthetic test
videos, with permission, and no personal or confidential content.

## API

All instructor endpoints require `Authorization: Bearer <INSTRUCTOR_API_TOKEN>`.

- `POST /api/instructor/lessons` — multipart upload: `video`, `title`,
  optional `description` and `courseId`; returns `202` with the queued lesson.
- `GET /api/instructor/lessons` — list lessons and processing status.
- `GET /api/instructor/lessons/:id` — retrieve the lesson, transcript, and
  generated language versions, including stage progress and its message.
- `PATCH /api/instructor/lessons/:id` — edit title, description, generated
  content, or set `status` to `unpublished` / `published`.
- `POST /api/instructor/lessons/:id/retry` — retry a failed processing job from
  its failed stage. Successful English transcription and lesson generation
  stages are saved and reused.
- `POST /api/instructor/lessons/:id/regenerate` — add timestamps to a published
  lesson that predates timed sections, reusing its saved transcript. This
  rebuilds generated lesson and translated content but does not transcribe
  the video again.
- `GET /api/learner/lessons` — list published lessons.
- `GET /api/learner/lessons/:id` — retrieve published lesson content.
- `GET /api/learner/lessons/:id/video` — stream its video when published.
- `GET /api/learner/lessons/:id/subtitles/:language.vtt` — fetch `en` or `lg`
  WebVTT subtitles.

The initial backend does not yet authenticate learner requests. Do not serve
private courses or deploy it publicly until learner authorization is added.
The prototype assumes adult-only access while Gemini API is configured.

## Tests

Run `npm test` from this directory. Tests use provider fakes and do not require
API keys, Python packages, or network access.
