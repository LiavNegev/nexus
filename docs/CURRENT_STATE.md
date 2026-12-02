# Current state (v1, as found on 2026-12-02)

This describes what was running on the homelab before v2 work started. It was discovered by
reading the code and the running Docker setup, not from memory.

## Where it runs
- Folder: `~/home-panel` on the homelab server. It is a copy of the code, not a git repo:
  `scripts/deploy.sh` was used from another machine (a git checkout, probably a Windows PC)
  to copy the last commit over SSH and rebuild. **That other checkout may still hold the
  original git history** — worth keeping.
- Docker Compose project `home-panel`, files `docker-compose.yml` +
  `docker-compose.override.yml` (adds two extra disks for the disk-space widget).
- Address: `http://<server-LAN-IP>:3080`. Also published to the VPN by Tailscale:
  `tailscale serve` proxies `https://<host>.<tailnet>.ts.net:8443` → `127.0.0.1:3080`
  (tailnet only, not internet). The OAuth/"trusted origins" code is written for this.

## Containers
| Service | Image | Role | Network exposure |
|---|---|---|---|
| `db` | `postgres:17-alpine` | Database, volume `home-panel_db-data` | internal only |
| `migrate` | `home-panel-worker` | Applies DB migrations then exits | internal |
| `web` | `home-panel-web` | Next.js UI + REST API | host port 3080 (all interfaces) |
| `worker` | `home-panel-worker` | Scheduled jobs, host metrics, bank sync | internal; reads `/proc`, `/sys` read-only |
| `docker-proxy` | `home-panel-worker` | Allow-listed Docker API (read, start/stop/restart) | internal network only, socket mounted, no caps, read-only FS |
| `app-agent` | `home-panel-agent` | App store installer | internal; socket mounted; own narrow DB role |

## Database
PostgreSQL 17, managed with Drizzle migrations (`packages/db/drizzle/0000…0010`).
Tables (all user data carries `user_id`):
- Auth (better-auth): `user`, `session`, `account`, `verification`
- System: `notifications`, `system_state`
- Server: `host_samples`, `container_samples`, `image_update_checks` (global, no user)
- Shopping: `shopping_categories`, `shopping_items`, `shopping_purchases`
- Calendar: `calendar_accounts`, `calendars`, `calendar_events`
- Finance: `finance_connections`, `finance_accounts`, `finance_transactions`,
  `finance_balance_snapshots`, `finance_sync_runs`
- Nutrition: `nutrition_foods`, `nutrition_entries`, `nutrition_goals`
- App store: `app_installs` (one per catalog app, global), `app_jobs`
- Smart home skeleton (unused): `floors`, `rooms`, `devices`
- pg-boss creates its own `pgboss` schema for the job queue.

## Environment variables (names only)
`POSTGRES_PASSWORD`, `BETTER_AUTH_SECRET`, `APP_ENCRYPTION_KEY`, `APP_AGENT_DB_PASSWORD`,
`PANEL_URL`, `PANEL_TRUSTED_ORIGINS`, `PANEL_PORT`, `PANEL_BIND`, `TZ`, `PANEL_MEDIA_UID`,
`PANEL_MEDIA_GID`, `PANEL_APPS_ROOT`, `PANEL_APPS_CONTAINER_PREFIX`, `PANEL_ALLOW_SIGNUP`,
`COMPOSE_PROJECT_NAME`. Derived inside Compose: `DATABASE_URL`, `BETTER_AUTH_URL`,
`DOCKER_API_URL`, `PANEL_COMPOSE_PROJECT`. All documented in `.env.example`.

