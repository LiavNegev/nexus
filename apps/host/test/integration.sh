#!/usr/bin/env bash
# Runs the real service against throwaway containers and a throwaway registry on this machine.
# Needs Docker and no root. Everything it makes is called nexus-hosttest-it* and removed at the end.
#   pnpm --filter host test:integration
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d "${TMPDIR:-/tmp}/nexus-hosttest-XXXXXX")"

cleanup() {
  [ -f "$work/service.pid" ] && kill "$(cat "$work/service.pid")" 2>/dev/null || true
  docker ps -aq --filter 'name=^nexus-hosttest-it' | xargs -r docker rm -f -v >/dev/null 2>&1 || true
  docker network rm nexus-hosttest-it_default >/dev/null 2>&1 || true
  # Test images: everything from the throwaway registry, and helper tags of this run's jobs.
  if [ -f "$work/port" ]; then
    docker image ls --format '{{.Repository}}:{{.Tag}}' "127.0.0.1:$(cat "$work/port")/*" | grep -v '<none>' | xargs -r docker image rm -f >/dev/null 2>&1 || true
    docker image ls --digests --format '{{.Repository}}@{{.Digest}}' | grep "^127.0.0.1:$(cat "$work/port")/" | xargs -r docker image rm -f >/dev/null 2>&1 || true
  fi
  for job in "$work"/state/jobs/*/; do
    docker image ls --format '{{.Repository}}:{{.Tag}}' nexus-host-rollback | grep -F "$(basename "$job")" | xargs -r docker image rm >/dev/null 2>&1 || true
  done
  rm -rf "$work"
}
trap cleanup EXIT
node "$here/integration.mts" "$work"
