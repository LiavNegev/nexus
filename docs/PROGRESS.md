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
