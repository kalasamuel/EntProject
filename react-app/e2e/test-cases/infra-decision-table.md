# Infra Decision Table

## Metadata

| Field | Value |
|-------|-------|
| Project | EdTech |
| Module | react-app |
| Migration Scope | Preserve React route, interaction, localization, and visual behavior during later LMS implementation |
| Integration Test Environment | mock |
| Created At | 2026-12-03 |
| `infra/` Snapshot | infra-missing |
| Status | baseline (frozen) |

## Decision Table

| Dependency | Infra Match | Decision | Auth Method | Reason |
|---|---|---|---|---|
| Backend HTTP API (`127.0.0.1:3001`) | No | mock | n/a | Integration mode is mock; infra-missing, and cross-module API dependencies are isolated from React entry-point tests. |
| Chromium browser runtime | No | mock | n/a | Playwright supplies the local browser runtime; infra-missing and no external infrastructure is required. |
| Google Fonts / Font Awesome / Unsplash external assets | No | mock | n/a | Integration mode is mock; external assets are not migration resources and may be unavailable in verification. |
