#!/usr/bin/env bash
# The host service for the dev stack: runs as you, without root. Apt, power and component updates are
# simulated, and it only sees containers called nexus-hosttest-*. Stop it with Ctrl+C.
#   pnpm --filter host dev
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
dev="$root/.devstack"
mkdir -p "$dev/nexus-host" "$dev/state" "$dev/backups"
cat > "$dev/config.json" <<JSON
{
  "socketPath": "$dev/nexus-host/nexus-host.sock",
  "socketGid": null,
  "stateDir": "$dev/state",
  "backupDir": "$dev/backups",
  "panelProject": "nexus-v2dev",
  "dryRunHost": true,
  "onlyContainers": "nexus-hosttest-",
  "jobRunner": "process"
}
JSON
NEXUS_HOST_CONFIG="$dev/config.json" exec node "$root/apps/host/src/main.ts" serve
