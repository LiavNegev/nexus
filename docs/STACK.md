# The stack, explained for a non-developer

Think of the panel as a small company with departments. Each technology below is one
department or tool; this page says what it does, why it was chosen, and the infra analogy.

## The big picture
```
Browser / phone ──HTTP──▶ web (Next.js) ──SQL──▶ db (PostgreSQL)
                               │                    ▲
                               │                    │ jobs, results
                               ▼                    │
                         docker-proxy ◀── worker ───┘── Google, banks, Home Assistant
                         (Docker API)      app-agent (installs apps)
```
Everything runs as Docker containers described in `docker-compose.yml`, so the whole
system starts with one command and each part is isolated.

## Docker & Docker Compose
- **What**: containers package a program with everything it needs. Compose describes a
  group of containers, their networks and storage in one YAML file.
- **Why**: reproducible installs; `docker compose up -d` brings up the whole panel.
- **Analogy**: VMs, but lightweight; Compose is like a small orchestration playbook.
- Networks marked `internal: true` have no route out — like an isolated VLAN.

## PostgreSQL 17 (the `db` container)
- **What**: the database — every list, event, transaction and setting lives here.
- **Why**: reliable, free, strong data integrity; the industry standard.
- Data sits in the Docker volume `home-panel_db-data`. Back up with `pg_dump` (see
  `docs/backup-restore.md`).

## Node.js 24 and TypeScript
- **Node.js** runs JavaScript on a server (like a runtime/JVM for JS).
- **TypeScript** is JavaScript with types: the compiler catches many mistakes before
  anything runs (`pnpm typecheck`).

## pnpm and the monorepo
- **pnpm** downloads libraries ("dependencies") — like `apt` for a project.
- **Monorepo**: one repository with several programs that share code:
  - `apps/web` — the website and API
  - `apps/worker` — background jobs
  - `apps/agent` — the app-store installer
  - `packages/db` — database structure
  - `packages/core` — shared business logic and translations
- `pnpm-lock.yaml` pins exact versions so every build is identical.

## Next.js + React (the `web` container)
- **React** builds the screens out of reusable components.
- **Next.js** is the web server around React: it renders pages and hosts the API routes
  (`/api/v1/...`) the screens and the future mobile app call.
- **Tailwind CSS** styles the pages with small utility classes.
- **next-intl** provides Hebrew/English text and right-to-left layout.

## better-auth (login)
Handles accounts, password hashing and session cookies. After you log in, the browser holds
a session cookie; every API call checks it. Think of it as the badge reader at the door.

## Drizzle ORM (talking to the database)
Lets the code describe tables in TypeScript (`packages/db/src/schema`) and generates SQL
migration files (`packages/db/drizzle/*.sql`). The `migrate` container applies any new
migration at startup, then exits — like a schema change script that runs before the app.

## pg-boss (background jobs)
A job queue stored inside Postgres. The worker uses it like cron: calendar sync every
5 minutes, bank sync twice a day, etc. No extra service (like Redis) is needed.

## israeli-bank-scrapers + Chromium (finance)
Israeli banks have no public API, so the worker opens a hidden Chrome browser, logs in with
your stored (encrypted) credentials and reads the transactions — like a robot user.

## zod (input checking)
Every request body is checked against a strict shape before use; anything unexpected is
rejected with "400 Bad Request". It is the firewall rule-set for data.

## AES-256-GCM encryption (`packages/core/src/crypto.ts`)
Bank logins and Google tokens are encrypted before they are written to the database. The
key lives only in `.env` (`APP_ENCRYPTION_KEY`). A stolen database backup alone is useless.

## docker-proxy and app-agent (why two "special" containers)
Access to the Docker socket = root on the host. So only two small containers get it:
- `docker-proxy` forwards an allow-list (read stats/logs, start/stop/restart) and refuses
  everything else; the web app talks to it, never to the socket.
- `app-agent` installs apps only from a catalog built into its image, with its own
  database login that can touch only the app-store tables.

## Vitest (tests)
Automated checks of the logic (`pnpm test`). 306 tests at the start of v2.

## Tailscale (how you reach it from outside)
Your VPN. `tailscale serve` already publishes the panel over HTTPS on your tailnet only —
not on the internet.

---
*v2 additions (OpenAPI, Kotlin Multiplatform, GitHub Actions, GHCR, Home Assistant) are
explained in the "v2 additions" section below once built.*

## v2 additions

What v2 added, each with the one-line reason it earns its place. All are free and actively
maintained.

**Server and web**

| Addition | Version | Why |
|---|---|---|
| better-auth `bearer()` plugin | (part of better-auth 1.7) | Lets the Android app use a normal session as a token, without a second login system. |
| better-auth Google provider | (part of better-auth 1.7) | Optional "Sign in with Google" with state + PKCE handled by the library ([google-oauth.md](google-oauth.md)). |
| better-auth `twoFactor` plugin | (part of better-auth 1.7) | Optional two-step sign-in with authenticator-app codes and backup codes (ADR-018). |
| `uqr` | 0.1 | Zero-dependency QR encoder (UnJS) for the authenticator setup code; drawn as plain SVG, so the CSP stays strict. |
| `ajv` + `ajv-formats` | 8.x / 3.x | The standard JSON Schema validator: checks every saved space layout against `contracts/layout.schema.json` itself, so the rules live in one file. |

**Contract tooling (developer only, not in the running app)**

| Addition | Version | Why |
|---|---|---|
| `@redocly/cli` | 2.x | Lints the OpenAPI contract (`pnpm contract:lint`). |
| `openapi-typescript` | 7.x | Generates TypeScript types from the contract, so code and contract can't drift (`pnpm contract:check`). |

**Android app (`mobile/`)**

| Addition | Version | Why |
|---|---|---|
| Kotlin Multiplatform + Compose Multiplatform | Kotlin 2.4.21, CMP 1.13.0 | One codebase for the app's logic and screens. Stable on Android and iOS (ADR-007), so iOS can come later. |
| Android Gradle Plugin / Gradle wrapper | AGP 9.5.3 / Gradle 9.9.3 | The standard Android build. The wrapper pins Gradle, so no system install is needed. |
| Ktor client (OkHttp engine) | 3.6.2 | The HTTP client the generated API client targets. |
| kotlinx serialization / coroutines / datetime | 1.13.0 / 1.11.0 / 0.8.0 | JSON, background work and dates in shared code. |
| OpenAPI Generator (Gradle plugin) | 7.28.0 | Generates the app's API client from `contracts/openapi.yaml` at build time. |
| androidx activity-compose, browser, core-ktx | latest stable | App entry point, and Custom Tabs for sign-in in the system browser. |

Not added on purpose:
- **No SQLite / SQLDelight on the phone:** the offline cache stores whole responses in a simple
  file store.
- **No Tink / security-crypto:** the token is encrypted with a key kept in the Android Keystore.
- **No grid or drag library for the space editor:** CSS grid and pointer events keep it small
  and right-to-left aware.
