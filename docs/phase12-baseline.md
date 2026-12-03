# Phase 12 Baseline Summary

## Module scope

| Module | Decision | Reason |
|---|---|---|
| `backend` | in-scope | Directly owns SQLite, upload storage, the job queue, transcription, translation, and lesson-generation boundaries. |
| `react-app` | in-scope | Directly owns the 35-route browser surface and consumes the backend API. |

## Entry-point inventory

- Backend: 10 HTTP/streaming entry points in `backend/src/app.js`.
- React: 35 legacy routes, the API learner and instructor consumers, language controls, catalogue/interactions, and the 105-capture viewport matrix.

## Existing test inventory

- React Vitest: 3 files and 9 passing tests.
- React Playwright: 12 passing suites covering routes, language, interactions,
  links, quality, evidence, logo, and visual regression.
- Backend Node test: 20 passing tests covering app access, database migration,
  queue behavior, lesson content, pipelines, providers, and job retries.
- Existing test convention: Node `node:test` with temporary SQLite databases;
  Vitest/jsdom for React components; Playwright Test for browser/e2e tests.

## Test-case counts

| Module | Existing-covered | New |
|---|---:|---:|
| backend | 10 entry points | 4 focused cases |
| react-app | 6 entry points | 4 focused cases |

## Frozen testdata

- `backend/test/test-cases/testdata/inputs/lesson-upload.mp4`
- `backend/test/test-cases/testdata/inputs/luganda-edit.json`
- `backend/test/test-cases/testdata/inputs/provider-failure.json`
- `backend/test/test-cases/testdata/expectations/luganda-edit.json`
- `react-app/e2e/test-cases/testdata/inputs/legacy-routes.json`
- `react-app/e2e/test-cases/testdata/inputs/viewport-matrix.json`
- `react-app/e2e/test-cases/testdata/inputs/language-values.json`

## Infra decisions

Integration environment: `mock`.

- SQLite, upload storage, transcription, Gemini, Google Translate, backend HTTP,
  browser runtime, and external assets are marked `mock` or locally isolated.
- `infra/` is absent, so the infra snapshot is `infra-missing`.

## Freeze validation

The required-field checklist passed for backend and React specs. The complete
baseline folders are frozen:

- `backend/test/test-cases/`
- `react-app/e2e/test-cases/`
