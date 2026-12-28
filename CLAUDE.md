# CLAUDE.md — project memory for Nexus

Read this first in every session. Keep it current when stack, structure or rules change.

## What this is
**Nexus** (formerly "Home Panel", repo `LiavNegev/nexus`) is a self-hosted "life management" control panel (LAN/VPN, plus `https://nexus.<domain>`: direct over Tailscale, or through Cloudflare with a device client certificate, ADR-023/024) for a homelab: server stats and
container control, an app store, shopping list, Google Calendar, finances (Israeli banks),
nutrition. v2 (in progress, see `docs/PLAN.md`) adds multi-user workspaces with sharing,
Google Tasks, Home Assistant, Bambu printer status, per-item sharing with a Shared area (ADR-022; the old "custom spaces" were removed), an OpenAPI contract and an
Android app.

## Stack (verified, not guessed)
- **Monorepo**: pnpm workspaces (`pnpm@12.18.0`), TypeScript everywhere, Node 24.
- **apps/web**: Next.js (App Router, `output: standalone`), React, Tailwind CSS v4,
  next-intl (he/en, cookie-based locale), better-auth (email+password sessions), zod.
- **apps/worker**: background jobs on pg-boss (cron in Asia/Jerusalem), host metrics,
  bank scrapers (`israeli-bank-scrapers` + headless Chromium), and `docker-proxy.ts`
  (an allow-listed Docker API proxy).
- **apps/agent**: the app store installer; the only other holder of the Docker socket.
- **apps/host**: `nexus-host`, the root systemd service on the server itself, behind updates and power (ADR-028). Node stdlib only,
  no workspace imports, runs `.ts` directly (erasable syntax only). `scripts/install-host-service.sh` (sudo) copies it to
  `/usr/local/lib/nexus-host`; run it again after changing `apps/host`, and bump VERSION in `src/config.ts`. Guide: `docs/deploy/host-service.md`.
  A mount shared with another container (also via symlink), holding another filesystem, or as broad as `/home/<user>` is never
  backed up or restored by an update; the person must accept that in the update dialog.
- **packages/db**: Drizzle ORM schema + SQL migrations (`packages/db/drizzle/`), Postgres 17.
- **packages/core**: domain logic shared by web/worker (stores, Google Calendar client,
  crypto, module registry) and translation files `packages/core/messages/{he,en}.json`.
- **Distribution**: `docker-compose.yml` pulls `ghcr.io/liavnegev/nexus-{web,worker,agent}`
  (`NEXUS_VERSION`, default latest); `docker-compose.build.yml` builds from source instead.
  Release = push tag `v*` → `.github/workflows/release.yml`.
- **Runtime**: Docker Compose. Services: `db`, `migrate` (one-shot), `web` (:3080→3000),
  `worker`, `docker-proxy`, `app-agent`. One multi-stage `docker/Dockerfile` → 3 images.

## Where things are
- Live deployment folder on the server: `~/home-panel` (Compose project `home-panel`).
  **Do not edit or rebuild it.** Development happens in `~/dev/home-panel` (this repo).
- Direct Tailscale route: `~/infra/nexus-direct` (Compose project `nexus-direct`: Caddy + CoreDNS, ADR-024,
  guide `docs/deploy/trusted-devices.md`). Device certificates and Cloudflare tokens: `~/.config/nexus-secrets/` (never in the repo).
- Dev stack: separate Compose project, own DB volume and ports (see `docs/PLAN.md`).
- Secrets: `.env` only (never committed). Template: `.env.example`.
- Android release signing key: `~/.config/nexus/` (`nexus-release.jks`, `android-signing.properties`), never in the repo. APKs are signed and published to the release folder by `scripts/publish-apk.sh` (see `docs/building-the-apk.md`).
  `publish-apk.sh --check <apk>` verifies the pinned key, package, v2+v3, non-debuggable, targetSdk; never change the pinned values. Play Protect: `docs/play-protect.md`.
- Google: Calendar + Tasks share one connection per user (`calendar_accounts`); Tasks has no tables, `packages/core/src/tasks-store.ts` uses the tasks instance owner's tokens. Server-level OAuth client from env: `google-oauth.ts`, docs in `docs/google-oauth.md`. Tests use `packages/core/src/testing/fake-google.ts` via `GOOGLE_API_BASE_URL`/`GOOGLE_OAUTH_TOKEN_URL`.
- Food database (ADR-027): shared `nutrition_base_foods` filled by `packages/core/src/nutrition-seed` (Ministry of Health + Open Food Facts, `docs/nutrition-food-database.md`);
  search only through `nutrition-search.ts` (names folded by `foldForSearch`). `GET /nutrition/base-foods` must stay the short curated list (old APKs download it all). Open Food Facts data needs its ODbL attribution on screen.
