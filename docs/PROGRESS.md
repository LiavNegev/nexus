# Progress log

Newest entries at the bottom. "Decision" = made without the owner, can be revisited.

## Phase 0 — Toolchain (2026-12-02) ✅
Installed on the homelab (Debian 13), official sources only:
| Tool | Version | Source |
|---|---|---|
| git | 2.47.3 | already present |
| Docker / Compose | 26.1.5 / 2.26.1 | already present (verified only) |
| GitHub CLI `gh` | 2.106.0 | cli.github.com apt repo |
| Node.js | 24.23.0 | NodeSource apt repo (matches `node:24` in Dockerfile) |
| pnpm | 12.18.0 | corepack (pinned by `packageManager` in package.json) |
| OpenJDK | 21.0.13 headless | Debian apt |
| gitleaks | 8.30.1 | GitHub release binary → `/usr/local/bin` |
| Android cmdline-tools, platform-tools, platform 36, build-tools 36.0.0 | latest | dl.google.com → `~/Android/Sdk`; `ANDROID_HOME` added to `~/.bashrc` |
| jq, unzip | Debian | apt (helpers for the installs) |
Gradle: none installed system-wide — the Android project will use the Gradle wrapper.

**Needs owner action:** `gh auth login` (GitHub CLI, choose HTTPS + browser/device code).

## Phase 1 — Discovery ✅
- Stack is pnpm/TypeScript monorepo: Next.js + better-auth + Drizzle + Postgres 17,
  pg-boss worker, Docker Compose. Details: `docs/CURRENT_STATE.md`, `docs/STACK.md`.
- **Decision:** the live folder `~/home-panel` is the deployment target (built in place by
  Compose). Work happens in a separate copy, `~/dev/home-panel`, so nothing can rebuild or
  change live by accident. The live folder was not modified.
- Finding: the calendar already uses its own UI on the Google API (no iframe). Scope item
  "remove the iframe" is therefore already done; v2 keeps/extends that UI.
- Finding: Tailscale serve already publishes the panel over HTTPS (tailnet only) on a
  `*.ts.net` name — relevant to Google login (see `docs/HTTPS_PLAN.md`).
- Baseline checks: 306 tests pass, typecheck and lint clean.

## Phase 2 — Secure baseline ✅ (waiting at ⛔ Stop 1)
- `git init` in `~/dev/home-panel`, strict `.gitignore`, complete `.env.example`.
- Removed the real LAN IP (2 places) and an e-mail in a log line. Audit: `docs/SECURITY_AUDIT.md`.
- **Decision:** runtime hardening findings (CSRF/Origin, headers, rate limits, admin-only
  infra controls) are scheduled into v2 packages rather than patched into the baseline,
  because they need tests and they are not secrets.
- **Decision:** commits use a neutral local identity until the GitHub account is known, then
  are re-authored to the GitHub "noreply" address before the first push so a personal
  e-mail is never published.

## Phase 3 — v2 plan ✅ (local, not pushed)
- `docs/PLAN.md` (architecture, data model, ADR-001…016, WPs, risks), `docs/HTTPS_PLAN.md`
  (recommends the existing Tailscale HTTPS name — no infra change; still needs Stop 2).
- Verified on kotlinlang.org "Supported platforms" (2026-12-02): Compose Multiplatform
  Stable on Android and iOS → ADR-007.

## ⛔ Stop 1 — approved (2026-12-02)
- Owner approved the audit and the push, named the project **Nexus**, and chose HTTPS
  **Option A** (existing Tailscale HTTPS name — no infra change). Stop 2 is resolved for Option A.
- Commits re-authored to the GitHub noreply address; gitleaks on history clean.
- Public repo created: https://github.com/LiavNegev/nexus — `main` + tag `v0.1.0-baseline` pushed.
- Fix during push: git had no credentials → `gh auth setup-git` (2nd attempt succeeded).

## chore/rename-nexus
- UI title, PWA manifest, offline page, welcome notification, package name → Nexus.
- Compose default project `nexus` (dev: `nexus-dev`); see CLAUDE.md "Naming" for what is
  intentionally kept so the live install keeps its data.

