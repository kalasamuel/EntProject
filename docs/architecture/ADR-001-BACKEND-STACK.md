# ADR-001: Backend Stack

## Status

Accepted for Phase 13 planning.

## Context

The existing backend is Node.js with Express 5, CommonJS/ESM JavaScript,
better-sqlite3, Multer, Node fetch, and Node test. The frontend is React/Vite.
The production LMS needs modular domains, migrations, queue integration,
authentication, and maintainable API contracts.

## Decision

Keep Node.js and Express 5 as the production backend and structure it as a
modular monolith. Add explicit application, service, repository, transport,
and provider boundaries. Migrate implementation modules to TypeScript before
or alongside database implementation if type infrastructure can be introduced
without blocking the migration.

## Alternatives

1. NestJS with the same Node/PostgreSQL stack: stronger framework structure,
   but a higher rewrite cost for the Phase 12 baseline.
2. Java/Spring: suitable for institutional systems but introduces a second
   ecosystem and a costly current-code rewrite.
3. Microservices: inappropriate for the initial team scale and adds network,
   deployment, and data consistency cost before domain boundaries are proven.

## Consequences

- Existing video and lesson code can migrate incrementally.
- Express middleware must add explicit authorization, tenant, validation,
  audit, and request-ID infrastructure.
- TypeScript or strict validation is required for long-term safety.
- Module extraction remains possible without a first-release rewrite.
