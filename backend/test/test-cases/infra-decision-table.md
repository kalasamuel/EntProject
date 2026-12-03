# Infra Decision Table

## Metadata

| Field | Value |
|-------|-------|
| Project | EdTech |
| Module | backend |
| Migration Scope | Preserve the current Express and SQLite AI lesson workflow during later LMS implementation |
| Integration Test Environment | mock |
| Created At | 2026-12-03 |
| `infra/` Snapshot | infra-missing |
| Status | baseline (frozen) |

## Decision Table

| Dependency | Infra Match | Decision | Auth Method | Reason |
|---|---|---|---|---|
| SQLite database (`backend/data/lessons.sqlite`) | No | mock | n/a | Integration mode is mock; infra-missing, so SQLite is isolated with temporary databases. |
| Local upload storage (`backend/data/uploads`) | No | mock | n/a | Integration mode is mock; infra-missing, so temporary upload directories are used. |
| Faster-Whisper transcription process (`PYTHON_BIN`, `WHISPER_MODEL`) | No | mock | n/a | Integration mode is mock; the provider boundary is mocked and no external media is processed in ordinary tests. |
| Gemini lesson-generation API | No | mock | n/a | Integration mode is mock; no Gemini credentials or real API calls are used. |
| Gemini Luganda translation API | No | mock | n/a | Integration mode is mock; no Gemini credentials or real API calls are used. |
| Google Translate API (optional) | No | mock | n/a | Integration mode is mock; no Google Translate credentials or real API calls are used. |
