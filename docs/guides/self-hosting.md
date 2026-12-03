# Self-hosting Nexus

**Goal:** run Nexus on a fresh Debian or Ubuntu host, create the first admin, and know how to update it and reach it safely from outside your home.

> **LAN / VPN only.** Never port-forward Nexus on your router and never publish it to the internet. See [What never to do](#what-never-to-do).

## Prerequisites

- A Debian or Ubuntu host (a mini PC, VM or NAS) with a fixed LAN address. This guide uses the placeholder `192.0.2.10`; use your own.
- Shell access with `sudo`.
- About 2 GB of free RAM and a few GB of disk. The worker image contains Chromium for bank scraping, so it is large.
- Outbound internet access to pull images from `ghcr.io`.

## 1. Install Docker

Use Docker's official instructions for your distribution (<https://docs.docker.com/engine/install/>). You need Docker Engine and the **Compose plugin** (`docker compose`, with a space).

Check it:

```bash
docker --version
docker compose version
```

Optional: let your user run Docker without `sudo`.

```bash
sudo usermod -aG docker "$USER"   # log out and back in afterwards
```

*Why?* Nexus is described in one Compose file. One command starts or stops the whole stack.

## 2. Get the files

```bash
git clone https://github.com/LiavNegev/nexus.git
cd nexus
```

You only need `docker-compose.yml`, `.env.example` and `scripts/` to run Nexus. The images come from GitHub Container Registry (`ghcr.io/liavnegev/nexus-web`, `nexus-worker`, `nexus-agent`).

## 3. Create `.env`

Fastest way: the helper script creates `.env` with fresh random secrets and refuses to overwrite an existing file.

```bash
scripts/init-env.sh http://192.0.2.10:3080
```

The first argument is `PANEL_URL`. An optional second argument sets `PANEL_TRUSTED_ORIGINS`.

Manual way:

```bash
cp .env.example .env
chmod 600 .env
openssl rand -hex 24      # use for POSTGRES_PASSWORD
openssl rand -hex 32      # use for BETTER_AUTH_SECRET
openssl rand -base64 32   # use for APP_ENCRYPTION_KEY
openssl rand -hex 24      # use for APP_AGENT_DB_PASSWORD (at least 16 characters)
```

Edit `.env` with your editor and paste each value after its `=`. Never share the real file and never commit it (`.gitignore` already excludes it).

### The `.env` walkthrough

Every variable in `.env.example`, in file order. A shorter lookup table with the services that read each one is in the [environment reference](env-reference.md).

**Secrets**

| Variable | What it is and why | Example | Required? |
|---|---|---|---|
| `POSTGRES_PASSWORD` | Password of the database user `panel`. It is placed inside a connection URL, so use letters and digits only. | output of `openssl rand -hex 24` | Yes |
| `BETTER_AUTH_SECRET` | Signs login sessions and encrypts two-step sign-in secrets. If it changes, everyone is signed out and two-step sign-in must be set up again. | output of `openssl rand -hex 32` | Yes |
| `APP_ENCRYPTION_KEY` | The key that encrypts stored secrets (bank logins, Google and Home Assistant tokens) in the database. 32 random bytes, base64. **If you lose it, those secrets cannot be recovered.** | output of `openssl rand -base64 32` | Yes |
| `APP_AGENT_DB_PASSWORD` | Password of a second, very limited database role used only by the app store installer. At least 16 characters. | output of `openssl rand -hex 24` | Needed for the app store; the `migrate` service sets the role's password from it |

**Addresses**

| Variable | What it is and why | Example | Required? |
|---|---|---|---|
| `PANEL_URL` | The main address you type in the browser: scheme, host and port. Used as the login system's base address. | `http://192.0.2.10:3080` | Yes |
| `PANEL_TRUSTED_ORIGINS` | Other addresses you open the panel at, comma-separated, for example the Tailscale HTTPS name. Needed because write requests from an unknown address are refused (CSRF protection). | `https://<host>.<tailnet>.ts.net:8443` | No (empty), but set it if you use a second address |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | A Google OAuth client for the whole panel (Calendar and Tasks). Commented out by default. Google needs an `https://` address, so one of `PANEL_URL` or `PANEL_TRUSTED_ORIGINS` must be your Tailscale HTTPS address. | see [google-oauth.md](../google-oauth.md) | No |
| `PANEL_BIND` | Which host interface the web port listens on. `0.0.0.0` means all interfaces. Set it to the LAN address (for example `192.0.2.10`) or `127.0.0.1` to narrow it. | `0.0.0.0` | No (default `0.0.0.0`) |
| `PANEL_PORT` | The host port for the panel. The container always listens on 3000 inside. | `3080` | No (default `3080`) |

**Optional**

| Variable | What it is and why | Example | Required? |
|---|---|---|---|
| `NEXUS_VERSION` | Which image version to run. Unset means `latest`. Pin a version so updates happen only when you decide. | `v2.0.0` | No |
| `TZ` | Time zone for the containers. | `Asia/Jerusalem` | No (default `Asia/Jerusalem`) |
| `COMPOSE_PROJECT_NAME` | Prefix for container, network and volume names. Default `nexus`. **If you ever ran an install as `home-panel`, keep `COMPOSE_PROJECT_NAME=home-panel`**, or Docker creates a new, empty database volume. | `nexus` | No |
| `PANEL_APPS_ROOT` | Folder on the host where the app store keeps installed apps. | `/opt/panel-apps` | No (default `/opt/panel-apps`) |
| `PANEL_APPS_CONTAINER_PREFIX` | Prefix for container names the app store creates. Empty means none. | (empty) | No |
| `PANEL_MEDIA_UID`, `PANEL_MEDIA_GID` | User and group id that own media folders created for media apps. Find yours with `id`. | `1000` / `1000` | No (default `1000`) |
| `FEATURE_GOOGLE_LOGIN` | Shows the Google sign-in button once Google login is set up. Leave unset for now. | `true` | No |

Registration is invite-only: there is no sign-up variable. The first user is created at `/setup`; everyone else needs an invite link.

**Check it worked:**

```bash
ls -l .env                              # -rw------- owner only
docker compose config --quiet && echo "compose file is valid"
```

If a required variable is missing, `docker compose config` prints a warning that the variable is not set.

## 4. Start Nexus

```bash
docker compose pull
docker compose up -d
```

Compose starts the services in order: `db` first, then `migrate` (it builds or updates the database tables and exits), then `web`, `worker`, `docker-proxy` and `app-agent`.

**Check it worked:**

```bash
docker compose ps                       # db, web, worker, docker-proxy, app-agent are "running"; migrate is "exited (0)"
docker compose logs migrate             # ends with "Migrations applied"
curl -s http://127.0.0.1:3080/api/v1/health   # {"status":"ok"}
```

## 5. Create the first admin

1. On a computer in your LAN open `http://192.0.2.10:3080/setup`.
2. Enter name, e-mail (for example `you@example.com`) and a password of at least 10 characters.
3. Press **Create user**. You are signed in and you are an **admin**.

After this, `/setup` is closed. To add people, see [Sharing](sharing.md) (Admin page, Invites tab).

*Why only the first user?* An open sign-up page on a panel that controls Docker would be dangerous. Invites are single-use, expire (7 days by default) and can be limited to one e-mail address.

## 6. Ports

| Port | Where | What |
|---|---|---|
| `3080` (`PANEL_PORT`) | host, published by `web` | The panel. Only port Nexus opens on the host. |
| `3000` | inside the `web` container | Where the app listens; mapped from the host port. |
| `5432` | inside the Docker network only | PostgreSQL. Not published to the host. |
| `2375` | inside the internal `docker-api` network only | The Docker allow-list proxy. Not reachable from outside. |

Apps you install from the app store publish their own ports.

## 7. Remote access: Tailscale HTTPS (recommended)

This is "Option A" in [HTTPS_PLAN.md](../HTTPS_PLAN.md). It needs no DNS, certificate, firewall or router change and adds no new service.

Idea: Tailscale (your VPN) gives the host a name like `<host>.<tailnet>.ts.net` and a valid certificate. `tailscale serve` publishes the panel on that name over HTTPS **inside your tailnet only**.

1. Install Tailscale on the host and on your phone and laptop, and sign in to the same tailnet (<https://tailscale.com/kb/1347/installation>).
2. In the Tailscale admin console, enable MagicDNS and HTTPS certificates for your tailnet.
3. On the host, publish the panel. The existing setup uses port 8443 for the HTTPS name. The exact command syntax changes between Tailscale versions, so check `tailscale serve --help`. It looks like this:

   ```bash
   sudo tailscale serve --bg --https=8443 http://127.0.0.1:3080
   tailscale serve status
   ```

4. Tell Nexus about the new address. In `.env`:

   ```bash
   PANEL_TRUSTED_ORIGINS=https://<host>.<tailnet>.ts.net:8443
   ```

   Do **not** use `tailscale funnel`: that publishes to the public internet.
5. Apply it:

   ```bash
   docker compose up -d
   ```

**Check it worked:** from a device on your tailnet, open `https://<host>.<tailnet>.ts.net:8443`. You see the sign-in page with a valid padlock. From a device *not* on your tailnet, the name does not open.

**Why HTTPS?** Passwords and session cookies on plain HTTP can be read by anyone on the same network. Google sign-in and Calendar also require an `https://` address. The Android app should use this address too ([Android guide](android-app.md)).

> The hostname, tailnet name and port are the owner's choice. Treat them as private; do not post them in public places.

## Updating to a new version

Nexus updates are image updates. Database changes are applied for you by the `migrate` service.

1. **Back up first** (a database dump and `.env`): [Backup and restore](backup-restore.md). Keep the dump; it is your rollback.
2. Read the release notes for the new version.
3. Set the version in `.env` (or leave it unset to follow `latest`):

   ```bash
   NEXUS_VERSION=2.1.0
   ```

4. Pull and restart:

   ```bash
   docker compose pull
   docker compose up -d
   ```

**Check it worked:**

```bash
docker compose ps
docker compose logs migrate | tail -n 5      # "Migrations applied"
curl -s http://127.0.0.1:3080/api/v1/health
```

Then sign in and open a few pages. If something is wrong, see [rollback](backup-restore.md#roll-back-to-a-previous-version).

*Why does `migrate` run on every start?* Compose lists `migrate` as a dependency of `web`, `worker`, `docker-proxy` and `app-agent` (`service_completed_successfully`). New versions that change the database ship migration files; `migrate` applies the ones not yet applied, then exits. Applying them again is harmless.

## What never to do

- **Do not port-forward** `PANEL_PORT` (or any Nexus or Home Assistant port) on your router.
- **Do not use `tailscale funnel`**, Cloudflare tunnels or any public reverse proxy in front of Nexus.
- Do not set `PANEL_BIND` to a public interface on a host that sits directly on the internet.
- Do not commit `.env`, paste it into chats or issues, or store it next to your database backup.
- Do not delete the `db-data` volume (for example with `docker compose down -v`). That deletes all your data.
- Do not change `COMPOSE_PROJECT_NAME` on an existing install; it points Docker to a different, empty volume.

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `docker compose up` says a variable is not set | A required value is missing in `.env`. Fill it and run again. |
| `migrate` exits with an error | `docker compose logs migrate`. Usually the database is not ready or `POSTGRES_PASSWORD` was changed after the volume was first created. The database keeps the first password; restore the original value in `.env`. |
| Sign-in loops or write actions return `403` with `csrf` | You opened the panel at an address that is not `PANEL_URL` or in `PANEL_TRUSTED_ORIGINS`. Add it and run `docker compose up -d`. |
| `/setup` says a user already exists | The first admin already exists. Sign in at `/login`. |
| Port 3080 is already in use | Set another `PANEL_PORT` in `.env`. |
| Server page cannot reach Docker | `docker compose ps docker-proxy`; check `docker compose logs docker-proxy`. |
| Images will not pull | Check internet access to `ghcr.io`, and the `NEXUS_VERSION` tag exists. |

## How it works

> **Containers.** `db` stores data. `migrate` upgrades the tables and exits. `web` is the website and API. `worker` runs scheduled jobs. `docker-proxy` and `app-agent` are the only parts that touch the Docker socket. Details in [architecture.md](../architecture.md).
>
> **Secrets.** `.env` is the only place the secrets live. Compose injects them into the containers as environment variables.
>
> **Images.** One `docker/Dockerfile` builds three images (`web`, `worker`, `agent`). `docker-compose.yml` pulls them; `docker-compose.build.yml` builds them from source instead.