- Recipes (ADR-029) are saved meals with `kind = recipe`; totals, per serving and per 100 g come only from `mealFacts` (`nutrition.ts`; Kotlin copy in `NutritionLogic.kt`).
  Values under a food are drawn by the shared `Macros` component (web `parts.tsx`; Android `NutritionParts.kt`); the quantity picker is `AmountField large` / `PickAmount`.
- Notifications (ADR-029, `docs/settings.md`): what is due when is `packages/core/src/reminders.ts` (pure; the worker and `/notifications/upcoming` share it),
  texts are `notification-text.ts` (center and push alike), pushes leave from the worker (`push-outbox.ts`). A new type goes in `preferences.ts` first; check `wants()` before `createNotification`.
  Android while closed: `notify/NoticeEngine.kt` + `NoticePlan.kt` (pure) decide, `PhoneNotices.kt` shows and sets inexact alarms, `NoticeWorker` asks every 15 min.
  Bottom bar order and hidden items: `preferences.ts`, `/me/navigation` (web `settings/navigation`, Android `BottomBarSettings.kt`); Settings cannot be hidden.
- Encryption of stored secrets: `packages/core/src/crypto.ts` (AES-256-GCM, key from
  `APP_ENCRYPTION_KEY`, format `v1:iv:tag:ciphertext`).

## Commands
```bash
pnpm install --frozen-lockfile   # deps (set PUPPETEER_SKIP_DOWNLOAD=true)
pnpm test                        # vitest, all packages
pnpm test:api                    # HTTP tests: real `next start` + throwaway DB (needs TEST_DATABASE_URL, default local test container); not part of `pnpm test`
pnpm typecheck                   # tsc in every package
pnpm lint                        # eslint (web)
pnpm db:generate                 # create a migration from schema changes
pnpm devstack up -d --build      # v2 dev stack (compose + build + devstack files): project nexus-v2dev, http://<server>:3180, read-only Docker proxy, no app agent
pnpm devstack logs -f web
pnpm --filter host test:integration  # real throwaway containers `nexus-hosttest-*` (about 2 min); `test:root` needs a systemd container (4 min)
pnpm contract:lint               # OpenAPI lint (Redocly)
pnpm contract:types              # regenerate packages/core/src/api/openapi.gen.ts from contracts/openapi.yaml
pnpm contract:check              # what CI runs: lint + types up to date
```

## Contracts (architect-owned; packages may only propose changes, reviewed at merge)
- `contracts/openapi.yaml` — the API (`x-contract: strict|loose`), types generated to
  `packages/core/src/api/openapi.gen.ts` (never edit by hand).
- `contracts/design-tokens.json` — colors/spacing/type, light + dark.
- `packages/db/src/schema/*` + `packages/db/drizzle/*.sql` — the database.

## Sharing & authorization (ADR-003/003a/022)
- One `module_instances` row per user × module (`INSTANCE_MODULES`); data tables stay keyed by owner.
- Shareable: shopping, calendar, tasks, smart home (`SHAREABLE_MODULES`). Finances, nutrition, printer are private.
- A share = (instance, item, grantee, view|edit). `shares.item_key` null = whole instance, else one
  calendar (`calendars.id`) or one Google task list; grantees see only the items shared with them.
- The Shared area (`GET /sharing`) lists shared with me / by me. Share, permission change, revoke are audited.
- Module routes accept `?instance=<uuid>`; resolve with the central authz helper → owner id.
- No access = 404. Writes need `edit`. Connecting accounts/credentials/sharing = owner only.
- System modules (server, apps, admin) = `role: admin` only.

## Conventions
- API routes live under `apps/web/src/app/api/v1/**/route.ts` and wrap handlers in
  `withModule(request, module, need, ...)` (shareable modules), `withAdmin(...)` (server, apps, admin) or
  `withUser(...)` (per-caller: me, notifications, sharing). 401 when signed out. A route test fails if none is used. Request bodies are validated with zod.
- `/server` routes use `withServerAdmin` (403 for members, ADR-028); `/apps` and `/admin` keep `withAdmin` (404).
- Server page: charts are `components/time-chart.tsx` (touch, zoom, live; maths in `time-window.ts`), finance keeps `line-chart.tsx`.
  Host jobs are followed by `server/follow-job.ts` (web) and `data/repo/ServerJobTracker.kt` (Android): an outage during a job is expected, never an error.
- Android: bottom-bar pages swipe sideways (`ui/TabSwipe.kt`; finger moves right = next tab, in every language). Anything inside a page that
  needs a sideways drag must consume it (`detectHorizontalDragGestures`; server charts: `ChartGestures.kt`), or the page turns.
