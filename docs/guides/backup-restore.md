# Backup and restore

**Goal:** be able to recover Nexus after a disk failure, a bad update or a mistake, and know how to test that your backups work.

## Prerequisites

- Nexus running with Docker Compose, from the folder that holds `docker-compose.yml` and `.env`. All commands below run there.
- Somewhere to keep backups that is **not** the same disk as the database volume.

## What to back up

| Item | Why | How |
|---|---|---|
| The PostgreSQL database (`panel`) | Every list, event, transaction, share, space and setting. pg-boss job data is in the same database. | `pg_dump` (below) |
| `.env` | Holds all secrets and settings. | Copy the file |
| `APP_ENCRYPTION_KEY` and `BETTER_AUTH_SECRET` inside `.env` | Without `APP_ENCRYPTION_KEY`, stored bank logins and Google and Home Assistant tokens in the database **cannot be decrypted**. They would have to be entered again. Without `BETTER_AUTH_SECRET`, everyone just has to sign in again. | Keep a copy of `.env`, stored **separately** from the database dump |
| `docker-compose.override.yml` (if you made one) | Extra disks for the disk widget. | Copy the file |
| `PANEL_APPS_ROOT` folder (default `/opt/panel-apps`) | Data of apps installed from the app store. Only if you use the app store. | Your usual file backup |

*Why separately?* The dump is useless without the key, and the key is useless without the dump. If one thief finds both in the same place, they have everything. Keep them apart (for example: dumps on a NAS, `.env` in a password manager or an encrypted USB stick).

*Why `pg_dump` and not a copy of the volume?* A dump is consistent while the database runs, works across Postgres minor versions, and is easy to restore into a scratch database for testing.

## 1. Create a backup

The database service is `db`, the user is `panel`, the database is `panel`.

```bash
mkdir -p backups
docker compose exec -T db pg_dump -U panel -d panel -Fc > backups/nexus-$(date +%F-%H%M).dump
ls -lh backups/
```

`-Fc` is the compressed "custom" format. `-T` stops Docker from adding a terminal, which would corrupt the file.

Protect the file, because it contains your data (encrypted secrets, but also everything else):

```bash
chmod 600 backups/*.dump
```

Back up `.env` separately:

```bash
cp -p .env /path/to/other/safe/place/nexus.env
```

**Check it worked:** the file is not empty, and PostgreSQL can read its table of contents.

```bash
docker compose exec -T db pg_restore --list < backups/nexus-2026-12-03-0900.dump | head -n 20
```

(Use your file's real name.)

### Automate it (optional)

A daily cron entry for the user that runs Docker (`crontab -e`). Replace `/home/you/nexus` with your folder:

```cron
15 3 * * * cd /home/you/nexus && docker compose exec -T db pg_dump -U panel -d panel -Fc > backups/nexus-$(date +\%F).dump && find backups -name 'nexus-*.dump' -mtime +14 -delete
```

Copy the `backups` folder off the host as well. A backup that lives only on the failing disk is not a backup.

## 2. Test a restore into a scratch database

Do this once after setting up backups, and again from time to time. It touches only a new database called `scratch`, never your real one.

```bash
docker compose exec -T db createdb -U panel scratch
docker compose exec -T db pg_restore -U panel -d scratch --no-owner < backups/nexus-2026-12-03-0900.dump
docker compose exec -T db psql -U panel -d scratch -c 'select count(*) as users from "user";'
docker compose exec -T db dropdb -U panel scratch
```

**Check it worked:** the `select` prints a count that matches your number of users, and `pg_restore` finishes without errors. Some harmless messages about roles or ownership can appear; real errors mention a failed `COPY` or `CREATE TABLE`.

## 3. Restore into the real database

Use this after data loss or on a new host. **It replaces the current data.**

1. If this is a new host: install Docker, copy your project folder, put your saved `.env` in place (the same `APP_ENCRYPTION_KEY`!), and keep the same `COMPOSE_PROJECT_NAME`.
2. Start only the database:

   ```bash
   docker compose up -d db
   ```

3. Stop everything that uses it:

   ```bash
   docker compose stop web worker app-agent docker-proxy
   ```

4. Recreate an empty database and load the dump. `WITH (FORCE)` disconnects any leftover sessions.

   ```bash
   docker compose exec -T db psql -U panel -d postgres -c 'DROP DATABASE IF EXISTS panel WITH (FORCE);'
   docker compose exec -T db psql -U panel -d postgres -c 'CREATE DATABASE panel OWNER panel;'
   docker compose exec -T db pg_restore -U panel -d panel --no-owner < backups/nexus-2026-12-03-0900.dump
   ```

5. Start everything. The `migrate` service runs first, applies any missing migrations and resets the app agent's database password from `.env`.

   ```bash
   docker compose up -d
   ```

**Check it worked:**

```bash
docker compose ps
docker compose logs migrate | tail -n 3        # "Migrations applied"
curl -s http://127.0.0.1:3080/api/v1/health
```

Sign in and confirm your data and your saved connections (calendar, bank, Home Assistant) work. If connections report errors about decrypting, the `.env` does not have the original `APP_ENCRYPTION_KEY`.

## Roll back to a previous version

When an update goes wrong, return to the old images **and** the old database. Both are needed: a new version may have changed the tables, and the old version cannot read the changed tables.

1. Make sure you have the dump you took **before** the update (the update steps in the [self-hosting guide](self-hosting.md#updating-to-a-new-version) tell you to take it).
2. Set the previous version in `.env`:

   ```bash
   NEXUS_VERSION=v2.0.0     # the version you ran before
   ```

3. Pull those images:

   ```bash
   docker compose pull
   ```

4. Stop the app services, restore the pre-update dump (steps 3 and 4 of "Restore into the real database" above), then start:

   ```bash
   docker compose up -d
   ```

**Check it worked:** `docker compose ps` shows the old images (`docker compose images`), the health URL answers `{"status":"ok"}`, and data written after the dump is gone (expected).

*Why not just run the old image on the new database?* Migrations only go forward. There are no automatic "down" migrations.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| The dump file is 0 bytes | `pg_dump` failed. Run the command without the redirect to see the error. Check `docker compose ps db`. |
| `pg_restore: error: ... already exists` | You restored into a database that already had tables. Drop and recreate it (step 4), or restore into `scratch`. |
| `database "panel" is being accessed by other users` | Stop `web`, `worker`, `app-agent` first; `WITH (FORCE)` needs PostgreSQL 13 or later (Nexus uses 17). |
| After restore, the Docker container list is empty or sign-in fails | `.env` differs from the original. Use the saved `.env`. |
| Bank or Google connection says it cannot decrypt | Wrong `APP_ENCRYPTION_KEY`. If the original key is truly lost, re-enter those credentials. |

## How it works

> **Where data lives.** Everything is in one Postgres database, in the Docker volume `db-data` (named `<COMPOSE_PROJECT_NAME>_db-data` on the host). `docker compose down` keeps the volume. `docker compose down -v` **deletes it**.
>
> **Why the key matters.** Secrets in the database are encrypted with AES-256-GCM using `APP_ENCRYPTION_KEY`. See [architecture.md](../architecture.md#where-secrets-live).
>
> **Roles.** The app store's database role `panel_agent` is not part of a database dump. `migrate` recreates it and sets its password every time it runs.
