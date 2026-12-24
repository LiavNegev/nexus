#!/usr/bin/env bash
# Installs or updates nexus-host, the small root service behind updates and power on the Server page
# (ADR-028, docs/deploy/host-service.md). Safe to run again: it replaces the program, keeps the
# configuration, the backups and the job history.
#
#   sudo scripts/install-host-service.sh                 install or update
#   sudo scripts/install-host-service.sh --uninstall     remove program and service (backups are kept)
#
# Optional, only for a first install: NEXUS_LIVE_DIR=/path/to/live/checkout
set -euo pipefail

SRC="$(cd "$(dirname "$0")/../apps/host" && pwd)"
LIB=/usr/local/lib/nexus-host
ETC=/etc/nexus-host
CONFIG="$ETC/config.json"
STATE=/var/lib/nexus-host
BACKUPS=/var/backups/nexus-host
RUN=/run/nexus-host
UNIT=/etc/systemd/system/nexus-host.service
NODE=/usr/bin/node

say() { printf '%s\n' "$*"; }
fail() { say "FAILED: $*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || fail "run it with sudo"

# Replacing the program under a running update could leave that update half done.
if [ -n "$(systemctl list-units --plain --no-legend --state=active,activating 'nexus-host-job-*')" ]; then
  fail "an update is running right now; try again when it has finished"
fi

if [ "${1:-}" = "--uninstall" ]; then
  say "Stopping and removing the service"
  systemctl disable --now nexus-host.service 2>/dev/null || true
  rm -f -- "$UNIT"
  systemctl daemon-reload
  rm -rf -- "$LIB" "$LIB.new" "$LIB.old"
  # The folder itself stays: the running web container has it mounted.
  rm -f -- "$RUN/nexus-host.sock"
  say "Removed. Kept on purpose: $CONFIG, the job history in $STATE and the data backups in $BACKUPS."
  exit 0
fi
[ $# -eq 0 ] || fail "unknown option: $1"

# --- checks -----------------------------------------------------------------
[ -x "$NODE" ] || fail "$NODE is missing (install Node.js 24 as a system package)"
"$NODE" -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 18) ? 0 : 1)' || fail "Node.js 22.18 or newer is needed"
for tool in docker tar find git systemd-run runuser; do command -v "$tool" >/dev/null || fail "$tool is missing"; done
docker compose version >/dev/null 2>&1 || fail "docker compose is missing"
[ -f "$SRC/src/main.ts" ] || fail "run it from a Nexus checkout"