- Android pull to refresh (`ui/PullRefresh.kt`, every page): spinner + the looping N over the page + one `VIRTUAL_KEY` tap at the threshold.
  All three are wanted by the owner; `PullRefreshTest` (Robolectric, `androidHostTest`) checks them. A read outside `cached()` needs `repo.tracked { }`, or the loader leaves too early.
- Colours have one meaning each ("orange is the spark": selection, main action, live/attention only);
  numbers in `font-mono tabular-nums`; money only via `lib/money.tsx`. See `docs/design-tokens.md` (ADR-019).
  Calendar events draw `colorId` with the `event-N` tokens; interactive surfaces take the `glow` class (ADR-019a).
- Every user-visible string comes from `packages/core/messages/*.json`. Hebrew is the
  default locale and RTL. Use logical CSS (`ms-/me-/ps-/pe-/start/end`), never left/right.
- A screen's mode (tab, filter, open list, view switch) is remembered on the device (ADR-026): web `useRemembered`
  (`components/use-remembered.ts`), Android `rememberChoice` (`ui/Remembered.kt`), not `useState`/`remember`.
  The phone's bottom bar is RTL in every language; do not mirror it.
- Domain logic goes in `packages/core`, not in route handlers.
- Comments explain *why*, in plain English.
- Conventional commits (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`, `ci:`).
- Branch per work package → architect review → merge to `main`.

## Rules (from the owner — always apply)
1. The panel is reachable from the internet only as `nexus.<domain>` through Cloudflare Tunnel, gated by a device client certificate (WAF mTLS rule; Access bypass) (ADR-023/024), or directly over Tailscale (Caddy + split DNS on the server's tailnet address). No router ports, no other public path. Never weaken the WAF certificate rule, the Access policies, or widen the `/api/v1/*` exemption without the owner.
2. Never modify the live stack or live DB. A copy of the live DB may be restored into the
   dev stack only, to test migrations; delete the dump afterwards.
3. Stop and ask before: first push to GitHub; any network/infra change (DNS, reverse proxy,
   certs, firewall, VPN, router); deploying over the live instance; deleting data; touching
   the live DB; changing Home Assistant or printer settings; spending money; an error still
   unresolved after 2 attempts.
4. Never commit or print secret values, real personal/financial data, or keys.
5. Migrate existing data; never reset it. Existing pages must keep working.
6. No paid services. Every new dependency must be well maintained and justified in one line.
7. Deliver the agreed scope only; anything extra needs an ADR in `docs/PLAN.md`.
8. Rotate no credentials without asking.
9. The owner is an IT/infra person, not a developer: docs must teach how things work.

## Deploys, backups and restore (from the owner — always apply)
Guide: `docs/deploy/backup-and-restore.md`.
1. Before every deploy to the live install: a **verified backup** (`scripts/backup-live.sh` must print
   `Verified`) and a **pushed git tag** of the live commit (`deploy-YYYYMMDD-HHMM`). No verified backup
   or no pushed tag, no deploy.
2. Keep at most 3 backups in `~/nexus-backups/`. Delete older ones only after the new one is verified,
   and only backups this process created (folders holding `.made-by-backup-live`; the script does this).
3. Keep the repo and the backup folder tidy; how to restore code (check out the tag, rebuild) and data
   (`pg_restore --clean` from `db.dump`) is documented in the guide and must stay current.
4. Never commit secrets, `.env` files, dumps or any live data to git.

## Security (ADR-014, WP2)
- `apps/web/src/proxy.ts` (Next 16 "middleware"): CSRF origin check, `/api/v1` rate limit, CSP with nonce + security headers. Logic and unit tests live in `packages/core/src/{security,rate-limit}.ts`.
- Mobile sign-in (ADR-025): in-app `POST /api/v1/auth/mobile/login` (e-mail + password) → optional `/api/v1/auth/mobile/login/two-factor` (TOTP or backup code) → bearer session. The old PKCE endpoints (`/oauth/mobile/authorize`, `/oauth/mobile/decision`, `POST /api/v1/auth/mobile/token`) still exist server-side. `docs/security-model.md`, `docs/asvs-l2.md`.
- New sensitive action? add `audit(request, user.id, action, target)` (`lib/http.ts`) and the action name to `AuditAction`.

## Naming
- Product/repo name: Nexus. Default Compose project: `nexus`.
- The live install keeps `COMPOSE_PROJECT_NAME=home-panel` so it keeps its DB volume
  `home-panel_db-data` and container names. Internal identifiers kept on purpose:
  `@panel/*` package names, the `home-panel.app` container label (marks apps already
  installed by the app store), icon slug `home-panel`.

## Key decisions
See `docs/PLAN.md` (ADRs) and `docs/PROGRESS.md` (log of decisions made autonomously).
