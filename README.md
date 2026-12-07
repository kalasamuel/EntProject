# EdTech: Digital Skills in Local Languages

The project contains the original static HTML/CSS/JavaScript site and its
React migration. The original source remains preserved at the repository root
(`index.html`, `pages/`, and `assets/`); the React app is in [`react-app/`](./react-app/).

## Run the React app

Requires Node.js 22.12 or later.

```powershell
cd react-app
npm install
npm run dev
```

The development server serves the 35 legacy page routes, including direct
`.html` paths. The SPA supports English and Luganda language controls.

## Main flows

- An organisation signs up from the register page, picks a plan and invites
  instructors from its settings page. Each invitation has a link that can be
  copied and shared.
- An instructor uploads a video with a short description on the classes page.
  The backend transcribes it, writes lesson sections and a quiz, and translates
  everything into Luganda. The instructor picks the module, edits the result
  and submits it for review, creates classes, adds students by email and
  assigns lessons to classes.
- An organisation admin reviews submitted lessons on the organisation
  dashboard, approves the English and Luganda versions or asks for changes,
  and publishes them.
- A learner sees the lessons assigned to their classes, takes the quiz and gets
  a score from the server. The instructor sees the scores on the class page.
- Paid plans start once a platform admin records the payment on the
  Subscriptions page. Until then the organisation uses the Free trial limits.
  Platform admins can also give demo access to a paid plan for up to 90 days.

## Demo accounts

To show the platform to lecturers, add demo organisations with ready made
accounts, one for each plan:

```powershell
cd backend
npm run seed:content
$env:DEMO_PASSWORD="<at least 12 characters>"
npm run seed:demo
```

The script prints the accounts. Each organisation has an admin, a lecturer and
three students in a Digital Safety class. See the
[deployment guide](./docs/DEPLOYMENT.md#billing-and-demo-accounts) for billing
settings.

## Run the app

Set `GEMINI_API_KEY` in `backend/.env`; Gemini is used for both lesson
generation and Luganda translation. Set `DATABASE_URL` to use PostgreSQL, or
leave it empty to use SQLite. See [backend/README.md](./backend/README.md).
Then use separate terminals:

```powershell
cd backend
npm install
python -m pip install -r requirements.txt
npm run dev
```

```powershell
cd react-app
npm install
npm run dev
```

During local development, the Vite server proxies `/api` requests to the
backend. Sign in with an account to use the instructor and learner pages.

## Build and test

Run these commands from `react-app/`:

```powershell
npm test
npm run build
npm run test:e2e
npm run test:workflow
```

Vitest covers React component behavior. Playwright covers route and
interaction behavior, language controls, internal links/anchors, and the
desktop/tablet/mobile visual capture matrix. The visual capture is skipped
while `docs/visual-baselines/manifest.json` is missing.

`npm run test:workflow` starts the backend on a new SQLite database with the
course content seeded, then walks through the roles in the browser: a platform
admin publishes a lesson, an organisation signs up and invites an instructor,
the instructor creates a class and assigns the lesson, and a student opens it
and takes its quiz. Set `PLAYWRIGHT_CHROMIUM_PATH` to use a Chromium that is
already installed.

## Project documentation

- [Project progress and page approvals](./docs/PROJECT-PROGRESS.md)
- [Migration changelog](./docs/MIGRATION-CHANGELOG.md)
- [Source-to-React route map](./docs/ROUTE-MAP.md)
- [Page map](./docs/PAGE-MAP.md)
- [React conversion/component map](./docs/REACT-CONVERSION-MAP.md)
- [Component catalog](./docs/COMPONENT-CATALOG.md)
- [Functionality and demo limitations](./docs/FUNCTIONALITY.md)
- [Visual regression evidence](./docs/PHASE-10-VERIFICATION.md)
- [Final quality-control report](./docs/PHASE-11-VERIFICATION.md)
- [Legacy-source integrity report](./docs/SOURCE-INTEGRITY.md)

## Deployment and pilot

See [Deployment guide](./docs/DEPLOYMENT.md),
[institutional pilot plan](./docs/PILOT-PLAN.md),
[performance targets](./docs/PERFORMANCE-TARGETS.md), and
[Phase 26 report](./docs/PHASE-26-PILOT-REPORT.md).

Container deployment files are available at `Dockerfile.backend`,
`Dockerfile.frontend`, `nginx.conf`, and `docker-compose.yml`.
