# Vercel migration: production proxy and read-only API preview

Status (2026-12-07): https://byebi.vercel.app serves the Vercel frontend and still
proxies production APIs to https://byebi.replit.app. GitHub `main` remains canonical;
this branch/PR is not merged. Replit stays active. Only free actions are authorized:
no paid plans, trials, paid AI calls, real payments, fulfillment or email sends.
The expired byebi.it domain is not renewed or used as a new deployment target.

## Runtime decision and audit

Reviewed against main `80434a1` (2026-11-19), including AGENTS, PRD and Architecture.

| Surface | Code / behavior | Migration treatment |
| --- | --- | --- |
| Browser | React/Vite/TS, Wouter deep links, relative `/api` requests | Static Vercel Build Output API v3; filesystem before SPA fallback |
| Auth / saved trips / expenses / planning / analytics / discovery / Zapier | Express routes, bearer validation, Drizzle/PostgreSQL | Keep existing API process and contracts; proxy all `/api` methods and query strings |
| AI | `routes.ts` SSE, 45-second abort; program proposals have a 25-second provider timeout | Keep Node process; verify incremental SSE through Vercel, cancellation and timeouts on preview |
| Stripe / Printful | Raw Stripe body before JSON parsing, signatures, durable order processing | Keep unchanged on Node; verify sandbox webhook delivery/replay before cutover |
| Background email | `transactionalEmail.ts` immediate drain plus 60-second interval | Requires continuously running process; a request-only function does not run this reliably |
| Startup | Stripe schema migration, managed webhook lookup/creation, asynchronous backfill | Keep out of Vercel build and function cold starts |
| Security | Helmet, in-process IP limits and AI concurrency counters | Frontend CSP emitted from existing policy; API controls stay on Node; validate client IP after extra proxy hop |
| Storage | Production requires PostgreSQL; process-wide pool; local memory only for development | Preserve DB and migrations; do not migrate real data or run schema push as part of hosting change |

Express support on Vercel alone is insufficient evidence of application compatibility.
A complete serverless conversion would need explicit worker scheduling, startup-job
ownership, connection budgeting and shared rate-limit storage. The production baseline remains **Vercel frontend + persistent Node API outside
Replit**, subject to selecting a suitable free host. The optional read-only function
below tests a limited serverless path without claiming production compatibility. Replit can temporarily be that API origin, but that stage is not a completed
Replit exit. Password reset and confirmation resend now return to the current frontend origin
instead of hard-coded byebi.it, allowing isolated preview QA. No product features,
production commerce switches are changed. The CI audit required two scoped transitive security
patches: `qs` 6.16.1 and `follow-redirects` 1.16.3; the later API Preview also
updates locked `ws` to 8.23.1 for GHSA-37g9-w4hg-h9qr. No framework upgrade was made.

## Build and routing

`vercel.json` selects Other (`framework: null`), `npm ci` and `npm run build:vercel`.
Vercel builds use Node.js 24 because Node.js 20 is no longer accepted there.
The package explicitly allows 20.x or 24.x; existing Replit runtime and `.nvmrc`
remain on 20, and CI validates the existing app on 20 plus the Vercel build on 24.
This does not upgrade the running Replit API. Three pre-existing frontend test
files now fix only their Date clock before their November 2026 trip fixtures;
otherwise those tests fail as soon as their fixture travel dates pass.

Leave Output Directory unset: the build emits `.vercel/output/config.json` and
`.vercel/output/static` using the Build Output API. Do not set output to `dist/public`,
which would omit the generated routing. The default build has no Vercel API functions.
Only the explicit read-only Preview mode below emits one.
The legacy `npm run build` / `npm start` remains available for the Node host and Replit.
Install the full dependency tree: the current Node entry imports Vite/configuration.

`API_BACKEND_ORIGIN` is expanded into routing during build (not browser JavaScript).
It must be an HTTPS origin with no path, query, fragment or credentials. Use a stable
host such as the actual Replit deployment hostname during transition or the dedicated
new API hostname afterwards. Never use `byebi.it`, `www.byebi.it`, the Vercel URL, or
another alias of this Vercel deployment: DNS cutover would create a proxy loop.
Changing this value requires rebuilding Vercel.

