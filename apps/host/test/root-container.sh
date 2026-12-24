#!/usr/bin/env bash
# Tests what needs root without touching this machine: the installer, the systemd unit, detached jobs,
# real apt upgrades, and the Nexus and cloudflared updates. All of it happens inside one throwaway
# container that runs its own systemd and an older Debian image. It gets no Docker socket; `docker` in
# there is a small stand-in. No reboot is tried.
#   pnpm --filter host test:root
set -euo pipefail
root="$(cd "$(dirname "$0")/../../.." && pwd)"
name=nexus-hosttest-root
image=nexus-hosttest-root:local
cleanup() { docker rm -f -v "$name" >/dev/null 2>&1 || true; docker image rm "$image" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker rm -f -v "$name" >/dev/null 2>&1 || true

docker build -q -t "$image" - >/dev/null <<'DOCKERFILE'
FROM node:24-bookworm-slim AS node
FROM debian:trixie-20250811-slim
RUN apt-get update && apt-get install -y --no-install-recommends systemd systemd-sysv dbus git ca-certificates attr && systemctl mask systemd-udevd.service systemd-sysctl.service systemd-modules-load.service getty.target
COPY --from=node /usr/local/bin/node /usr/bin/node
CMD ["sh", "-c", "mount -o remount,rw /sys/fs/cgroup && exec /sbin/init"]
DOCKERFILE
docker run -d --name "$name" --cap-add SYS_ADMIN --security-opt apparmor=unconfined --security-opt seccomp=unconfined \
  --cgroupns=private --tmpfs /run --tmpfs /tmp -v "$root/apps/host:/nexus/apps/host:ro" -v "$root/scripts:/nexus/scripts:ro" "$image" >/dev/null
for _ in $(seq 1 60); do [[ "$(docker exec "$name" systemctl is-system-running 2>/dev/null)" =~ ^(running|degraded)$ ]] && break; sleep 0.5; done
docker exec "$name" bash /nexus/apps/host/test/root-inside.sh
