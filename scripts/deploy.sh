#!/usr/bin/env bash
# Deploys the last commit to the home server over SSH and rebuilds the stack there.
# Only committed code is shipped. The server's .env, compose override and database volume are kept.
# The server builds the images itself. Its .env should set
#   COMPOSE_FILE=docker-compose.yml:docker-compose.build.yml:docker-compose.override.yml
# (drop the override part if there is none) and keep its COMPOSE_PROJECT_NAME.
#
# Usage: scripts/deploy.sh [ssh-host] [remote-dir]
set -euo pipefail
cd "$(dirname "$0")/.."

HOST="${1:-homelab}"
REMOTE_DIR="${2:-home-panel}"
# On Windows, Git Bash ships its own ssh that cannot see the Windows ssh-agent.
# Point SSH at the system client there: SSH=/c/Windows/System32/OpenSSH/ssh.exe
SSH="${SSH:-ssh}"

if [ -n "$(git status --porcelain)" ]; then
  echo "Warning: uncommitted changes are NOT deployed." >&2
fi
COMMIT="$(git rev-parse --short HEAD)"
echo "Deploying ${COMMIT} to ${HOST}:~/${REMOTE_DIR}"

# Replace the source tree but keep .env and the local compose override.
git archive --format=tar HEAD | "$SSH" "$HOST" "
  set -e
  mkdir -p ~/'$REMOTE_DIR'
  cd ~/'$REMOTE_DIR'
  find . -mindepth 1 -maxdepth 1 ! -name .env ! -name docker-compose.override.yml -exec rm -rf {} +
  tar -xf -
"

"$SSH" "$HOST" "
  set -e
  cd ~/'$REMOTE_DIR'
  if [ ! -f .env ]; then
    if [ -z '${PANEL_URL:-}' ]; then
      echo 'First deploy: set PANEL_URL (and optionally PANEL_TRUSTED_ORIGINS) so .env can be created.' >&2
      exit 1
    fi
    # Secrets are generated on the server and never leave it.
    bash scripts/init-env.sh '${PANEL_URL:-}' '${PANEL_TRUSTED_ORIGINS:-}'
  fi
  docker compose up -d --build --remove-orphans
  docker compose ps
"
