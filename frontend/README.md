# FoodStock client

The Flutter client targets web and remains the implemented client during migration to React, TypeScript and Vite. See [ADR-011](../docs/adr/011-frontend-cloud-baseline.md) and the [repository README](../README.md) for SDK versions and validation commands. Retain this client and its unit, widget and browser validation until equivalent React behavior and security coverage, the quality-gate transition and retirement have human approval.

Sign in with an existing account to see the IDs returned by Identity's restaurant membership endpoint. The browser holds the access token in memory for the current session. Signing out, expiry or reloading the page returns the client to sign-in.

Serve the web build and the two Identity routes on the same origin. The browser posts to `/auth/token` and reads `/me/restaurant-memberships` on that origin. For a local full-flow run, route those paths to the local NestJS backend and serve `build/web` at `/`. Use HTTPS when serving the app beyond local development. The Flutter development server alone can display the form but does not serve the Identity API.

Run `flutter test --no-pub` for widget coverage and the loopback HTTP contract tests. The repository's browser integration command checks that the built app starts at the sign-in form.
