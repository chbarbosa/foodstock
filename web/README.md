# FoodStock React web client

The React SPA implements sign-in, session management and restaurant membership discovery.

## Local setup

Use Node.js 24.24.0 LTS and npm 11.21.3. The package and its lockfile are independent of the backend. Commands below use PowerShell. On other shells, use `npm` instead of `npm.cmd`.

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

The React client implements sign-in and membership discovery using the existing same-origin API. Sessions and bearer tokens are held only in memory; a reload or sign-out returns to sign-in. The server remains responsible for authorization on every protected request.

Run P12 against isolated NestJS and real PostgreSQL as described below. Synthetic browser fixtures do not replace P12 or deployed routing/cache validation.

## Flutter retirement evidence

The [Tech Lead approval for #68](https://github.com/chbarbosa/foodstock/issues/68#issuecomment-8001404357) covers behavioral and security parity, equivalent coverage, the CI transition and retirement. The [legacy tree](https://github.com/chbarbosa/foodstock/tree/4db80109aadde2da8d87ab2bc9fb37918ea62e5f/frontend) preserves the sources, lockfile and tests for [#3](https://github.com/chbarbosa/foodstock/issues/3) and [#18](https://github.com/chbarbosa/foodstock/issues/18). The paths in the first column below are relative to that tree. The React paths are relative to `web/`. See [#50](https://github.com/chbarbosa/foodstock/issues/50) and [PR #58](https://github.com/chbarbosa/foodstock/pull/58).

Final local baseline on 2026-12-23 at `4db80109aadde2da8d87ab2bc9fb37918ea62e5f` on Windows, with Flutter 3.50.1 and Dart 3.14.0. These commands ran in the archived client before removal.

| Historical command | Result |
| --- | --- |
| `flutter pub get --offline --enforce-lockfile` | Passed with unchanged lockfile |
| `flutter analyze --no-pub` | No issues |
| `flutter test --no-pub --reporter expanded` | 43 tests passed |
| `flutter build web --no-pub` | Web build passed |
| `flutter drive --no-pub -d web-server --driver=test_driver/integration_test.dart --target=integration_test/app_test.dart` | Sign-in form launch passed with Chrome 159.0.8154.113 and ChromeDriver 159.0.8154.112 on port 4444 |

The same revision passed 86 Vitest cases, 10 Chromium tests and P12 against disposable PostgreSQL and real NestJS. The React suites cover same-origin sign-in and membership discovery. The legacy browser smoke covered launch only. Flutter never demonstrated a mandatory CI check or merge enforcement. The approved disposition of [#20](https://github.com/chbarbosa/foodstock/issues/20) is closure as superseded only after the retirement PR merges. [#49](https://github.com/chbarbosa/foodstock/issues/49#issuecomment-8001227654) records ordinary PR enforcement and remaining limitations, including unverified merge-group execution.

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