## WP0 — Contracts & dev stack (architect) ✅
Files: `contracts/{openapi.yaml,layout.schema.json,design-tokens.json}`, `redocly.yaml`,
`packages/db/src/schema/{auth.ts,sharing.ts}`, `packages/db/drizzle/0011_v2_sharing.sql`,
`packages/core/src/api/openapi.gen.ts`, `docker-compose.devstack.yml`,
`packages/core/src/docker-allowlist.ts` (+test), `apps/worker/src/docker-proxy.ts`,
`.github/workflows/ci.yml`, `pnpm-workspace.yaml` (security overrides), docs.
- **Decision (ADR-003a):** one instance per user and module; data tables unchanged →
  the live-data migration is additive only.
- Dev stack running: project `nexus-v2dev`, port 3180, migration 0011 applied on an empty DB,
  Docker proxy confirmed read-only, app agent disabled. Live containers untouched.
- Tests: 308 passed (2 new read-only proxy tests); typecheck clean; OpenAPI valid
  (40 warnings, all on `loose` v1 paths); `pnpm audit --audit-level high` passes.
- Dev deps added: `@redocly/cli` (OpenAPI lint, industry standard),
  `openapi-typescript` (TS types from the spec, zero runtime).
- **Decision:** the contract is strict for all v2 endpoints and everything the Android app
  uses; v1-only endpoints are `loose` until the package touching them tightens them.

## Authz core (architect, shared contract) ✅
Files: `packages/core/src/authz.ts`, `packages/core/src/authz.db.test.ts`,
`packages/db/src/testing.ts`, `apps/web/src/lib/{auth.ts,session.ts}`.
- `resolveAccess(db, callerId, module, instanceId, need)` → `{ownerId, access}` or null (→404);
  `withModule(request, module, need, handler)` / `withAdmin(handler)` for routes.
- better-auth exposes `role/locale/theme` on the session (`input: false`), and creates the
  module instances for every new user.
- Test DB: local container `nexus-testdb` on 127.0.0.1:5434 (dev only);
  `TEST_DATABASE_URL=postgres://postgres:test@127.0.0.1:5434/nexus_test`.
- Tests: 13 new DB-backed authorization tests (own/edit/view/none, independent shares,
  wrong-module ids, malformed ids, revoke) — all pass; 308 unit tests pass.

## docs/integrations/bambu.md (architect) ✅
- Facts from the ha-bambulab README/docs (firmware A1 01.05.00.00 restriction; controls need
  LAN + Developer Mode/unsigned MQTT; camera needs IP on A1). Bambu's wiki was unreachable
  (HTTP 402), so the on-printer menu path is written generically with a pointer to verify.

## Wave 1 launched (Sonnet subagents, worktrees under ~/dev/wt)
- WP1 auth & sharing (`feat/wp1-auth-sharing`), WP4 Home Assistant (`feat/wp4-smart-home`),
  WP8 Android (`feat/wp8-android`). Disjoint scopes; messages JSON namespaces split.
- CI workflow held in `~/dev/nexus-pending/ci.yml` until the GitHub token has the `workflow`
  scope (owner action: `gh auth refresh -h github.com -s workflow`).

## WP9 part 1 — Distribution (architect) ✅
- `docker-compose.yml` now runs published GHCR images by default; `docker-compose.build.yml`
  builds from source (dev stack and git-based deploys). Dev stack rebuilt through it: healthy.
- `release.yml` (tag `v*` → multi-arch amd64/arm64 images to GHCR) written; held in
  `~/dev/nexus-pending/` with `ci.yml` until the token has the `workflow` scope.
