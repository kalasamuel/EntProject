# ADR-005: Authentication and Authorization

## Status

Accepted for Phase 13 planning.

## Context

The prototype uses a shared instructor bearer token injected by Vite. It does
not provide a user identity, logout, session revocation, password reset,
tenant membership, or role enforcement.

## Decision

Use an OIDC identity provider with short-lived bearer access tokens and
server-managed refresh sessions. Prefer Microsoft Entra External ID for Azure
deployment, but keep the application protocol independent of a specific SDK.

Authorization combines:

1. platform role;
2. organisation membership and organisation role;
3. resource ownership or assignment;
4. atomic permission.

The API verifies signature, issuer, audience, expiry, subject, revocation
session state, membership, and resource scope on every protected request.

## Alternatives

1. Local username/password implementation: more migration work and higher
   credential handling risk.
2. Shared API token: remains valid for internal automation only and is never a
   learner/instructor identity.
3. Client-side role filtering: explicitly rejected because it cannot protect
   the API.

## Consequences

- Session, reset, and verification tables remain required for server-side
  lifecycle and revocation.
- Frontend role information is a UX hint only.
- Cross-organisation endpoints must be protected in service/repository code.
- Automated and service integrations need a separate audience and account,
  not the prototype instructor token.
