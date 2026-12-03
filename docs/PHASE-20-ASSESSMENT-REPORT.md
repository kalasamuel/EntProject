# Phase 20 — Assessments and Competency Evaluation

## 1. Implementation summary

Phase 20 adds versioned assessments, server-side scoring, persisted attempts,
configurable pass marks and limits, practical submissions, instructor
rubric review, and a server-calculated learner result.

## 2. Database changes

Migration `007_assessment_system.sql` adds assessment pass marks, attempt/time
limits, eligibility configuration, version metadata, question explanations,
learner responses, percentage/feedback results, practical status/rubrics,
and competency evidence references.

## 3. API additions

- Assessment create, list, detail, and publish.
- Start/resume assessment attempt.
- Save/submit learner responses.
- Server-side score and pass/fail result.
- Retrieve authorised attempt result.
- Submit practical evidence.
- Instructor practical rubric review.

## 4. Security

- Correct-answer flags remain server-side.
- Learner attempt detail omits correct flags and final explanations.
- Submission scoring uses database options and server rules.
- Attempts are learner-owned and must belong to the authenticated session.
- Historical attempts remain tied to their assessment version.

## 5. Frontend integration

The learner assessment page starts the first published assessment, displays
questions without correct-answer metadata, submits selected options, and
shows the server-calculated score and pass/fail result.

## 6. Verification

| Check | Result |
|---|---|
| Migration 007 applied | PASS |
| Assessment creation/publishing | PASS |
| Correct answers hidden from detail | PASS |
| Server scoring 100% pass | PASS |
| Persisted attempt result | PASS |
| Backend suite | PASS: 27/27 |
| PostgreSQL suite | PASS: 3/3 |
| React suite | PASS: 9/9 |
| React build | PASS |

STOP. Phase 20 is complete and awaiting explicit approval.
