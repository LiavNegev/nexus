# Environment reference

Every variable Nexus reads, which service uses it, its default, and whether it is required or secret. Values live in `.env` next to `docker-compose.yml`. For a guided explanation see the [self-hosting guide](self-hosting.md#the-env-walkthrough).

Service names are the Compose services: `db`, `migrate`, `web`, `worker`, `docker-proxy`, `app-agent`. "Compose" means Compose itself reads it (for example to name things) and does not pass it into a container.

## Variables you set in `.env`

| Variable | Read by | Default | Required | Secret |
|---|---|---|---|---|
| `POSTGRES_PASSWORD` | `db` (sets the `panel` user's password on first start); `migrate`, `web`, `worker` (inside `DATABASE_URL`) | none | Yes | Yes |
| `BETTER_AUTH_SECRET` | `web` | none | Yes | Yes |
| `APP_ENCRYPTION_KEY` | `migrate`, `web`, `worker` | none | Yes | Yes |
| `APP_AGENT_DB_PASSWORD` | `migrate` (sets the `panel_agent` role's password), `app-agent` (logs in with it) | empty | For the app store (at least 16 characters) | Yes |
| `PANEL_URL` | `web` (as `BETTER_AUTH_URL`) | none | Yes | No |
| `PANEL_TRUSTED_ORIGINS` | `web` | empty | No | No |
| `GOOGLE_CLIENT_ID` | `migrate`, `web`, `worker` | empty | No | No (but keep private) |
| `GOOGLE_CLIENT_SECRET` | `migrate`, `web`, `worker` | empty | No | Yes |
| `TRUSTED_PROXY_IPS` | `web` | empty | No | No |
| `PANEL_BIND` | Compose (host side of the `web` port mapping) | `0.0.0.0` | No | No |
| `PANEL_PORT` | Compose (host side of the `web` port mapping) | `3080` | No | No |
| `NEXUS_VERSION` | Compose (image tag for `web`, `worker`, `agent` images) | `latest` | No | No |
| `TZ` | `migrate`, `web`, `worker`, `app-agent` | `Asia/Jerusalem` | No | No |
| `COMPOSE_PROJECT_NAME` | Compose (project name); `migrate`, `web`, `worker` and `app-agent` receive it as `PANEL_COMPOSE_PROJECT` | `nexus` | No | No |
| `PANEL_APPS_ROOT` | `app-agent` (also bind-mounted at the same path) | `/opt/panel-apps` | No | No |
| `NEXUS_HOST_SOCKET_DIR` | `web` (folder of the host service's socket, [deploy/host-service.md](../deploy/host-service.md)) | `/run/nexus-host` | No | No |
| `PANEL_APPS_CONTAINER_PREFIX` | `app-agent` (as `APPS_CONTAINER_PREFIX`) | empty | No | No |
| `PANEL_MEDIA_UID` | `app-agent` (as `APPS_MEDIA_UID`) | `1000` | No | No |
| `PANEL_MEDIA_GID` | `app-agent` (as `APPS_MEDIA_GID`) | `1000` | No | No |
| `SMTP_URL` | `migrate`, `web`, `worker` | empty | No | Yes |
| `SMTP_FROM` | `migrate`, `web`, `worker` | empty | No | No |
| `FEATURE_GOOGLE_LOGIN` | `web` reads it, but see the note below | unset (off) | No | No |

Notes:

- `PANEL_URL` should be the address you normally type. Add every other address to `PANEL_TRUSTED_ORIGINS` (comma-separated). Requests that change data from an address in neither list are refused with `403 csrf`.
- `TRUSTED_PROXY_IPS` (comma-separated IPs or CIDR ranges): the proxies on the Docker host, such as the Cloudflare Tunnel connector or Tailscale serve, whose `CF-Connecting-IP` / `X-Forwarded-For` Nexus believes for rate limits and the audit log. Anything else is judged by the address that actually connected. Empty means no proxy is trusted: behind a proxy every visitor then shares one rate-limit bucket. How to find the value: [deploy/cloudflare.md](../deploy/cloudflare.md).
- `PANEL_URL` with `https://` turns on Secure session cookies; plain-http browser sign-in on another address then stops working (see [deploy/cloudflare.md](../deploy/cloudflare.md)).
- `SMTP_URL` and `SMTP_FROM` (both needed) turn on the confirmation e-mail for an e-mail address change; see [settings.md](../settings.md). Without them nothing is sent.
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are commented out in `.env.example`. Setup steps are in [google-oauth.md](../google-oauth.md).
- `FEATURE_GOOGLE_LOGIN`: `.env.example` lists it, and the web code checks for the value `true`. The current `docker-compose.yml` does not pass this variable into the `web` container, so setting it in `.env` alone has no effect. This is reported to the architect; until it is resolved, do not rely on it.
- `COMPOSE_PROJECT_NAME`: an install that started as `home-panel` must keep `COMPOSE_PROJECT_NAME=home-panel`, or Docker creates a new, empty database volume.

## Image overrides (advanced)

Read by Compose only, to choose which image each service runs. Normally you set `NEXUS_VERSION` instead.

| Variable | Default |
|---|---|
| `NEXUS_WEB_IMAGE` | `ghcr.io/liavnegev/nexus-web:${NEXUS_VERSION:-latest}` |
| `NEXUS_WORKER_IMAGE` | `ghcr.io/liavnegev/nexus-worker:${NEXUS_VERSION:-latest}` |
| `NEXUS_AGENT_IMAGE` | `ghcr.io/liavnegev/nexus-agent:${NEXUS_VERSION:-latest}` |

## Set by Compose inside the containers (do not put these in `.env`)

| Variable | Value | Service(s) |
|---|---|---|
| `DATABASE_URL` | `postgres://panel:<POSTGRES_PASSWORD>@db:5432/panel` | `migrate`, `web`, `worker` |
| `DATABASE_URL` (agent) | `postgres://panel_agent:<APP_AGENT_DB_PASSWORD>@db:5432/panel` | `app-agent` |
| `DOCKER_API_URL` | `http://docker-proxy:2375` | `migrate`, `web`, `worker` |
| `PANEL_COMPOSE_PROJECT` | your `COMPOSE_PROJECT_NAME`; containers of this stack are shown but cannot be stopped from the panel | `migrate`, `web`, `worker`, `app-agent` |
| `BETTER_AUTH_URL` | `PANEL_URL` | `web` |
| `APPS_ROOT`, `APPS_CONTAINER_PREFIX`, `AGENT_IMAGE`, `APPS_MEDIA_UID`, `APPS_MEDIA_GID` | from the `PANEL_*` variables above and the agent image | `app-agent` |

## Development-only

| Variable | Where | Meaning |
|---|---|---|
| `DOCKER_PROXY_READONLY` | `docker-compose.devstack.yml`, `docker-proxy` | `true` makes the proxy refuse start/stop/restart. Used only by the dev stack. |
| `TEST_DATABASE_URL` | your shell, for `pnpm test:api` | Connection URL of a throwaway Postgres for HTTP tests. See [CONTRIBUTING.md](../../CONTRIBUTING.md). |

The dev stack's own `.env` must set `COMPOSE_PROJECT_NAME=nexus-v2dev` and `PANEL_PORT=3180`.

## How to generate secrets

| For | Command |
|---|---|
| `POSTGRES_PASSWORD`, `APP_AGENT_DB_PASSWORD` | `openssl rand -hex 24` |
| `BETTER_AUTH_SECRET` | `openssl rand -hex 32` |
| `APP_ENCRYPTION_KEY` | `openssl rand -base64 32` |

Or run `scripts/init-env.sh <panel-url>` once to create a complete `.env`.

## What happens if I change one later?

| Change | Effect |
|---|---|
| `BETTER_AUTH_SECRET` | Everyone is signed out. **Two-step sign-in secrets and backup codes become unreadable**: turn two-step off for those users first (Admin > Users), or they are locked out until an admin resets it. |
| `APP_ENCRYPTION_KEY` | Stored bank logins, Google and Home Assistant tokens become unreadable. You must re-enter them. Change it only on purpose. |
| `POSTGRES_PASSWORD` | The database keeps the password it was first created with, so changing only `.env` breaks the connection. Change it inside Postgres first (`ALTER USER panel PASSWORD '...'`), then in `.env`. |
| `APP_AGENT_DB_PASSWORD` | `migrate` resets the role's password to the new value on the next `docker compose up -d`. |
| `COMPOSE_PROJECT_NAME` | Docker looks for a different volume and network. Do not change it on an existing install. |
