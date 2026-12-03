# EdTech LMS Functional Architecture

## Deployment shape

EdTech uses a modular monolith for the first production LMS implementation.
The React application remains the presentation layer. A versioned HTTP API owns
identity, tenant boundaries, business rules, media, jobs, and audit data.
Independent service extraction is deferred until domain volume or scaling
requirements justify operational complexity.

```mermaid
flowchart LR
  Browser[React PWA]
  APIGW[API module / load balancer]
  Identity[OIDC identity provider]
  Identity --> APIGW
  Browser --> APIGW
  APIGW --> IAM[Identity and membership]
  APIGW --> Learning[Learning and enrolment]
  APIGW --> Content[Content and review]
  APIGW --> AI[AI job orchestration]
  APIGW --> Assessment[Assessment and progress]
  APIGW --> Certificate[Certificate and reporting]
  IAM --> PG[(PostgreSQL)]
  Learning --> PG
  Content --> PG
  AI --> PG
  Assessment --> PG
  Certificate --> PG
  AI --> Queue[(Durable job queue)]
  Queue --> Worker[Processing worker]
  Worker --> Media[(Object media storage)]
  Worker --> Transcribe[Whisper]
  Worker --> Providers[Gemini / translation provider]
  Worker --> PG
  Notification[Notification dispatcher] --> PG
  Notification --> Email[Email provider]
```

## Domain responsibilities

| Domain | Responsibility | Does not own |
|---|---|---|
| Identity and authentication | OIDC exchange, sessions, profile, reset/verification | Organisation policies |
| Organisation and membership | Organisation records, memberships, invitations, settings | Course content |
| Roles and permissions | Role mapping and atomic authorization | Resource tenant predicates |
| Programme management | Programme composition and lifecycle | Course authoring |
| Course and content management | Courses, versions, modules, lessons, media | Learner progress |
| Translation and review | Translations, review assignment, decisions, publication | Assessment scoring |
| AI lesson generation | Video job state, providers, retries, generation versions | Published content authority |
| Video and media | Signed upload, storage keys, streaming access | Content editing |
| Cohort management | Cohort and instructor assignments | Programmes and organisation membership |
| Learner enrolment | Scope-valid learner enrollment | Course authoring |
| Learning delivery | Lesson availability and learner experience | Academic result calculation |
| Assessment management | Questions, versions, attempts, practical work | Competency framework |
| Competency evaluation | Evidence, competency levels, role of reviewer | Certificate issuance policy |
| Learning progress | Activity, lesson/course progress | Organisation analytics |
| Certificates | Templates, issuance, verification, revocation | Progress source facts |
| Reporting and analytics | Scoped aggregation and exports | Mutating operational records |
| Offline synchronisation | Cursor, changes, conflicts | Independent truth outside the server |
| Notifications | Notification intents and delivery state | Provider-specific message storage |
| Audit and compliance | Append-only security and administration evidence | Normal application telemetry |

## Module boundaries

The Express application is split into `auth`, `users`, `organisations`,
`programmes`, `cohorts`, `courses`, `lessons`, `ai`, `reviews`, `enrolments`,
`assessments`, `progress`, `competencies`, `certificates`, `reports`,
`notifications`, and `offline-sync` modules. Shared infrastructure provides
PostgreSQL, object storage, job queue, provider adapters, logging, and audit.

Dependencies point inward toward application services and repositories.
Modules may publish domain events for notification/audit/workflow use, but
must not reach directly into sibling database tables or SDK implementations.

## Tenant model

The tenant boundary is organisation membership. The server derives allowed
organisation scopes from the authenticated subject for every request. Platform
role, organisation role, and resource ownership are separate authorization
dimensions.

Rules:

- global platform content may be viewed according to its publication and
  licensing policy;
- organisation content belongs to exactly one organisation;
- shared courses have an explicit license or assignment relationship;
- user and membership data never cross organisation boundaries without an
  authorised platform or compliance action;
- every mutation includes organisation context and actor audit fields;
- frontend route guards improve experience but never define authorization.

## PostgreSQL tenant approach

Tenant values are application-derived and added to repository transaction
contexts. Row-Level Security is deferred until connection identity and pooled
transaction/session context are proven. The initial implementation uses
service-role repositories with explicit organisation predicates and constraint
validation. RLS may be enabled later when every pool connection can set a
verified tenant context and privileged maintenance uses an audited session.
