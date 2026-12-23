# Backing up and restoring the live install

Every deploy to the live install (`~/home-panel`) starts with two safety nets:

1. **A verified backup** of the live data and configuration, made by `scripts/backup-live.sh`.
2. **A git tag** on the commit that was live, `deploy-YYYYMMDD-HHMM`, pushed to GitHub, so the
   code that ran can always be checked out again.

No verified backup and no pushed tag means no deploy.

## What gets backed up, and where

Backups go to `~/nexus-backups/` (outside the repo, never in git). Each one is a folder
`deploy-YYYYMMDD-HHMM/` that only your user can read:

| File | What it is |
|---|---|
| `db.dump` | The whole live database (`pg_dump` custom format, compressed). This is all the app's data: users, lists, finance, nutrition, settings. |
| `env` | The live `.env`. It holds the secrets (database password, auth secret, encryption key). Without the same `APP_ENCRYPTION_KEY`, stored bank and Google credentials cannot be read. |
| `docker-compose.override.yml` | The live install's local Compose changes. |
| `mobile-releases.tar` | The published APKs and `latest.json` (the app's update channel). |
| `VERSION` | The live git commit and the images that were running. |
| `row-counts.txt` | Rows per table, live and in the restored test copy. |
| `SHA256SUMS` | Checksums, to check later that nothing changed: `cd <folder> && sha256sum -c SHA256SUMS`. |
| `VERIFIED` | Written last, only if the restore test passed. A folder without it is not a backup. |

**How it is verified:** the script restores `db.dump` into a throwaway Postgres container (no
network port, deleted afterwards). The restore must finish with no errors and show the same tables,
the same number of applied migrations and the same number of users as the live database.

**How many are kept:** the newest three verified backups made by the script (they hold a hidden
`.made-by-backup-live` file). Older ones are deleted only after a new backup has passed its
check. Anything else in `~/nexus-backups/`, and the older `~/home-panel/backups/`, is never touched.

## Making a backup

```bash
cd ~/dev/home-panel
scripts/backup-live.sh
```

It prints the folder and `Verified: ...`. If it prints `FAILED`, do not deploy; the reason is on
the line (for a failed restore, in `restore-errors.txt` in that folder).

## Tagging the live version

```bash
cd ~/dev/home-panel
live=$(git -C ~/home-panel rev-parse HEAD)
tag=deploy-$(date +%Y%m%d-%H%M)
git tag -a "$tag" "$live" -m "Live before the deploy of $(date -I)"
git push origin "$tag"
```

## Restoring the code (roll back a deploy)

This is the usual fix when a deploy breaks the app. The data is untouched.

```bash
cd ~/home-panel
git fetch --tags origin
git checkout deploy-YYYYMMDD-HHMM     # the tag made before the bad deploy
docker compose up -d --build
```

Check it: `curl -s http://127.0.0.1:3080/api/v1/health` should print `{"status":"ok"...}`. To go
back to following `main` later: `git checkout main && git pull --ff-only`.

A deploy that ran a database migration may need the data restored too (next section), because the
older code may not understand the newer tables. The deploy notes say when a release migrates.

## Restoring the data

This **replaces** the live database with the backup: everything written since the backup is lost.
Only do it when the data itself is damaged or a migration has to be undone.

```bash
B=~/nexus-backups/deploy-YYYYMMDD-HHMM
cd "$B" && sha256sum -c SHA256SUMS          # the files are intact
cd ~/home-panel
docker compose stop web worker app-agent     # nothing writes while restoring
# Replace the database: --clean drops each object before recreating it from the dump.
docker exec -i home-panel-db-1 sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' < "$B/db.dump"
docker compose up -d
```

If the `.env` was lost or changed, put the backup's copy back first (`cp "$B/env" ~/home-panel/.env`),
since the encryption key in it must match the data.

Restoring the published APKs (the update channel):

```bash
tar -C ~ -xf "$B/mobile-releases.tar"       # recreates ~/nexus-mobile-releases
```

## Rules

- Never commit a backup, a `.env` or a dump to git, and never paste them into a chat or ticket.
- Keep `~/nexus-backups/` tidy: only the script's folders, at most three.
