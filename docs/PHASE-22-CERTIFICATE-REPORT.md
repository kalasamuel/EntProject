# Phase 22 — Certificate Generation and Verification

## 1. Implementation summary

Phase 22 adds certificate templates, evidence-backed issuance, public secure
verification, print-ready output, learner certificate listing, and
auditable revocation.

## 2. Database changes

Migration `009_certificates.sql` adds achievement type, template eligibility,
certificate evidence, issuer, applicable content version, secure certificate
number, print key, and status fields.

## 3. Eligibility

Completion certificates require course status `completed` or course progress
100%. Assessed-competency certificates currently require the same progress
baseline and must be paired with separately implemented competency evidence
before the production eligibility engine is extended.

## 4. Verification privacy

Public verification reveals:

- certificate number;
- issuer;
- course;
- achievement type;
- issue date;
- validity/revocation status.

It does not reveal learner email, assessment history, evidence snapshot, or
unrelated personal records.

## 5. Revocation

Revocation requires organisation or platform authority and a non-empty reason.
The issuance remains in history, verification reports revoked status, and
the revocation and audit records are preserved.

## 6. PDF and accreditation

The print endpoint currently returns a print-ready HTML certificate document,
not a binary PDF. It is suitable for browser Print as PDF. Certificates contain
an accreditation disclaimer and must not be presented as nationally accredited
qualifications.

## 7. Verification

| Check | Result |
|---|---|
| Migration 009 applied | PASS |
| Certificate issuance | PASS |
| Public verification | PASS |
| Private evidence excluded | PASS |
| Revocation status | PASS |
| Audit/revocation history | PASS |
| Backend suite | PASS: 29/29 |
| PostgreSQL suite | PASS: 3/3 |
| React suite | PASS: 9/9 |
| React build | PASS |

STOP. Phase 22 is complete and awaiting explicit approval.
