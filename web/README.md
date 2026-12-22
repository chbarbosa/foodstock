# FoodStock React web foundation

Issue #47 establishes the engineering foundation for the React SPA. The delivery owner is @chbarbosa. The existing Flutter client is in [frontend/](../frontend/) and continues through the approved migration. Identity and restaurant membership parity belong to Issue #50.

## Local setup

Use Node.js 24.24.0 LTS and npm 11.21.3. The package and its lockfile are independent of the backend and Flutter. Commands below use PowerShell. On other shells, use `npm` instead of `npm.cmd`.

```powershell
node --version
npm.cmd --version
npm.cmd ci
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
$env:FOODSTOCK_BUILD_SECRET = 'foodstock-build-secret-canary'
npm.cmd run build
Remove-Item Env:FOODSTOCK_BUILD_SECRET
npm.cmd exec -- playwright install chromium
npm.cmd run test:e2e
```

The synthetic build canary enables the bundle inspection scenario. On Linux, install any required system libraries using the [Playwright browser prerequisites](https://playwright.dev/docs/browsers#install-system-dependencies). The Chromium suite uses fixed loopback ports 32147 (synthetic API), 5174 (dev server) and 4174 (built preview), and fails on conflicts. Build before running the browser suite. The fixture is confined to tests and uses synthetic data. The app builds to `dist/`.

Start the development server with `npm.cmd run dev` and visit http://127.0.0.1:5173. Use `npm.cmd run preview` after building to inspect the production assets locally at http://127.0.0.1:4173.

## API integration

Start the existing NestJS backend using the [repository instructions](../README.md#backend). The Vite dev and preview servers forward the approved API paths to the local backend on 127.0.0.1:3000. Verify the existing liveness endpoint directly and through the frontend origin:

```powershell
curl.exe --fail http://127.0.0.1:3000/health
curl.exe --fail http://127.0.0.1:5173/health
```

Expect HTTP 200 and `{"status":"ok"}` for each. This is liveness only. The route is local-only for frontend validation. Production serves static assets from private S3 through CloudFront and routes the existing contract paths to NestJS through the private API origin, with API caching disabled and SPA fallback restricted to frontend navigation. See [ADR-011](../docs/adr/011-frontend-cloud-baseline.md) and [ADR-012](../docs/adr/012-aws-deployment-architecture.md).

The shared API boundary lives in `src/shared/api/client.ts`. It accepts root-relative API paths, rejects ambiguous path normalization and redirects, forwards explicit bearer and idempotency headers, disables request caching, and takes a response type guard. Callers own contract-specific validation and safe user-facing messages. Keep bearer tokens in memory and use the approved [OpenAPI](../docs/api/openapi.yaml) contract and current server authorization. The application shell is the foundation for the business workflows to follow.

## Source ownership

- `src/app/` contains the minimal application shell and component tests.
- `src/shared/api/` owns the transport boundary and its unit tests.
- `src/test/` contains the shared component-test setup.
- `e2e/` contains the browser smoke and loopback API routing tests.

Add feature directories as workflows are implemented. The repository's existing mandatory quality gates continue to apply. Issue #49 coordinates their migration after approved React parity.

## Authentication migration

The React client implements sign-in and membership discovery using the existing same-origin API. Sessions and bearer tokens are held only in memory; a reload or sign-out returns to sign-in. The server remains responsible for authorization on every protected request. Run the documented web checks alongside the retained Flutter checks during the migration.

Flutter retirement requires verified behavioral and security parity, a successful built-app integration against isolated NestJS and real PostgreSQL with synthetic users, the approved CI transition in #49, and separate human authorization. Browser tests using the synthetic loopback fixture do not replace that real-backend check or deployed routing/cache validation.

## Flutter parity test mapping

| Flutter evidence | React equivalent |
| --- | --- |
| `test/identity_api_test.dart`: JSON credentials, bearer discovery, both 400 codes, 401 and 503 | `src/app/session.test.ts` identity request, contract, and lifecycle cases; `src/shared/api/client.test.ts` HTTP failures and protocol cases; `integration/real-backend.spec.ts` for actual backend wire behavior. |
| `test/widget_test.dart`: loading, list, sign-out, invalid credentials, 401, expiry, retry and empty results | `src/app/App.test.tsx` sign-in and discovery cases, `src/app/session.test.ts` expiry cases, `e2e/smoke.spec.ts` built-app flow, and `integration/real-backend.spec.ts` backend 401 and empty results. |
| `test/session_controller_test.dart`: session A/B stale success/401/503 after sign-out or expiry with B loading/loaded, repeated bearer, old timers and retries | `src/app/session.test.ts` session isolation, stale discovery matrix, expiry ordering, late errors and retry cases; `src/app/App.test.tsx` session switches and old Retry. |
| `test/session_controller_test.dart`: unmount during each phase and both outcomes, rebuild, form validation and duplicate submission | `src/app/App.test.tsx` component lifecycle cases and StrictMode case. |
| `integration_test/app_test.dart`: sign-in page launch | `e2e/smoke.spec.ts` production shell and built-app authentication workflow. |

The React suite also covers the cross-origin document base and redirect target, persistent browser storage including CacheStorage, timeouts, malformed responses and the real-backend P12 checks. The React integration gate provisions a fresh disposable PostgreSQL container, applies the existing roles and migrations, seeds synthetic users, and runs the built React application against real NestJS. It verifies container ownership and the per-run database marker before privileged operations and verifies the injected NestJS client's identity and privileges. It cleans up the container and its anonymous volume; a hosted runner is the final isolation boundary if interrupted before cleanup. Never point the harness at a shared or production database. Independent validation of security test changes remains required before integration.

To run P12 locally with Docker and the pinned Node/npm versions, install each project's lockfile, generate the Prisma client, build the backend and web, install Playwright Chromium, then run `bash web/ci/p12-ci.sh` from the repository root. It requires the container name `foodstock-issue50-p12` and loopback port 55439 to be free and refuses to adopt existing resources. It generates synthetic credentials for each run. The test is local proxy evidence; it does not verify deployed CloudFront behavior.
