#!/usr/bin/env bash
# Creates .env with freshly generated secrets, on the machine that runs the panel.
# Does nothing if .env already exists, so secrets are never overwritten.
#
# Usage: scripts/init-env.sh [panel-url] [extra-origins]
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -f .env ]; then
  echo ".env already exists, leaving it untouched"
  exit 0
fi

PANEL_URL="${1:-http://localhost:3080}"
EXTRA_ORIGINS="${2:-}"

umask 077
cat > .env <<EOF
POSTGRES_PASSWORD=$(openssl rand -hex 24)
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
APP_ENCRYPTION_KEY=$(openssl rand -base64 32)
APP_AGENT_DB_PASSWORD=$(openssl rand -hex 24)
PANEL_URL=${PANEL_URL}
PANEL_TRUSTED_ORIGINS=${EXTRA_ORIGINS}
PANEL_PORT=3080
TZ=Asia/Jerusalem
# Owner of the media folders under /srv/data, for media apps from the app store.
PANEL_MEDIA_UID=1000
PANEL_MEDIA_GID=1000
EOF
echo "Created .env (readable only by $(whoami))"
