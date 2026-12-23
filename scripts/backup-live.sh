#!/usr/bin/env bash
# Backs up the live Nexus install before a deploy, proves the backup can be restored, and keeps at
# most three of its own backups. See docs/deploy/backup-and-restore.md.
#
#   scripts/backup-live.sh            # back up, verify, rotate
#
# What one backup holds (folder $NEXUS_BACKUP_DIR/deploy-YYYYMMDD-HHMM, readable by you only):
#   db.dump              the live database (pg_dump custom format, compressed)
#   env                  the live .env (secrets: never copy this folder into git or a chat)
#   docker-compose.override.yml   when the live install has one
#   mobile-releases.tar  the published APKs and latest.json ($MOBILE_RELEASES_HOST_DIR)
#   VERSION              the live git commit, branch and the images' ids
#   row-counts.txt       rows per table in the live database and in the restored copy
#   SHA256SUMS           checksums of the files above
#   VERIFIED             written last, only when the restore test passed
#
# Verification: the dump is restored into a throwaway Postgres container (no port, removed
# afterwards); it must restore without errors, have the same tables, the same applied migrations
# and the same number of users as the live database. Other row counts are listed for the record
# (the worker keeps writing metrics, so they can differ by a few rows).
#
# Rotation: only folders this script made (they hold .made-by-backup-live) count, the newest three
# verified ones are kept, and older ones are deleted only after the new backup is verified.
set -euo pipefail

LIVE_DIR="${NEXUS_LIVE_DIR:-$HOME/home-panel}"
BACKUP_ROOT="${NEXUS_BACKUP_DIR:-$HOME/nexus-backups}"
KEEP="${NEXUS_BACKUP_KEEP:-3}"
DB_CONTAINER="${NEXUS_DB_CONTAINER:-home-panel-db-1}"
STAMP="$(date +%Y%m%d-%H%M)"
DEST="$BACKUP_ROOT/deploy-$STAMP"
MARK=".made-by-backup-live"

say() { printf '%s\n' "$*"; }
fail() { say "FAILED: $*" >&2; exit 1; }

[ -d "$LIVE_DIR" ] || fail "live folder $LIVE_DIR not found"
docker inspect "$DB_CONTAINER" >/dev/null 2>&1 || fail "database container $DB_CONTAINER not running"
[ -e "$DEST" ] && fail "$DEST already exists (one backup per minute)"

umask 077
mkdir -p "$BACKUP_ROOT"
mkdir "$DEST"
touch "$DEST/$MARK"
say "Backing up to $DEST"

# 1. Database: dumped inside the container (its own credentials), streamed to the host.
docker exec "$DB_CONTAINER" sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$DEST/db.dump"
[ -s "$DEST/db.dump" ] || fail "empty database dump"

# 2. Configuration and the published APKs.
cp "$LIVE_DIR/.env" "$DEST/env"
[ -f "$LIVE_DIR/docker-compose.override.yml" ] && cp "$LIVE_DIR/docker-compose.override.yml" "$DEST/"
releases="$(sed -n 's/^MOBILE_RELEASES_HOST_DIR=//p' "$LIVE_DIR/.env" | tail -n1)"
if [ -n "$releases" ] && [ -d "$releases" ]; then
  tar -C "$(dirname "$releases")" -cf "$DEST/mobile-releases.tar" "$(basename "$releases")"
fi

# 3. Which code and images were live.
{
  echo "commit: $(git -C "$LIVE_DIR" rev-parse HEAD)"
  echo "branch: $(git -C "$LIVE_DIR" rev-parse --abbrev-ref HEAD)"
  echo "subject: $(git -C "$LIVE_DIR" log -1 --format=%s)"
  echo "taken: $(date -Iseconds)"
  echo "images:"
  (cd "$LIVE_DIR" && docker compose images --format '  {{.Service}} {{.Repository}}:{{.Tag}} {{.ID}}' 2>/dev/null || docker compose images)
} > "$DEST/VERSION"

