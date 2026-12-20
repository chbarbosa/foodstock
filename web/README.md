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