## Pages and what works
| Page | State | Notes |
|---|---|---|
| Home `/` | works | Module cards + summaries, notifications |
| Server `/server` | works | Host CPU/RAM/temp/disks, per-container stats & history, logs, start/stop/restart (except the panel's own containers), image-update checks |
| App store `/apps` | works | Installs apps from a built-in catalog via the agent; needs password re-entry |
| Shopping `/shopping` | works | Catalog, sections in store order, trips, learned re-buy reminders |
| Calendar `/calendar` | works | **Already its own UI** (month/week/agenda, event dialog, colors) on the Google Calendar API — there is no Google iframe. Read + write events. |
| Finance `/finance` | works | Yahav bank, Visa Cal, Max, Meitav broker via scrapers; overview, cash flow, net worth |
| Nutrition `/nutrition` | works | Daily goals, meal logging, saved + built-in foods, stats |
| Smart home `/smart-home` | placeholder | Schema skeleton + adapter interface only |
| Printer `/printer` | placeholder | Nothing yet |
| Notifications | works | Translation-key based, dedupe |
| Setup `/setup` | works | Creates the first user; sign-up closes after that |

## How sign-in works
better-auth with email + password, session cookie (30 days, refreshed daily). Sign-up is
allowed only while there are zero users (or `PANEL_ALLOW_SIGNUP=true`). Every `/api/v1`
route except `health` and the OAuth callback (which checks the session itself) requires a
session. Installing/removing apps asks for the password again (5 failures → 10-minute lock).

## How Google Calendar OAuth works today
- No Google SDK; plain HTTPS calls (`packages/core/src/google-calendar.ts`).
- **Each user can paste their own OAuth client ID + secret and a redirect URI into the
  calendar page** (stored encrypted in `calendar_accounts`). Since v2 (WP3a, ADR-005) an optional
  server-level client from env (`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`) is used by anyone who
  has not stored their own; its redirect URI is the first `https://` entry of `PANEL_URL` /
  `PANEL_TRUSTED_ORIGINS`. Such rows store the marker `server` instead of ciphertext. See `docs/google-oauth.md`.
- Flow: `/api/v1/calendar/oauth/start` sets a random `state` cookie → Google consent →
  `/api/v1/calendar/oauth/callback` checks session + state, exchanges the code, stores
  refresh/access tokens encrypted. Scopes: calendar list read-only + events read/write + Google Tasks (since v2; older connections must reconnect once).
- The redirect URI must match one registered in Google Cloud. Google refuses plain-HTTP
  private IPs, so it is almost certainly the Tailscale HTTPS address
  `https://<host>.<tailnet>.ts.net:8443/api/v1/calendar/oauth/callback`.
- A worker job syncs every 5 minutes (recurring events stored as occurrences).

## How the bank login is encrypted
- AES-256-GCM (authenticated encryption), random 12-byte IV per value
  (`packages/core/src/crypto.ts`). Stored as `v1:<iv>:<tag>:<ciphertext>`.
- Key: `APP_ENCRYPTION_KEY` (32 bytes, base64) from `.env`, passed to `web` and `worker`.
  It is never in the DB or git. Losing it makes stored logins and tokens unrecoverable.
- Used for `finance_connections.credentials_enc` and all `calendar_accounts.*_enc` fields.
- Credentials are never returned to the browser; the worker decrypts them only to log in.

## Background jobs (worker, Asia/Jerusalem)
notifications cleanup 03:00 · samples rollup hourly · image-update check every 3 h ·
calendar sync every 5 min · finance sync 07:30 & 19:30 · shopping reminders 08:00 ·
close abandoned trips every 30 min.

## Known issues / limits found
- Single-user design: any signed-in user can control containers and the app store.
  Fine today; must become admin-only before more users exist (v2).
- No Origin/CSRF check on `/api/v1` writes beyond SameSite=Lax cookies; other apps on the
  same server IP count as "same site". No security headers (CSP etc.). See SECURITY_AUDIT.
- No CI, no OpenAPI spec, no git history on the server.
- Locale is per browser (cookie), not per user.
- Google OAuth client is per user in the DB, which v2 replaces with one server-level
  client from env (needed anyway for "Sign in with Google").
- Tests: 306 unit tests pass; no API/integration tests.
