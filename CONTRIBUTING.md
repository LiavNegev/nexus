# Contributing to Nexus

Thanks for helping. This page gets you from a fresh clone to a reviewed change. The project's
rules and conventions are also in [CLAUDE.md](CLAUDE.md); how it fits together is in
[docs/architecture.md](docs/architecture.md).

## Set up

You need **Node 24**, **pnpm** (via `corepack enable`; the version is pinned in `package.json`),
**Docker**, and for the Android app **JDK 21** plus the Android SDK
(see [docs/building-the-apk.md](docs/building-the-apk.md)).

```bash
git clone https://github.com/LiavNegev/nexus.git && cd nexus
PUPPETEER_SKIP_DOWNLOAD=true pnpm install --frozen-lockfile   # the bank scraper uses the system Chromium
```

**A throwaway Postgres for tests** (only on 127.0.0.1, separate from any real install):

```bash
docker run -d --name nexus-testdb -e POSTGRES_PASSWORD=test -e POSTGRES_DB=nexus_test \
  -p 127.0.0.1:5434:5432 postgres:17-alpine
export TEST_DATABASE_URL=postgres://postgres:test@127.0.0.1:5434/nexus_test
```

**A full local stack** (its own Compose project, database and port 3180; the Docker proxy is
read-only and the app installer is off, so it can never touch your real containers):

```bash
pnpm devstack up -d --build
pnpm devstack logs -f web
```

## Checks (run all before asking for review; CI runs the same)

| Command | What it checks |
|---|---|
| `pnpm typecheck` | TypeScript in every package |
| `pnpm lint` | ESLint, including the rule that forbids `left`/`right` CSS (use `start`/`end`) |
| `pnpm test` | Unit tests; with `TEST_DATABASE_URL` set, also the database tests |
| `pnpm test:api` | HTTP tests: builds the web app, starts it against a fresh database, checks every endpoint per user and per share |
| `pnpm contract:check` | The OpenAPI contract is valid, the generated types are up to date, the design-token CSS is up to date |
| `pnpm i18n:check` | Hebrew and English have the same keys and placeholders; no hard-coded text in components |
| `cd mobile && ./gradlew :shared:allTests :androidApp:assembleDebug` | Android unit tests and debug APK (only if you touched `mobile/` or a contract) |

## How we work

- **One branch per change**, then a pull request, review, and merge to `main`.
- **Conventional commits:** `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`, `ci:`.
- **Contracts first.** `contracts/openapi.yaml`, `contracts/layout.schema.json`,
  `contracts/design-tokens.json` and the database schema are shared by the web and Android
  apps. Change them deliberately, in their own commit, with the reason in the PR.
- **Domain logic goes in `packages/core`**, not in route handlers.
- **Comments explain *why***, in plain English.
- **Never commit secrets** or real personal or financial data. `.env` is git-ignored; tests use
  synthetic data. CI runs gitleaks.
- **New dependencies** need a one-line justification in the PR (and in `docs/STACK.md`), must
  be well maintained, and must be free.

## Recipe: add an API endpoint

1. **Contract:** describe the path, request and responses in `contracts/openapi.yaml`
   (`x-contract: strict`), then `pnpm contract:types`.
2. **Logic:** write the function in `packages/core` (it receives the *owner's* user id).
3. **Route:** `apps/web/src/app/api/v1/<path>/route.ts`. Wrap the handler:
   - `withModule(request, "<module>", "view" | "edit" | "owner", handler)` for shareable modules.
     It reads `?instance=` and resolves access, and no access becomes `404`.
   - `withAdmin(handler)` for server, apps and admin.
   - `withUser(handler)` for things that belong to the caller (`/me`, notifications).

   Validate the body with zod. Return errors as `{ "error": "snake_case_code" }`.
   The route-guard test fails if a route has no wrapper.
4. **Tests:**
   - a unit or database test for the logic;
   - an HTTP test in `tests/api/` covering the owner, view share, edit share and a stranger.
5. Run every check above.

## Recipe: add a translated string

1. Add the key to **both** `packages/core/messages/en.json` and `he.json`, in the right
   namespace. Hebrew is the default language.
2. Use it with `useTranslations("namespace")` (client) or `getTranslations()` (server).
3. Layout: use logical classes (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`),
   so right-to-left works automatically.
4. `pnpm i18n:check`.

## Recipe: change the database

1. Edit `packages/db/src/schema/*`, then `pnpm db:generate` to create a migration in
   `packages/db/drizzle/`.
2. Migrations must keep existing data: add, backfill, then tighten. Never drop or reset data
   in a migration.
3. Test it on a fresh database (`pnpm test` with `TEST_DATABASE_URL`), and for anything risky,
   on a restored copy of a real dump in a scratch database.

## License

By contributing you agree that your contribution is released under the project's MIT license
([LICENSE](LICENSE)).