All `/api` paths are terminal proxy routes before the SPA catch-all, including bare
`/api`. Request methods are unrestricted; do not add a body parser in front of Stripe.
API caching is disabled, including external-rewrite caching. Static frontend pages
reuse the existing production CSP (including a custom Supabase origin), frame blocking,
HTTPS and content-type protections. Browser requests remain same-origin, so no broad
CORS rule or client API-base rewrite is needed.

## Optional native API: protected read-only Preview

Set `VERCEL_API_MODE=readonly-preview` **only in Preview**, with
`MERCHANDISE_SALES_MODE=disabled`, `PRINTFUL_CONFIRM_ORDERS=false`,
`TRANSACTIONAL_EMAIL_MODE=disabled` and `NEWSLETTER_EMAIL_MODE=disabled`.
Build and runtime both reject Production or unsafe modes. Production keeps
`API_BACKEND_ORIGIN` and the existing proxy; do not promote this Preview.

The build bundles `server/vercelHandler.ts` into a Node.js 24 streaming function
using Build Output API v3. `/api` terminates at the function; static assets and SPA
routing remain separate. `shouldAddHelpers=false` keeps incoming bodies unparsed.
`server/apiApp.ts` shares Express routes and middleware with the existing standalone
entry. The original process still owns listen, shutdown, Stripe migrations/backfill
and the email worker. None of those start in the function; Vite and local env files
are excluded from its bundle. Raw Stripe body handling is regression-tested on the
standalone app, but Stripe routes are blocked in this Preview.

All Stripe, Printful, merchandise and newsletter endpoints are disabled, including
GETs that may reconcile orders or change subscriptions. Non-read methods are blocked
before route execution. The only POST exception is a validated deterministic
`plannerAction` SSE request; ordinary OpenAI chat and AI proposals remain blocked.
Analytics writes, saved-trip changes, expenses and link previews are also blocked.
Reads retain existing bearer authentication and ownership checks. Every API response
is `no-store`; unknown API routes return JSON 404. This is intentionally incomplete
product QA: buttons that save, generate AI text or purchase will fail safely.

Preview uses the existing Supabase DB with application-level write guards, **not a
separate read-only database role**. Never use it for writable QA. The function pool
has max 1 connection per instance, a five-second connection timeout and one-second
idle cleanup; concurrent instances still need a separate global connection budget.
Existing rate and concurrency limits remain per instance, so this mode must stay
protected. No worker, scheduled task, migration or provider endpoint is activated.

Both preview modes require the Supabase server URL and service role, database URL,
`CRITICAL_DATA_PERSISTENCE=database` and the public `AVIASALES_PARTNER_ID`. Stripe,
Printful, Resend and OpenAI credentials are unnecessary for either mode. Do not copy
Replit identity/connector variables: the function rejects them.
`APP_BASE_URL` is derived from the deployment's `VERCEL_URL`. Supply the existing
public `AVIASALES_PARTNER_ID`; flight search only builds an external handoff URL.
`API_BACKEND_ORIGIN` is ignored in this mode. Browser Supabase values remain public
build variables. A direct Supabase IPv6 database URL may need replacement with its
supported connection pooler URL; make that change in Preview only if connectivity
fails, without disclosing the password.

CI verifies both builds and cold-starts the actual function bundle with synthetic
credentials, blocked external sockets and a temporary loopback HTTP listener. It
checks local routing, disabled operations and deterministic SSE. After deployment,
`/api/health` must return `runtime: vercel-readonly-preview`, `/api/ready` must verify
DB connectivity, unknown API routes must return JSON, and guarded routes must return
503. Keep Vercel Authentication enabled; test protected URLs with authenticated
`vercel curl`. Do not disable protection to make automated smoke tests pass.

## Protected writable QA on ByeBi-dev

`VERCEL_API_MODE=writable-preview` is for testing trip and expense writes before
Replit is retired. Use a separate protected Vercel project so the existing read-only
and public deployments keep their own configuration. Never target Production with
this mode. Keep the four provider switches at the same disabled values as for
read-only Preview. Real Stripe, Printful, email, model and link-preview requests
remain blocked. The approved write paths still require the regular authentication,
validation, ownership and revision checks.

