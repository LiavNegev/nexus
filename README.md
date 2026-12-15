# Nexus

Nexus is a self-hosted control panel for your homelab and your daily life. One website (and one Android app) shows your server and containers, shopping list, Google Calendar and Tasks, finances, nutrition, Home Assistant devices and a Bambu 3D printer. It runs in Docker on your own machine, keeps all data in your own PostgreSQL database, and is meant for one household or a small group of trusted people.

Logo files, colours and usage rules: [brand/README.md](brand/README.md).

> **Screenshots:** none are included yet. Add them to `docs/images/` and link them here when you have them.

> **LAN / VPN only. Never expose Nexus to the internet.**
> Do not port-forward it on your router and do not put it behind a public reverse proxy. It controls Docker on your host and stores bank and calendar credentials. Reach it from outside your home only through a VPN such as Tailscale. See [Self-hosting](docs/guides/self-hosting.md) and [Security overview](docs/security-overview.md).

## Features

- **Server and containers:** CPU, memory, disk and temperature; per-container stats, logs, start/stop/restart; image-update checks (admins only).
- **App store:** install apps from a built-in catalog through a locked-down installer (admins only).
- **Shopping, Calendar, Tasks, Finance, Nutrition:** your own data, in your own database. Calendar and Tasks use Google; Finance reads Israeli banks and cards.
- **Smart home and 3D printer:** rooms and devices from Home Assistant; Bambu A1 status through Home Assistant.
- **Sharing:** invite people, then share a module with *view* or *edit* permission. Admins get no automatic access to other people's data.
- **Sign-in:** e-mail and password; optional [two-step sign-in](docs/guides/two-factor.md) with an authenticator app; optionally *Sign in with Google* for invited people (off by default, see [Google setup](docs/google-oauth.md)).
- **Sharing:** everyone has their own full Nexus; share a shopping list, one calendar, one task list or the smart home with a specific person (view or edit), and see it all in the **Shared** area.
- **Android app:** your modules and shared items, sign-in through the browser, offline cache.
- **Hebrew and English**, with right-to-left layout and light/dark themes, chosen per user.
- **Open API:** a documented OpenAPI contract at `contracts/openapi.yaml`.

## Quick start (published images)

You need a Linux host with Docker Engine and the Docker Compose plugin. Full walkthrough: [Self-hosting guide](docs/guides/self-hosting.md).

> The images (`ghcr.io/liavnegev/nexus-web`, `-worker`, `-agent`) are published by the release workflow when a version tag is pushed. Until the first release is out, use [Build from source](#build-from-source).

```bash
git clone https://github.com/LiavNegev/nexus.git
cd nexus
scripts/init-env.sh http://<server-ip>:3080     # creates .env with fresh random secrets
docker compose pull
docker compose up -d
```

If you prefer to fill `.env` by hand, copy `.env.example` to `.env` and generate each secret yourself:

```bash
cp .env.example .env
openssl rand -hex 24      # POSTGRES_PASSWORD and APP_AGENT_DB_PASSWORD (letters and digits only)
openssl rand -hex 32      # BETTER_AUTH_SECRET
openssl rand -base64 32   # APP_ENCRYPTION_KEY
```

Then open `http://<server-ip>:3080/setup`. The first account you create becomes the **admin**. After that, sign-up is closed: everyone else joins through an invite link from the Admin page.

**Back up `.env` now** (especially `APP_ENCRYPTION_KEY`). See [Backup and restore](docs/guides/backup-restore.md).

## Build from source

```bash
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

This builds the `web`, `worker` and `agent` images from this folder instead of pulling them from GitHub Container Registry. Developers: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Documentation

Everything is indexed in [docs/README.md](docs/README.md). The main pages:

| I want to... | Read |
|---|---|
| Install Nexus | [Self-hosting](docs/guides/self-hosting.md), [Environment reference](docs/guides/env-reference.md) |
| Back up, restore, roll back | [Backup and restore](docs/guides/backup-restore.md) |
| Invite people and share | [Sharing](docs/guides/sharing.md) |
| Connect Home Assistant and the printer | [Smart home and printer](docs/guides/smart-home-and-printer.md), [Home Assistant](docs/integrations/home-assistant.md), [Bambu](docs/integrations/bambu.md) |
| Share things with family | [Sharing model](docs/sharing-model.md), [Sharing guide](docs/guides/sharing.md) |
| Use the Android app | [Android app guide](docs/guides/android-app.md), [Building the APK](docs/building-the-apk.md) |
| Set up Google | [Google OAuth](docs/google-oauth.md) |
| Understand how it works | [Architecture](docs/architecture.md), [Stack](docs/STACK.md), [Plan and ADRs](docs/PLAN.md) |
| Check security | [Security overview](docs/security-overview.md), [Security model](docs/security-model.md), [ASVS checklist](docs/asvs-l2.md), [Audit](docs/SECURITY_AUDIT.md) |

## License

MIT. See [LICENSE](LICENSE).

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Work happens on a branch per change, with review before merge.
