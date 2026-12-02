# Security & privacy audit — baseline (before first public push)

Date: 2026-12-02 · Scope: the whole source tree that will be pushed (copied from the live
folder without `.env`, `docker-compose.override.yml`, `node_modules`, build output).

## Method
1. `gitleaks dir .` (v8.30.1) on the tree, and again on the git history before push.
2. grep for IPv4 addresses, e-mail addresses, domains/URLs, 9-digit numbers (Israeli ID),
   bank-account-like patterns (`NN-NNN-NNNNNN`), and token prefixes (`ghp_`, `AIza`,
   `ya29.`, `GOCSPX`, JWTs, Slack, OpenAI, `apps.googleusercontent.com`).
3. Manual review: every API route for an auth check; every log statement; error responses;
   test fixtures and seeds; the service worker cache.
4. Ran the existing tests/typecheck/lint (306 tests pass).

## Results summary
| ID | Severity | Finding | Status |
|---|---|---|---|
| A1 | Medium (privacy) | Real server LAN IP in `.env.example` (`PANEL_URL`) and in the AdGuard catalog note (he+en) | **Fixed** — placeholder `192.0.2.10` (documentation range) and "the server's IP address" |
| A2 | Low (privacy) | Container start/stop log line printed the user's e-mail | **Fixed** — logs the user id |
| A3 | Low | `.gitignore` missed keys/certs, dumps/backups, uploads, Android/Gradle files, the server's compose override | **Fixed** — strict `.gitignore` |
| A4 | Low | `.env.example` did not document every variable | **Fixed** |
| A5 | Info | gitleaks: no leaks. No tokens, e-mails, IDs or account numbers in the tree | OK |
| A6 | Info | No hard-coded OAuth client IDs/secrets: today each user enters them in the UI and they are stored encrypted | OK |
| A7 | Info | Test fixtures use synthetic data (amounts like 1,500.00, descriptions "סופר"); no seed data in migrations | OK |
| A8 | Info | Unauthenticated endpoints: `/api/v1/health` (returns only ok/db_unreachable), `/api/auth/*` (better-auth), OAuth callback (checks session + state itself). All other routes use `withUser` | OK |
| A9 | Info | Bank credentials never returned to the browser; scraper logs contain only page state and URL host; error messages truncated to 500 chars and stored per connection | OK |
| A10 | Info | Service worker caches only `offline.html` — no private data cached | OK |
| A11 | Medium | No Origin/CSRF check on state-changing `/api/v1` routes; relies on SameSite=Lax. Apps on the same server IP (other ports) are "same-site", so a malicious app-store app page could send authenticated writes | **Fixed in WP2** — `src/proxy.ts` refuses cookie-carrying writes to `/api/**` unless `Origin` is a panel address or `Sec-Fetch-Site: same-origin` (403 `csrf`); bearer requests exempt |
| A12 | Medium | No security headers (CSP, frame-ancestors, nosniff, Referrer-Policy, Permissions-Policy) | **Fixed in WP2** — nonce-based CSP plus the other headers on every response, HSTS only over HTTPS |
| A13 | Medium (design) | Every signed-in user can control containers and the app store (single-user design) | **Planned** — admin-only in WP-AUTH/WP-SHARE, before a 2nd user can exist |
| A14 | Low | Rate limiting only via better-auth's in-memory defaults on auth endpoints; none on `/api/v1` | **Fixed in WP2** — better-auth limits on in every environment (8 sign-ins/min per address), in-memory sliding-window limiter on `/api/v1` (600/min), invites and mobile token (10/min) |
| A15 | Low | Unexpected errors in calendar routes are logged with stack to server logs (not returned to clients — Next.js production hides details) | **Fixed in WP2** — clients always get `{"error":"internal_error"}` (500); stacks stay in the server log only |
| A16 | Low | Worker runs Chromium with `--no-sandbox` (needed as unprivileged container user) | Accepted risk, documented; worker has no inbound ports |
| A17 | Info | Docker socket isolated behind allow-list proxy and a catalog-only agent with dropped capabilities and read-only FS | Good practice, keep |
| A18 | High (transitive) | `pnpm audit`: basic-ftp, zod (via israeli-bank-scrapers → puppeteer) and extract-zip (no fix) | **Fixed** — pnpm overrides to patched basic-ftp/zod; extract-zip ignored with reason (only used by Puppeteer's browser download, disabled everywhere via `PUPPETEER_SKIP_DOWNLOAD`) |

Runtime findings A11–A14 are not secrets and do not block publishing the code; they are
scheduled in v2 work packages with tests (see `docs/PLAN.md`).

## Files excluded from the repo (and why)
- `.env` — real secrets.
- `docker-compose.override.yml` — the server's disk paths.
- `node_modules/`, `.next/` — generated.

## Re-running the audit
```bash
gitleaks dir . && gitleaks git .
grep -rnIE '\b([0-9]{1,3}\.){3}[0-9]{1,3}\b' --exclude-dir=node_modules --exclude=pnpm-lock.yaml .
```
CI runs gitleaks and a dependency vulnerability scan on every push (added in v2).