The build checks `VITE_SUPABASE_URL`, and function startup checks both Supabase URLs
and the PostgreSQL target, against the public ByeBi-dev project reference. Use the
ByeBi-dev browser publishable key, server service role and shared pooler URL in
Preview settings. Enter the database password only in Vercel. Use the exact pooler
host provided by Supabase Connect, `postgres.<dev-project-ref>` and port `6543`.
For writable QA and core Production, the function drops connection-string query
options after validating the endpoint and applies its own TLS verification.
Do not populate QA with production data. Check dev schema against the versioned
migrations and use separate fixture accounts. Before checking writes, confirm the
host is protected and `/api/health` shows `vercel-writable-preview`.

With a QA account: save a fixture trip, reload its detail, update the plan/notes
and budget, add expenses, and verify a second user cannot read or edit the private
trip. Verify login/session refresh and repeat the provider-block checks. Test results
there are a prerequisite for designing a separate Production activation. The current
production proxy still depends on Replit; a green Preview build cannot replace it.

## Non-commercial production on Vercel Hobby

`VERCEL_API_MODE=core-production` is an explicit exit path for the free, non-commercial
edition of ByeBi. It requires `VERCEL_ENV=production` and checks browser Supabase,
server Supabase and the database URL against the public ByeBi production project
reference. Configure app origin from `VERCEL_PROJECT_PRODUCTION_URL` or explicit
`APP_BASE_URL`. Set the same four disabled-provider flags as for writable Preview.
Use the production Supabase credentials already supplied to the original protected
preview, scoped to Production in Vercel. No real data is copied or migrated. The
Node.js function uses a single connection per instance and verifies the PostgreSQL
server certificate against the official Supabase CA. The same check applies in
writable QA. Prefer the vetted transaction pooler URL for new configuration.

The free UI and API keep login, manual planning, trip saves and owner edits, private
plans, sharing and expense coordination. External flights, hotels and activities
use links without affiliate identifiers. The shop, newsletter, paid AI chat/proposals,
automatic link previews and tracking writes are unavailable in this edition. Previous
merchandise orders remain readable by their authenticated owners; provider mutations
and notifications remain suspended. A live commercial store needs compatible hosting
and separate sandbox QA for Stripe and fulfillment, including webhooks and email.

Release sequence for the Replit retirement on 2026-12-14 (Europe/Rome):

1. Run browser write and ownership QA on protected `byebi-qa` with ByeBi-dev.
2. Require CI on the exact candidate and reviewed integration through GitHub. Never
   force a merge or publish an unreviewed migration branch to the public alias.
3. Stage the reviewed revision with `vercel deploy --prod --skip-domain`. Verify the
   stage is protected, its `/api/ready` returns database readiness and `/api/health`
   reports `vercel-core-production`. Run safe smoke and authenticated read QA there.
   Check the real visitor IP and free-plan abuse controls before public use.
4. Check for open paid or incomplete orders on the current system and reconcile
   provider state before retiring the old webhook/worker. Keep login redirect URLs,
   old deployment and database credentials available during the observation period.
5. Promote the exact staged deployment after QA, verify the live alias, sessions,
   privacy, save/read behavior and no Replit dependency. Replit stays available for
   rollback until all checks pass. The expired custom domain stays out of this switch.

Shared traffic limits, database budgets and background workers still require review
before enabling additional capabilities. Never enable worker, scheduler or a paid
service as part of this non-commercial release.

## Environment ownership for a persistent Node API

Use `.env.example` as the full key inventory; supply values in host settings, never Git.

