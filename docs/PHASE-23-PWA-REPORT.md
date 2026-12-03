# Phase 23 — Offline-First PWA

## 1. Implementation summary

Phase 23 adds PWA installability, shell caching, IndexedDB offline storage,
pending activity synchronization, and conflict-safe server processing.

## 2. PWA foundation

- Web manifest at `react-app/public/manifest.webmanifest`.
- Install icon at `react-app/public/icons/icon.svg`.
- Native service worker at `react-app/public/sw.js`.
- Service worker registration in production builds.
- Network-first API responses with offline shell fallback.
- Cache-first static shell/assets with runtime caching.

## 3. Offline storage

IndexedDB database `edtech-offline` contains:

- downloaded lessons;
- pending synchronisation changes;
- synchronisation records.

Downloaded lessons are saved only after an authorised
`POST /api/v1/offline-content/download` response.

## 4. Synchronisation

`POST /api/v1/offline-sync/changes` accepts activity IDs and client/base
revision metadata. Lesson progress is written transactionally and duplicate
activity IDs do not create duplicate learning events.

Offline quiz attempts are stored in `offline_quiz_attempts` as provisional
pending validation. They do not automatically grant competency qualification.

## 5. Conflict behavior

Conflicts include missing lessons, revoked/updated content, invalid change
types, and unknown quiz records. The response reports per-activity status and
the server preserves sync history.

## 6. Shared-device support

IndexedDB can be cleared with `clearOfflineData()`. The PWA UI displays
online/offline status and automatic reconnect synchronization. Privileged
logout flows should call the cleanup utility.

## 7. Verification

| Check | Result |
|---|---|
| Migration 010 applied | PASS |
| Offline tables exist | PASS |
| Service worker/build assets | PASS |
| React tests | PASS: 9/9 |
| React production build | PASS |
| Backend suite | PASS: 29/29 |
| PostgreSQL suite | PASS: 3/3 |

STOP. Phase 23 is complete and awaiting explicit approval.