# 4. Restore test in a throwaway container.
# Queries go in on stdin, so their quotes never meet the shell's.
counts_sql="select table_name || ' ' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1;"
migrations_sql="select count(*) from drizzle.__drizzle_migrations;"
live_sql() { docker exec -i "$DB_CONTAINER" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tA -v ON_ERROR_STOP=1'; }
live_counts="$(live_sql <<<"$counts_sql")"
live_migrations="$(live_sql <<<"$migrations_sql")"

check="nexus-backup-check-$STAMP-$$"
cleanup() { docker rm -f -v "$check" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$check" -e POSTGRES_PASSWORD=check -e POSTGRES_DB=restore postgres:17-alpine >/dev/null
# The image starts a temporary server for its first-time setup, then restarts: wait for the end of
# that setup, not just for the first "ready", or the restore can hit the restart.
ready=""
for _ in $(seq 1 90); do
  if docker logs "$check" 2>&1 | grep -q "PostgreSQL init process complete" && docker exec "$check" pg_isready -U postgres -d restore >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
[ -n "$ready" ] || fail "the throwaway Postgres for the restore test did not start"
# The live owner and roles do not exist here; --no-owner/--no-acl restore the data as postgres.
docker exec -i "$check" pg_restore -U postgres -d restore --no-owner --no-acl --exit-on-error < "$DEST/db.dump" 2> "$DEST/restore-errors.txt" \
  || fail "the dump does not restore (see $DEST/restore-errors.txt)"
[ -s "$DEST/restore-errors.txt" ] || rm -f "$DEST/restore-errors.txt"
check_sql() { docker exec -i "$check" psql -U postgres -d restore -tA -v ON_ERROR_STOP=1; }
restored_counts="$(check_sql <<<"$counts_sql")"
restored_migrations="$(check_sql <<<"$migrations_sql")"
cleanup
trap - EXIT

{ echo "# table live restored"; join -a1 -a2 -e missing -o 0,1.2,2.2 <(sort <<<"$live_counts") <(sort <<<"$restored_counts"); } > "$DEST/row-counts.txt"
[ "$(cut -d' ' -f1 <<<"$live_counts")" = "$(cut -d' ' -f1 <<<"$restored_counts")" ] || fail "restored tables differ from live (row-counts.txt)"
[ "$live_migrations" = "$restored_migrations" ] || fail "applied migrations differ: live $live_migrations, restored $restored_migrations"
live_users="$(awk '$1=="user"{print $2}' <<<"$live_counts")"
restored_users="$(awk '$1=="user"{print $2}' <<<"$restored_counts")"
[ "$live_users" = "$restored_users" ] || fail "user count differs: live $live_users, restored $restored_users"
tables="$(wc -l <<<"$restored_counts")"

(cd "$DEST" && sha256sum db.dump env VERSION row-counts.txt $( [ -f docker-compose.override.yml ] && echo docker-compose.override.yml ) $( [ -f mobile-releases.tar ] && echo mobile-releases.tar ) > SHA256SUMS)
echo "verified $(date -Iseconds): restored $tables tables, $restored_migrations migrations, $restored_users users" > "$DEST/VERIFIED"
say "Verified: $(cat "$DEST/VERIFIED")"
say "Size: $(du -sh "$DEST" | cut -f1)"

# 5. Rotation: our own verified backups only, newest $KEEP kept.
mapfile -t ours < <(find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -name 'deploy-*' -exec test -e '{}/'"$MARK" ';' -exec test -e '{}/VERIFIED' ';' -print | sort)
if [ "${#ours[@]}" -gt "$KEEP" ]; then
  for old in "${ours[@]:0:${#ours[@]}-KEEP}"; do
    say "Removing old backup $old"
    rm -rf -- "$old"
  done
fi
say "Done: $DEST"
