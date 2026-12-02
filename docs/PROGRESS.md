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