- OCI labels in the Dockerfile link images to the repo.
- **Decision:** added an MIT `LICENSE` (a public repo without a license is "all rights
  reserved", which contradicts "anyone can docker compose pull"). Owner may change it.
- Note for the owner: GHCR packages are private on first publish; make them public once
  (GitHub → Packages → package settings) so a clean machine can pull without login.
- Still to do in WP9 part 2: clean-machine test from GHCR images after the first release.

## WP4 — Smart home (Sonnet) ✅ merged PR #6
- Reviewed: routes use withModule (view/edit/owner; lock/unlock owner-only), token encrypted
  and never returned, HA URL validated to origin, redirects not followed, SSE cleanup.
- Tests 362 passed (incl. DB + fake-HA integration), typecheck, lint, contract, build, gitleaks.
- Agent decisions accepted: domain allow-list for display; brightness 0 = turn_off; GET
  connection pings HA (4 s) and caches status; lock/unlock by edit-share → 404.
- Architect contract change: `Entity.attributes` open object; error codes documented.
- Not yet tested against the real Home Assistant (needs the owner's token in the dev panel).

## WP1 — Auth & sharing (Sonnet) ✅ merged PR #7
- Reviewed: every route guarded (+ route-guard test), invites hashed/single-use/atomic,
  instances created for invited users, sign-up closed after first user (first = admin),
  owner-only actions correct, no caller-id leaks in module routes.
- Rebased on main (package.json conflicts resolved by architect).
- Tests: 379 unit/DB + **45 HTTP-level API tests** (owner/edit/view/stranger per module,
  cross-module ids, admin-only, invite single-use and e-mail restriction, last admin,
  leave/revoke) — all pass. typecheck, lint, contract, gitleaks clean.
- Accepted decisions: calendar selection & sync need "edit"; finance grantees see Overview
  only; invite accept writes user+account itself (better-auth hasher) then signs in.
- Follow-ups recorded: rate limits + CSRF (WP2); theme from user row (WP7); Share button
  and banner on smart-home/printer pages (architect after WP5); Google sign-up must go
  through invites (WP3).

## WP5 — Printer (Sonnet) ✅ merged PR #9
- Status from ha-bambulab entities (suffix table in `packages/core/src/printer/bambu.ts`),
  capability-gated pause/resume/stop (button entity present + available + state allows).
- Architect changes: HA token decrypted only inside the HA client (new
  `HaClient.cameraSnapshot`); Share button + "shared by" banner on smart-home and printer
  pages; both modules marked active; contract 400s documented.
- Tests 421 + 45 API pass. Not verified against the real printer's entity names.

## WP8 — Android app (Sonnet) ✅ merged PR #10
- KMP + Compose Multiplatform; client generated from the contract at build time; PKCE +
  Custom Tabs; Keystore-encrypted token; offline cache; all block renderers; he/en RTL.
- Versions: Kotlin 2.4.21, CMP 1.13.0, AGP 9.5.3, Gradle 9.9.3. compileSdk 37.1 (needed by
  Compose 1.13 / androidx), target 36, min 26. SDK installs: platforms;android-37.0, 37.1.
- Architect re-ran a clean build on current main: OK, 33/33 tests, APK 15.5 MB →
  `dist/nexus-debug.apk` (git-ignored). Contract: `info.summary` moved into description.
- Not yet run on a device; needs WP2's mobile sign-in endpoints.

## Wave 3 launched
- WP2 security + mobile auth, WP6 custom spaces, WP3a Google Tasks + env OAuth client.
- Google *sign-in* (WP3b) deferred until WP2 merges (both edit `lib/auth.ts`).

## WP2 — Security hardening + mobile sign-in (Sonnet) ✅ merged PR #11
- proxy.ts: CSRF (Origin/Sec-Fetch-Site; bearer exempt), CSP nonce + strict-dynamic, security
  headers, HSTS only over https, 600/min API limit; auth 8/min, invites 10/min, mobile token
  10/min. Audit log for auth/finance/calendar/smart-home/containers/apps. better-auth OAuth
  tokens encrypted (id token via hook). Min password 10. Mobile PKCE flow (ADR-008).
- Architect review: rebase (messages JSON resolved by a deep-merge helper,
  `~/dev/nexus-tools/merge-json-conflict.py`); 446 unit/DB + 81 API tests pass.
- **Real-browser CSP check:** headless Chromium + Puppeteer (from the dev worker image) on a
  scratch DB: React hydrates on /setup, /login, mobile consent and all 10 panel pages with no
  console errors; JS-disabled control correctly not hydrated. Scratch DB dropped afterwards.
- Contract: 429 Retry-After header, mobile token error codes, CSRF 403.
- Accepted gaps (in `docs/asvs-l2.md`): no per-account lockout/2FA, in-memory limits (single
  web process), X-Forwarded-For trusted (web port is LAN-only).
- CI (pending `workflow` scope): now adds Postgres service + `test:api`, web build, Android
  job (tests + APK artifact), OSV-Scanner.

## WP7 launched (i18n per user, tokens → CSS, dark mode). WP6, WP3a still running.

## Migration rehearsal on a live-DB copy ✅ (2026-12-02)
- Read-only `pg_dump` of live → restored into the test container only → migration 0011 applied
  in 1.3 s. All 28 existing tables keep identical row counts; 7 new tables; 7 instances for the
  one user; role=admin, theme=system, locale NULL (cookie keeps deciding). v2 web on the copy:
  all 10 existing pages render the real data with no browser/server errors.
- Copy DB dropped and dump deleted afterwards.

## WP6 — Custom spaces (Sonnet) ✅ merged PR #12
- Real-browser editor test (he RTL + en LTR): drag/resize saved exactly, overlap refused.
- Rebase lesson: JSON conflict helper is now a 3-way merge plus a revert checker
  (`~/dev/nexus-tools/`); it caught and fixed a reverted password hint.

## WP3a — Google Tasks + env OAuth client (Sonnet) ✅ merged PR #14
## WP7 — i18n per user, design tokens → CSS, dark mode (Sonnet) ✅ merged PR #15
## Architect follow-ups ✅ merged PR #16
- Live Tasks widget for spaces (`tasks.list`), calendar connect labels translated, page titles,
  DB test for the Tasks store against the fake Google.
## WP3b — Sign in with Google (Sonnet, finished by architect) ✅ merged PR #17
- Flag-gated (`FEATURE_GOOGLE_LOGIN`, https only); existing users and invitees only; unlink needs
  a password; audit lines. Found and fixed: better-auth disables its origin checks when `TEST`
  is set, so they are now pinned on.
## WP10 — Docs for a non-developer (Sonnet, finished by architect) ✅ merged PR #18

## Owner feedback (2026-12-03)
- The owner saw no change in the app they use: all v2 work lived in the test copy
  (`~/dev/home-panel` + the `nexus-v2dev` stack). Agreed: the copy stays the test environment,
  and everything is deployed into the real `~/home-panel`. "Nexus" is only the GitHub name.
- Chat replies in English only (Hebrew text garbles their terminal).

## Final verification on main (46ab266) ✅
- typecheck 0, lint 0, i18n check, contract check: pass
- `pnpm test` 544/544, `pnpm test:api` 124/124, Android 33/33 + debug APK
- `pnpm audit --prod`: 0 high (2 known highs ignored with reasons, 1 moderate)
- gitleaks: clean

## Deployed v2 into ~/home-panel ✅ (2026-12-03)
- Backup first, in `~/home-panel-backup-2026-12-03/` (mode 700):
  - `panel-v1.dump`, a `pg_dump -Fc` of the live DB;
  - `home-panel-folder.tgz` (includes `.env`);
  - exact per-table row counts;
  - images re-tagged `home-panel-{web,worker,agent}:v1-backup`.
- `~/home-panel` is now a git checkout of `LiavNegev/nexus` main. `.env`,
  `docker-compose.override.yml` and `.claude` were kept.
- Two lines were added to `.env`:
  - `COMPOSE_PROJECT_NAME=home-panel`, so the existing `home-panel_db-data` volume is used;
  - `COMPOSE_FILE=docker-compose.yml:docker-compose.build.yml:docker-compose.override.yml`,
    which builds from the checkout, so no GHCR release is needed.
- Migration 0011 applied. Every v1 table kept its exact row count; the new tables were added;
  7 module instances were backfilled.
- Health ok, signed-out API 401, login page hydrates under CSP with no console errors (LAN).
- Test stack `nexus-v2dev` and `nexus-testdb` stopped (volumes kept).

### Rollback (if ever needed)
```bash
cd ~/home-panel && docker compose down          # keeps the volume
for i in web worker agent; do docker tag home-panel-$i:v1-backup home-panel-$i:latest; done
docker compose up -d db
docker compose exec -T db psql -U panel -d postgres -c 'DROP DATABASE panel WITH (FORCE);'
docker compose exec -T db psql -U panel -d postgres -c 'CREATE DATABASE panel OWNER panel;'
docker compose exec -T db pg_restore -U panel -d panel --no-owner < ~/home-panel-backup-2026-12-03/panel-v1.dump
cd ~ && mv home-panel home-panel-v2 && tar -xzf home-panel-backup-2026-12-03/home-panel-folder.tgz
cd ~/home-panel && docker compose up -d        # v1 compose, v1 images
```

## CI live + slim images ✅ merged PR #20 (2026-12-03)
- The owner granted the `workflow` scope. All three CI jobs pass: checks + tests, Android,
  secrets + dependency scan.
- CI caught two problems, both fixed:
  - a test-teardown race (pg pool had no error listener);
  - `cross-spawn` 7.0.6, critical, dev only. It is overridden to 7.1.2.
- Owner chose "slim images, then ignore what remains":
  - the worker and agent images now install production dependencies only. Sizes on the live
    host: worker 2.05 → 1.17 GB, agent 1.42 → 0.48 GB;
  - `osv-scanner.toml` ignores 5 findings that can't be reached, with reasons
    (extract-zip ×2, esbuild 0.18, minimatch ×2).
- Deployed to `~/home-panel`. The previous images are kept as `home-panel-*:v2-pre-slim`.
  Health ok; worker jobs, Chromium launch and agent startup verified.

## WP9 part 2 — First release + clean-machine test ✅ (2026-12-03)
- Tag `v2.0.0` → release workflow published `ghcr.io/liavnegev/nexus-{web,worker,agent}` as
  `2.0.0`, `2.0` and `latest` (amd64 + arm64). They are already public, inheriting the repo's
  visibility, so no owner action is needed.
- Clean install from the published images, following the README, in an isolated scratch
  project (own name, port 127.0.0.1:3190, scratch apps folder and prefix). The live panel
  was untouched.
- It found 3 bugs, all fixed in PR #22:
  1. `scripts/init-env.sh` was not executable, so the README's first command failed.
  2. Compose started with blank secrets. The required values now fail fast with a message.
  3. The docs said `NEXUS_VERSION=v2.0.0`; the tags have no `v`.
- Re-run after the fixes:
  - pull → migrate → all services healthy;
  - first admin via `/setup` in a real browser lands on the home page with no errors;
  - after that, `/setup` redirects to login and sign-up returns 403.
- Test project, volume, folder and pulled images removed.

## Two-step sign-in (architect, at the owner's request) (2026-12-03)
- Built with better-auth's `twoFactor` plugin: TOTP plus 10 backup codes, optional per user,
  "trust this device" for 30 days. ADR-018 and `docs/guides/two-factor.md`.
- Closed three gaps in the plugin:
  - Google sign-in skipped the second step;
  - a TOTP code could be replayed for ~90 s (`totp_used_code`, claimed atomically);
  - the audit log had no record of the second step.
- Added an admin "turn off two-step" for lost phones: needs the admin's password, signs the
  user out, audited.
- Migration 0012 is additive: 2 tables and 1 column.
- New dependency: `uqr` (QR as SVG).
- Tests:
  - 5 DB tests (replay claim incl. a race, reset);
  - 13 API tests, with codes computed from the otpauth URI, covering setup, sign-in, replay,
    attempt limit, backup codes, trusted device, disable, admin reset and Google;
  - real-browser walk: Hebrew desktop and English phone, wrong codes, backup code. Full
    suites 549 + 137 green.

## Liav Lab redesign (architect, owner's brief) (2026-12-03)
- Followed `docs/design/redesign-brief.md` (copied from the owner's file) in its order:
  tokens, colour meanings, layout, signature, quality floor. Decision record: ADR-019; the
  colour rules: `docs/design-tokens.md`.
- Every token pair was re-measured. One value was below 4.5:1 for text: light `warning` on
  `warning-soft` (4.42). `warning-soft` became `#FFFBEB` (4.75).
- No new npm dependency. JetBrains Mono comes from `next/font` (downloaded at build time,
  served by the panel).
- Checked in a real browser on a scratch DB with synthetic data:
  - Hebrew and English, dark and light, desktop, phone and 200% zoom;
  - account menu (Escape closes it and returns focus);
  - focus ring ends orange (6.1:1 dark) and Ember (5.2:1 light);
  - LED pulse and all transitions off with reduced motion.
- Found and fixed during the check: Hebrew money mixed "49,000₪" and "49,000 ₪" because Intl
  adds right-to-left marks. `formatMoney` drops them; unit tests cover it.
- Tests: unit, DB and API suites green; Android `:shared:allTests :androidApp:assembleDebug` green.

## Redesign round 2 (architect, owner's feedback) (2026-12-03)
- The owner said round 1 was not what they wanted and removed features they like, and gave
  `docs/design/redesign-brief-2.md`. Followed it in its order. Decision record: ADR-019a.
- Brought back: language and theme buttons in the header, smooth finance curves (with the
  even-spacing helper), and the home modules grid (not named in the brief, but it was the other
  thing round 1 removed).
- Calendar: `colorId` stays the stored value; Nexus colours `event-1..11` in the tokens; chips
  restyled; the phone calendar tab no longer has the Calendar/Tasks switch and does not load tasks.
- The global focus ring moved into the CSS base layer, so component classes can override it. One
  element (space editor block) had an `outline-none` that the old rule silently overrode; it was
  removed so its keyboard focus still shows.
- No new dependency. Checked in a real browser on a scratch DB with synthetic calendar and finance
  data: Hebrew and English, dark and light, desktop and phone; cursor glow with an emulated mouse;
  keyboard focus on menu items shows the glow, not an outline box.

## Module briefs (builder, ADR-020) (2026-12-04)
- Every module now has a short "brief" card on the home page, built in `packages/core/src/briefs/`
  and served by `GET /api/v1/briefs` (tiles) and `GET /api/v1/briefs/{module}`. The calendar card
  was the pattern; it now reads from its brief. The same card is a space widget (`brief` block).
- Same authorisation as widgets; every integration failure becomes a status and a reason, never a
  500. Each card loads itself in the browser, so one slow module cannot block the home page.
- Decisions made on the way: the server brief counts a container as "down" only when it restarts,
  is unhealthy, or exited with a real error (a finished one-shot job such as `migrate` is normal);
  finance "spending" is card spending (bank expenses only when there are no card accounts, to not
  count the card bill twice); tasks look at the first 8 lists; the finance widget's summary moved
  to `finance-summary.ts` so the widget and the brief share it. No new dependency.
- Explained for the owner in `docs/briefs.md`.

## Settings page (ADR-021) (2026-12-04)
- `/settings` replaces `/account`: Account (name, username, e-mail, password, two-step, Google),
  Display (language, theme, 24h/12h, numeric date order, week start) and, for admins,
  Registration (open / invite only / closed) with the invite list. How-to: `docs/settings.md`.
- Decisions where the spec left room:
  - E-mail change without SMTP applies at once and sets `emailVerified=false` (nobody proved the
    address); with SMTP, opening the link sets it `true`.
  - A password change returns a fresh session for the caller: better-auth's
    `revokeOtherSessions` deletes every session, including the current one, and issues a new one,
    so the route forwards that new cookie (and the bearer header for the app).
  - `POST /register` signs up through better-auth inside an in-process scope
    (`runAsRegistration`); the user-create hook allows a member only inside that scope and only
    while the mode is `open`, so `/api/auth/sign-up/email` stays shut.
  - `closed` makes invite acceptance answer 403 `registration_closed` (the contract lists no 403
    for `acceptInvite`; the extra status is additive). The Google invite path fails with
    `REGISTRATION_CLOSED`, shown on the login page.
  - Password strength is only enforced on registration and password change; setup and invite
    accept keep their existing 10-character rule.
  - Display prefs reach client components through `DisplayPrefsProvider` (panel layout). The home
    page and widgets (other builder's files) still use the fixed 24h clock; they can switch to
    `useDisplayPrefs()` / `useTimeFormat()` later.
- New dependency: `nodemailer` (+ `@types/nodemailer`) in `packages/core`: the standard, actively
  maintained Node mailer, needed to send the optional e-mail-change confirmation over SMTP.

## Android: briefs and settings (2026-12-04)
- Home shows the module briefs (`ui/Briefs.kt`) above the spaces, replacing the "Shared with me"
  and module lists, as on the web home page. Each card has its own refresh timer
  (`refreshSeconds`), loading / error-with-retry / "Not connected yet" states, the "Shared by X"
  label, and finances hidden until tapped. `brief` is also a space widget type.
- Settings (`ui/Settings.kt`): Account (name and username, e-mail, password), Display (language
  and theme stay per phone; time format, numeric dates and week start are saved on the server via
  `PATCH /me`) and, for admins, the registration mode. Times and dates in the app follow the
  display choices (`data/DisplayFormat.kt`).
- Decisions:
  - The generated client now keeps `/admin/settings` (the only admin path the app uses).
  - After a password change the app stores the new token from `set-auth-token`; otherwise the
    server's "sign out everywhere" would sign the app out too. Checked against a real server:
    old token 401, new token 200.
  - Name/username is sent as raw JSON, because removing a username needs an explicit `null` and the
    generated model leaves nulls out.
  - Invite links, two-step sign-in and Google linking stay web-only.
- No new dependency. Not checked on a device or emulator (none on the server, and no KVM access
  for this user); covered by unit tests and a debug APK build.


## Per-item sharing, Spaces removed (2026-12-04, ADR-022)
- Removed Spaces end to end: pages, `/spaces*` and `/widgets/data` routes, widgets, grid/layout/store
  code, `contracts/layout.schema.json` users, translation keys, docs and tests. Briefs stay on the
  home page; `BRIEF_MODULES` moved into `briefs/types.ts`; `ProgressBar` moved to `components/briefs/`.
- Sharing on the existing model (`module_instances` + `shares`). `authz.ts` now returns, for a
  grantee, `base` (whole-instance permission) and `items` (per-item permissions); helpers `itemAccess`,
  `canItem`, `canWholeInstance`, `visibleItems`. The stronger permission wins per item.
- Decisions the spec left open:
  - Writes without permission answer 404, like `withModule` always did (also for item-level denials).
  - Private modules (finance, nutrition, printer) stay `withModule` routes but `resolveAccess` only
    opens them for the owner, so a stray share row grants nothing.
  - `GET /instances/{id}/shares` on a private module is 404, like `/items`.
  - Creating a task list needs edit on the whole instance (a new list is in nobody's item share).
  - Choosing which calendars show (`PATCH /calendar/calendars/{id}`) is now owner-only.
  - Sync (`POST /calendar/sync`) stays edit and returns only the caller's visible calendars.
  - `listInstances().shared` is one entry per instance (strongest permission) even with item shares.
  - Calendar/task writes use a guard callback (`CalendarGuard`) so the check lives in the store;
    the view marks non-editable calendars `writable: false`; task pages use `InstanceView.editableItems`.
  - Task share href is `/tasks?instance=…&list=<id>` (the page opens that list); calendar share href
    is `/calendar?instance=…` (the calendar page shows only shared calendars).
  - Pages poll every 10 s while the tab is visible (shopping 30 s, calendar and tasks 60 s before).
  - The Shared area has no "leave" button (the API supports it); not in the scope.
- Dependencies: removed `ajv` and `ajv-formats` from `packages/core` (only the removed layout
  validator used them); no new ones.
- Not touched: `mobile/` (docs `android-app.md` and `building-the-apk.md` still describe spaces until
  the Android builder updates them).

## 2026-12-04 — Android: spaces removed; mobile sign-in hand-off fixed (branch feat/mobile)
- Android: removed Spaces (Home section, SpaceScreen, layout/widget code, widget write helpers, strings,
  tests). Home = "At a glance" briefs + Settings. `humanize()` moved into `ui/Briefs.kt`.
- Sign-in bug ("Allow does nothing"): Chrome on Android does not open an app from a 303 that follows a
  form POST. `/oauth/mobile/decision` now redirects to the same-origin `/oauth/mobile/return`, which shows
  a "Return to the Nexus app" button (a tap is a fresh gesture) linking to
  `intent://auth?...#Intent;scheme=nexus;package=io.github.liavnegev.nexus;end`, with the plain
  `nexus://auth?...` link as fallback. Deny shows the same page with `access_denied`.
- Decisions: no automatic redirect (button only, simplest and reliable); the page validates its query
  (code base64url, state, only `access_denied`) so nothing raw is echoed; `Cache-Control: no-store` and
  `Referrer-Policy: no-referrer` are set in `proxy.ts` for that path; the `form-action nexus:` CSP exception
  is no longer used and was removed from `proxy.ts` (the option stays in `buildCsp`). The code is single-use,
  PKCE-bound and lives 60 s. The manifest filter (scheme nexus, host auth, BROWSABLE) and the state check in
  `AppController.handleAuthUri` already fit and are unchanged.

## Public URL through Cloudflare: client address, scheme, docs (builder, ADR-023) (2026-12-04)
- **Real client address.** Found that Next's standalone server fills `X-Forwarded-For` with the socket
  peer only when the header is missing, so a client-sent value survives and the old "first hop" in
  `audit.ts` / `clientKey` was forgeable (and behind the tunnel everybody would share one bucket).
  New `packages/core/src/client-ip.ts` plus `apps/web/peer-guard.cjs`, a preload (set with
  `NODE_OPTIONS` in the web image) that writes the TCP peer into `x-nexus-peer`, replacing any client
  value. The peer is the client unless it is in the new `TRUSTED_PROXY_IPS` (IPs/CIDR; default empty);
  then `CF-Connecting-IP`, else the rightmost non-trusted `X-Forwarded-For` hop. Used by the `/api/v1`
  limiter, `rateLimited`, audit, and better-auth (`advanced.ipAddress.ipAddressHeaders` =
  `x-nexus-client-ip`, set by `proxy.ts`). IPv6 clients are limited per /64. Unknown peer (dev) =
  one shared "unknown" bucket.
- **Cookies/origins.** No code change needed: better-auth derives Secure cookies from the https
  `baseURL`, `parsePanelOrigins` already lists PANEL_URL first plus extras, `publicOrigin` honours
  `X-Forwarded-Proto`, Google redirect URIs come from the first https origin. Added tests; documented
  that plain-http browser sign-in on the LAN stops working after cutover (Secure cookies).
- **Public API surface.** The route-guard test now also pins the exact public route list and checks
  the secret-taking ones are rate limited. New limit `apiAnonymous` (120/min per client) for
  `/api/v1` requests without bearer token or session cookie.
- **Docs/config.** `docs/deploy/cloudflare.md` (new), env reference, `.env.example`, compose,
  security model, ASVS rows, Google OAuth. No new dependency.
- Not done: HSTS changes (already sent when `X-Forwarded-Proto` is https); the API test suite could
  not be run in this worktree because the base commit deleted `contracts/layout.schema.json` while
  spaces code still imports it, so `next build` fails; the Compose-network gateway address must be
  read on the real server (`docker network inspect`).

## 2026-12-24 — The full food database, search, units, saved meals (ADR-027)
- Why foods were missing: the first importer (2026-12-21) read only the 280 codes listed by hand in `manifest.json`,
  out of 4,624 foods in the source, and had no branded products. The manifest now only improves names and order.
- Decisions the request left open:
  - Products without calories are skipped; without one of the macros they stay, with 0 there and a visible note.
  - All translated names (7,036 products, 1 Ministry of Health food) are flagged and stored in `translations-off.json`.
  - A saved meal logs as one entry, not one per food; its numbers are the ones it was saved with.
  - Stars on database foods are separate rows (`nutrition_favorites`); own foods keep their `favorite` column.
  - A food offers only the units that can be computed for it, instead of all six greyed out.
  - A barcode nobody knows, or one without calories, opens a new food with the barcode (and name) filled in.
- Fixed on the way: `PATCH /nutrition/foods/{id}` with only some fields cleared the emoji and the unit name.
- Dependencies: none on the server or web.

## 2026-12-24 — Server control, live graphs, APK swipe and signing (ADR-028)
- Host service `nexus-host` with updates (containers, Nexus, cloudflared, Docker, Debian), power, jobs that outlive restarts, and rollback.
  Tested with throwaway containers and a systemd container. A real reboot, shutdown, Docker engine update were never run.
- Web and Android Server pages: updates, job progress that survives an outage, power menu with password, live and zoomable graphs.
- Android: swipe between the bottom-bar pages, the standard refresh spinner with one system haptic tick; finance bar charts read by dragging.
- Signing audit: one key and release builds all along; added the v3 signature, removed FOREGROUND_SERVICE, the publish script checks identity.
  targetSdk stays 36: 37 needs a local-network permission screen first.
- Decisions: folders over 2 GiB or shared are not backed up and need an explicit tick; "Update all" skips those containers.

## 2026-12-28 — Recipes, meals as one food, quantity picker, bottom bar and notifications (ADR-029)
- Migration `0019` only adds columns and tables. Checked over existing rows: they are unchanged, and saved meals become `kind = meal`.
- Nutrition on web and Android: recipes, meals logged by grams or servings, the new quantity picker, view before edit, one-time entries,
  values per 100 g or per unit with conversion, one coloured component for the values in every list.
- "+" on a saved meal adds all of it; a recipe always asks how much.
- Reminders (`reminders.ts`), printer alerts, web push, the order of the bottom bar. Dependency: `web-push` (signing and encryption of browser pushes).
- Server alerts now go to admins only; before, every user got them although only admins can open the Server page.
- Known limits: a typed ingredient counted in units with a weight is kept in grams; no Firebase project, so server and printer alerts reach a
  closed app through a check about every 15 minutes; delivery through the browsers' real push services was not tested before release.

## 2026-12-28 — Pull to refresh in the APK: the logo loader is back, the vibration can be felt
- Loader: `1e73548` (2026-12-24) replaced the N over the page with the standard spinner alone. Now both show, until every read has answered (20 s at most).
- Vibration: the code never stopped asking for it, but asked for `GESTURE_THRESHOLD_ACTIVATE`, Android's faintest effect (TICK). It now asks for `VIRTUAL_KEY`,
  the short click of a key (CLICK), which every Android version has. The phone's touch-feedback setting still decides.
- The Bottom bar and Notifications settings pages did not wait for their data; they do now.
- Test dependencies: Robolectric and Compose's ui-test, to test the touch, the haptic and the loader on the build machine without an emulator.
- Released as APK 0.2.192. The owner confirmed on 2026-12-28 that it works on their phone.