| Host | Variables |
| --- | --- |
| Vercel, required build values | `API_BACKEND_ORIGIN`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` |
| Vercel, public optional build values | `VITE_GOOGLE_AUTH_ENABLED`, `VITE_BOOKING_AFFILIATE_ID`, `VITE_SELLER_LEGAL_NAME`, `VITE_SELLER_CONTACT_EMAIL`, `VITE_SELLER_LEGAL_ADDRESS`, `VITE_SELLER_COUNTRY`, `VITE_SELLER_VAT_ID` |
| Node, required production values | `NODE_ENV=production`, `HOST=0.0.0.0`, host-provided `PORT`, `APP_BASE_URL`, `CRITICAL_DATA_PERSISTENCE=database`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, `AVIASALES_PARTNER_ID`, `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`, `PRINTFUL_API_KEY`, `PRINTFUL_WEBHOOK_SECRET`, `MERCHANDISE_SALES_MODE` |
| Node, conditional configuration | `PRINTFUL_CONFIRM_ORDERS`, `ZAPIER_WEBHOOK_URL`, `TRANSACTIONAL_EMAIL_MODE`, `RESEND_API_KEY`, `TRANSACTIONAL_EMAIL_FROM`, `TRANSACTIONAL_EMAIL_REPLY_TO`, `TRANSACTIONAL_EMAIL_TEST_RECIPIENT`, `NEWSLETTER_EMAIL_MODE`, `NEWSLETTER_EMAIL_FROM`; retain public seller variables required by live-mode validation |

`APP_BASE_URL` is the **frontend** public origin, used for Stripe return URLs and email
links, not the private API hostname. For isolated preview use its stable QA frontend
origin. Do not change production APP_BASE_URL just to test a preview. VITE values are
public and embedded at build time; never place service-role or Stripe secrets there.
The current production validator requires commerce keys even with sales disabled.
Keep all existing merchandise, Printful and email modes; activation is a separate decision.

## Replit dependencies to retire

- `.replit` controls build/run/ports; it is retained for rollback and ignored by Vercel.
- Stripe falls back to the Replit connector (`REPLIT_CONNECTORS_HOSTNAME`,
  `REPL_IDENTITY`, `WEB_REPL_RENEWAL`). The new Node host must use explicit Stripe keys;
  do not copy Replit identity tokens. `REPLIT_DEPLOYMENT=1` enables managed webhook
  setup and managed-secret preference. Leave Replit variables absent on the new host,
  register the intended Stripe endpoint deliberately, and set its matching signing secret.
- `stripe-replit-sync` remains in the API for schema/sync/webhook handling. It accepts
  explicit Stripe credentials and DATABASE_URL; its name does not make the API independent
  without sandbox verification. Startup still runs migrations/backfill; run a single API
  instance initially and observe startup before exposing traffic.
- Vite's Replit theme plugin is still needed for generated styling; runtime overlay is
  bundled by the existing config; cartographer runs only in Replit development.
  They are build-time dependencies here, not Replit hosting requirements.
- The user confirmed DATABASE_URL points to Supabase; the connected project contains
  the application tables. Preserve that database and validate all required tables and
  connection access before shutdown; no production migration is part of this change.

## User activation and release gates for a persistent Node API

1. Import `AndrewRaynolds/ByeBiProject` into the user's Vercel team, root `.`, Other
   preset. Select the migration branch for preview; production branch stays `main`.
   Set preview-scoped public build values and API origin. Keep preview access restricted
   to QA. Connecting GitHub, choosing billing/team and managing secrets need the user.
2. Prefer an isolated staging Node process, staging DB and Supabase project, sandbox
   Stripe and safe email/fulfillment settings. Build with `npm ci` and `npm run build`,
   run `npm start`, enable restart-on-failure and graceful SIGTERM, keep the process
   continuously running, expose HTTPS and `/api/ready` health checks. Host selection and
   credentials are user activation work. The frontend also gets built on this host under
   the existing build; that does not affect which assets Vercel serves.
3. Configure Supabase Site URL and explicit redirect allowlist for the exact QA frontend
   `/auth/reset-password` recovery, `/auth` confirmation and `/auth/callback` Google paths; follow
   `google-auth-setup.md`. Keep Google disabled unless already approved and verified.
   Use the same Supabase project on browser and Node. Production configuration stays intact.
4. Wait for CI `npm run verify`, dependency audit and Vercel output build on the exact PR
   commit. Inspect Vercel build/deployment logs. Run both existing smoke commands with the
   new HTTPS URL, then the checklist below. Record URL, frontend commit, API commit,
   environment, test date and results in the PR. A green build is not QA completion.
5. Provision the final persistent API outside Replit using explicit credentials and
   independently owned DB. Verify readiness, DB access, worker retries and sandbox Stripe
   raw-body signatures/replays. Initially one instance preserves current in-memory limits;
   confirm `req.ip` identifies real visitors through Vercel plus the host proxy. Adjust
   trust-proxy only after measuring the actual chain; never blindly trust all forwarding
   headers. Proxy timeout must exceed the 45-second SSE route lifetime.
6. Merge only through the repository's normal reviewed PR integration, with CI green;
   never merge manually here. Deploy the reviewed main revisions to both hosts. Configure
   production-scoped Vercel values, set Node APP_BASE_URL to the final frontend origin,
   coordinate Stripe/Printful endpoint and signing-secret changes with their dashboards,
   and move DNS/custom domain only after successful QA. Keep rollback DNS and Replit alive.
   Avoid having two active fulfillment/webhook consumers during endpoint transition.
7. Re-run smoke and browser QA at the final URL. Observe errors, rate limiting, database
   connections, Stripe events and email queue over an agreed observation period. Disable
   Replit only after the independent API, data ownership, integrations and rollback are
   verified and the user explicitly authorizes decommissioning.

If preview temporarily proxies the existing production Replit API, it uses real data
and existing production return URLs. Limit QA to read-only/safe checks; that setup does
not validate isolated auth, payments or complete removal of Replit.

### Preview acceptance checklist

- [ ] Both smoke scripts pass at the new URL; health/readiness return JSON, not SPA HTML.
- [ ] Reload `/checkout`, `/dashboard`, `/trips/:id`, `/auth/callback` and legal pages;
      verify JS/CSS/images and CSP, mobile rendering, both brands and all locales.
- [ ] Planner emits incremental SSE chunks through proxy, completes and cancels correctly;
      verify query forwarding on flight handoff and truthful external links.
- [ ] Test account login, confirmation, recovery, refresh and enabled Google callback;
      explicit save returns to context, no duplicate trip, owner-only access still enforced.
- [ ] Saved trip, planning, expenses, shared links and analytics work on staging;
      private API responses never show a CDN cache HIT or another user's data.
- [ ] API GET, POST, PUT, PATCH and DELETE work, including invalid-input/auth responses;
      unknown `/api` paths do not return the Vercel SPA.
- [ ] With separate sandbox authorization: Stripe signature success/failure, replay
      idempotency, order reconciliation, correct return origin, Printful verification,
      queued email retry after process restart. No real payments or fulfillment.
- [ ] Real visitor IP/rate limits verified through the deployed proxy chain.
- [ ] Browser-origin data behavior communicated: drafts and sessions at `byebi.it` do
      not appear on a different preview origin. Keeping the final domain preserves its
      browser storage; no tokens/drafts are copied between origins.

## Rollback

For `core-production`, stage with `--skip-domain` and retain the current Vercel
deployment ID through cutover. While Replit is still available, the previous
Vercel deployment can restore service if its Replit readiness check passes.
After Replit retires, roll back only to a previously verified independent Vercel
deployment. Keep Supabase and its auth redirect URLs in place in either case.

Before DNS cutover, retain the old DNS records, last known-good Replit deployment and
matching API configuration. On failed QA, keep traffic on Replit and fix the PR. After
cutover, restore the prior frontend/API pair or DNS to Replit, restore any changed
APP_BASE_URL and webhook endpoint/secret pairing, and verify smoke again. Do not drop
schema/data or blindly re-deliver fulfillment events. Reverting a Vercel frontend alone
cannot roll back a separately deployed API or external provider configuration.

## Platform references

- [Build Output API](https://vercel.com/docs/build-output-api)
- [Output routing configuration](https://vercel.com/docs/build-output-api/configuration)
- [External rewrites and caching](https://vercel.com/docs/routing/rewrites)
- [Express support and limitations](https://vercel.com/docs/frameworks/backend/express)
