# Phase 24 — Notifications and Communication

## 1. Implementation summary

Phase 24 adds persisted in-app notifications, read/unread state, notification
preferences, destination links, delivery attempts, and de-duplicated delivery
records.

## 2. Notification channels

- In-app: persisted and shown in authenticated role headers.
- Email: uses the existing local or SMTP adapter.
- SMS: explicitly deferred to a later provider integration.

No email success is claimed unless the configured adapter reports success.
Missing adapter configuration produces an explicit failed delivery.

## 3. API additions

- `GET /api/v1/notifications`
- `PATCH /api/v1/notifications/:notificationId/read`
- `POST /api/v1/notifications/read-all`
- `POST /api/v1/notifications`
- `GET/PUT /api/v1/notification-preferences`

## 4. Delivery and authorization

Only instructors, organisation administrators, and platform administrators
may create notifications. Recipients are looked up by authenticated ID.
De-duplicate keys prevent repeated delivery.

## 5. Frontend integration

Learner, instructor, organisation, and admin headers show an unread notification
bell and expandable notification list.

## 6. Verification

| Check | Result |
|---|---|
| Notification migration applied | PASS |
| Notification create/list/read/dedupe test | PASS |
| Preference persistence | PASS |
| Email adapter honesty | PASS |
| Backend suite | PASS: 30/30 |
| React suite | PASS: 9/9 |
| React build | PASS |
| npm audit | PASS: 0 vulnerabilities |

STOP. Phase 24 is complete and awaiting explicit approval.
