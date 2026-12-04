# How Nexus works

A tour for someone who runs servers but doesn't write code. For the decisions behind it, see
[PLAN.md](PLAN.md); for each technology, see [STACK.md](STACK.md).

## The containers

Everything runs as one Docker Compose project (`docker-compose.yml`).

| Container | What it does | Talks to |
|---|---|---|
| `db` | PostgreSQL 17. **All** data lives here, in the volume `db-data`. | - |
| `migrate` | Runs once at every start: brings the database schema up to date, then exits. `web`, `worker` and the others wait until it has finished. | `db` |
| `web` | The website **and** the API (`/api/v1/...`) that the browser and the Android app use. It is the only container with a published port (`PANEL_PORT`, default 3080). | `db`, `docker-proxy`, Google, Home Assistant |
| `worker` | Background jobs on a schedule: host and container stats, bank sync, Google Calendar sync, shopping reminders, container image update checks, cleanup. Has no open port. | `db`, `docker-proxy`, Google, banks |
| `docker-proxy` | The only door to Docker for `web` and `worker`. It holds the Docker socket and passes through only an allow-list of read and start/stop calls. Read-only filesystem, no Linux capabilities. | Docker |
| `app-agent` | The app store installer. The only other holder of the Docker socket. It has its own small database login and no network path to `web`. | Docker, `db` (own role) |

Three private networks keep them apart:
- `app` connects the database, `web`, `worker` and `migrate`;
- `docker-api` connects `web`, `worker` and `docker-proxy`;
- `agent-db` connects `app-agent` and the database.

Nothing but `web`'s port is reachable from outside Docker.

## What happens on a request

```mermaid
flowchart LR
  B[Browser<br/>cookie session] --> W
  A[Android app<br/>bearer token] --> W
  W[web: proxy.ts<br/>CSRF, headers, rate limit] --> R[route handler]
  R --> Z{authz.ts<br/>who owns it? shared with you?}
  Z -- no access --> N[404 not found]
  Z -- ok --> S[store in packages/core] --> D[(PostgreSQL)]
```

1. **Who are you?** The browser sends a session cookie. The app sends the same kind of session
   as a "bearer token". Without either: `401`.
2. **Is the request safe?** `proxy.ts` checks:
   - a change request with a cookie must come from the panel's own address (CSRF protection);
   - security headers are added;
   - too many requests from one address get `429`.
3. **May you see this?** Every module request goes through **one** function,
   `packages/core/src/authz.ts`. It answers whether this person owns the module or has it
   shared (view or edit). If not, the answer is "not found", so ids of other people's things
   never leak. The admin areas (server, apps, admin) need the admin role.
4. **Do the work:** the code in `packages/core` reads or writes the owner's data.

A test fails the build if any API route skips step 3 (`apps/web/src/lib/route-guard.test.ts`).

## Where secrets live

| Secret | Where | Protection |
|---|---|---|
| Your password | `account` table | Salted hash (scrypt). It can't be read back. |
| Bank logins, Google tokens, the Home Assistant token | Database | Encrypted with **AES-256-GCM** using `APP_ENCRYPTION_KEY` from `.env` (`packages/core/src/crypto.ts`). |
| Sessions | Database, plus a cookie or the phone's Keystore | Random tokens; cookie is `HttpOnly`. |
| `APP_ENCRYPTION_KEY`, `BETTER_AUTH_SECRET`, DB password | `.env` only | Never committed to git. **Back up `.env` separately.** Without the key, stored credentials can't be decrypted. |

Google, Home Assistant and the banks are only ever contacted **by the server**. Their tokens
never reach a browser or the phone.

## The contract

`contracts/openapi.yaml` describes every API call: its inputs and its answers. The website and
the Android app are both built against it; the app's API client is generated from it.
`pnpm contract:check` (also in CI) fails when the code and the contract drift apart.

One more contract file: `contracts/design-tokens.json` holds colours and spacing for both light
and dark, used by both the web and Android.

## Sharing model in one paragraph

Each person owns one **instance** of each module (their shopping list, their calendar
connection, and so on). A **share** row gives one other person view or edit rights on the whole
instance or on one **item** of it (one calendar, one task list). Only shopping, calendar, tasks and
the smart home can be shared. Data stays stored under the owner, and access is resolved on every
request in `packages/core/src/authz.ts`. Details: ADR-003, ADR-003a and ADR-022 in
[PLAN.md](PLAN.md); the tutorial is [sharing-model.md](sharing-model.md); the user guide is
[guides/sharing.md](guides/sharing.md).

## Glossary

| Term | Meaning |
|---|---|
| **Module** | A feature area: shopping, calendar, tasks, finance, nutrition, smart home, printer (everyone has their own); server, apps, admin (admin-only). |
| **Instance** | One person's copy of a module. Shopping, calendar, tasks and smart home instances can be shared. |
| **Item** | One part of an instance: a single calendar or task list. |
| **Share** | "Person X may view / edit instance Y" (everything in it, or one item). |
| **Contract** | The OpenAPI file that both apps are built against. |
| **Migration** | A numbered SQL file in `packages/db/drizzle/` that changes the database schema. Run automatically by `migrate`; migrations only add, they never reset data. |
| **Bearer token** | A session token sent in a header instead of a cookie (used by the Android app). |
| **PKCE** | A way for the app to prove that the sign-in it started is the one that comes back, so a stolen one-time code is useless. |
| **CSRF** | A trick where another website makes your browser send a request to Nexus. Blocked by checking where a request comes from. |
| **CSP** | Content Security Policy: a browser rule that only Nexus's own scripts may run on its pages. |