# --- program ------------------------------------------------------------------
say "Copying the program to $LIB (owned by root)"
rm -rf -- "$LIB.new" "$LIB.old"
install -d -o root -g root -m 0755 "$LIB.new" "$LIB.new/src"
for file in "$SRC"/src/*.ts; do
  case "$file" in *.test.ts) continue ;; esac
  [ -L "$file" ] && fail "$file is a link"
  install -o root -g root -m 0644 -- "$file" "$LIB.new/src/"
done
# Tells Node that the files are ES modules.
printf '{ "type": "module", "private": true }\n' > "$LIB.new/package.json"

# --- configuration, only when there is none -------------------------------------
install -d -o root -g root -m 0755 "$ETC"
if [ -f "$CONFIG" ]; then
  say "Keeping the configuration in $CONFIG"
else
  owner="${SUDO_USER:-}"
  live="${NEXUS_LIVE_DIR:-}"
  if [ -z "$live" ] && [ -n "$owner" ]; then
    home="$(getent passwd "$owner" | cut -d: -f6)"
    [ -d "$home/home-panel/.git" ] && live="$home/home-panel"
  fi
  project=nexus
  if [ -n "$live" ]; then
    live="$(realpath -- "$live")"
    [ -f "$live/docker-compose.yml" ] || fail "$live is not a Nexus checkout"
    owner="$(stat -c %U -- "$live")"
    [ "$owner" != root ] || fail "$live belongs to root; it must belong to a normal account"
    if [ -f "$live/.env" ]; then
      found="$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' "$live/.env" | tail -n1)"
      project="${found:-nexus}"
    fi
    say "Live install: $live (owner $owner, Compose project $project)"
  else
    say "No live checkout found: updating Nexus itself will not be offered (set liveDir and liveOwner in $CONFIG)"
  fi
  # Node writes the JSON, so unusual characters in a path cannot break it.
  LIVE="$live" OWNER="$owner" PROJECT="$project" "$NODE" -e '
    const { LIVE, OWNER, PROJECT } = process.env;
    console.log(JSON.stringify({
      socketPath: "/run/nexus-host/nexus-host.sock", socketGid: 1000,
      stateDir: "/var/lib/nexus-host", backupDir: "/var/backups/nexus-host",
      backupLimitBytes: 2147483648, keepBackups: 3,
      liveDir: LIVE || null, liveOwner: LIVE ? OWNER : null, panelProject: PROJECT,
      dryRunHost: false, onlyContainers: null,
    }, null, 2));' > "$CONFIG.new"
  chmod 0644 "$CONFIG.new"
  mv -- "$CONFIG.new" "$CONFIG"
  say "Wrote $CONFIG"
fi
NEXUS_HOST_CONFIG="$CONFIG" "$NODE" "$LIB.new/src/main.ts" check-config >/dev/null || fail "$CONFIG is not valid; the installed program was not changed"

[ -d "$LIB" ] && mv -- "$LIB" "$LIB.old"
mv -- "$LIB.new" "$LIB"
rm -rf -- "$LIB.old"
install -d -o root -g root -m 0700 "$STATE" "$BACKUPS"

# --- service --------------------------------------------------------------------
say "Writing $UNIT"
cat > "$UNIT" <<UNITFILE
[Unit]
Description=Nexus host service (updates and power for the Server page)
Documentation=https://github.com/LiavNegev/nexus/blob/main/docs/deploy/host-service.md
After=docker.service network.target

[Service]
Type=exec
ExecStart=$NODE $LIB/src/main.ts serve
Restart=always
RestartSec=3
RuntimeDirectory=nexus-host
RuntimeDirectoryMode=0755
# The web container has this folder mounted: it must survive a restart of the service.
RuntimeDirectoryPreserve=yes

# The service only looks (Docker, package lists, folder sizes) and starts jobs. Each job is a unit of
# its own (nexus-host-job-*), started by systemd, so none of these limits reach apt or Docker there.
NoNewPrivileges=yes
ProtectSystem=strict
ReadWritePaths=$STATE
ProtectHome=read-only
PrivateTmp=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
LockPersonality=yes
SystemCallArchitectures=native
# No network at all: the panel, Docker and systemd are reached over Unix sockets.
RestrictAddressFamilies=AF_UNIX AF_NETLINK
IPAddressDeny=any
CapabilityBoundingSet=CAP_DAC_READ_SEARCH CAP_CHOWN
UMask=0077

[Install]
WantedBy=multi-user.target
UNITFILE
systemctl daemon-reload
systemctl enable --quiet nexus-host.service
systemctl restart nexus-host.service

# --- self-check -------------------------------------------------------------------
say "Checking that it answers"
for _ in $(seq 1 30); do
  if "$NODE" -e '
    const { request } = require("node:http");
    const r = request({ socketPath: "/run/nexus-host/nexus-host.sock", path: "/jobs", timeout: 5000 }, (res) => process.exit(res.statusCode === 200 ? 0 : 1));
    r.on("error", () => process.exit(1)); r.on("timeout", () => process.exit(1)); r.end();'; then
    say "OK: nexus-host is running. The first check for updates has started; see it on the Server page."
    say "Logs: journalctl -u nexus-host      Backups: $BACKUPS"
    exit 0
  fi
  sleep 0.5
done
systemctl status --no-pager nexus-host.service || true
fail "the service does not answer (journalctl -u nexus-host)"
