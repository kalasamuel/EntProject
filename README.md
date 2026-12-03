# EdTech — Digital Skills in Local Languages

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
`.html` paths. The SPA supports English and Luganda language controls. Its
existing forms, authentication, exports, and data operations remain local
demos. The instructor classes page includes a local prototype workflow for
uploading videos and reviewing generated lessons; it requires the backend to
be running.

## Run the instructor lesson workflow

Set `GEMINI_API_KEY` and `INSTRUCTOR_API_TOKEN` in `backend/.env`; Gemini is
used for both lesson generation and Luganda translation. Then use separate
terminals:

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

Open `/pages/instructor/classes.html` and use the “AI lesson studio” form.
During local development, the Vite server proxies `/api` requests to the
backend and supplies the instructor token server-side from `backend/.env`;
the token is not included in the frontend bundle. This is a local prototype,
not a production authentication setup.

## Build and test

Run these commands from `react-app/`:

```powershell
npm test
npm run build
npm run test:e2e
```

Vitest covers React component behavior. Playwright covers route and
interaction behavior, language controls, internal links/anchors, and the
desktop/tablet/mobile visual capture matrix.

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
