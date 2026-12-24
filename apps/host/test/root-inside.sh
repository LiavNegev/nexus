#!/usr/bin/env bash
# Runs inside the container of root-container.sh. Never run it anywhere else.
set -euo pipefail
systemd-detect-virt --container --quiet && [ "$(hostname)" != "" ] && [ -f /.dockerenv ] || { echo "only inside the test container" >&2; exit 1; }
say() { printf '\n== %s\n' "$*"; }
fail() { echo "FAILED: $*" >&2; journalctl -u nexus-host --no-pager | tail -30 >&2; exit 1; }
api() { node -e '
  const [method, path, body] = process.argv.slice(1);
  const r = require("node:http").request({ socketPath: "/run/nexus-host/nexus-host.sock", method, path, headers: { "content-type": "application/json" } }, (res) => { let t = ""; res.on("data", (c) => (t += c)).on("end", () => console.log(t)); });
  r.on("error", (e) => { console.log(JSON.stringify({ error: e.message })); }); r.end(body);' "$@"; }
get() { node -pe 'const v = JSON.parse(process.argv[1])'"$2"'; typeof v === "string" ? v : JSON.stringify(v)' "$1"; }
wait_job() { # prints the finished job's answer
  local out
  for _ in $(seq 1 900); do
    out="$(api GET "/jobs/$1")"
    case "$(get "$out" '.job?.status')" in queued|running|undefined) sleep 0.5 ;; *) printf '%s' "$out"; return ;; esac
  done
  fail "job $1 never ended"
}
run_job() { local started id; started="$(api POST "$1")"; id="$(get "$started" '.jobId ?? "none"')"; [ "$id" != none ] || fail "$1: $started"; wait_job "$id"; }

# ---- a stand-in for docker: three containers of the panel, images are lines in a file ----
mkdir -p /fake && printf 'web old\nworker old\nagent old\n' > /fake/tags && touch /fake/calls && chmod -R 777 /fake
cat > /usr/local/bin/docker <<'DOCKER'
#!/usr/bin/env bash
echo "$(id -un): $*" >> /fake/calls
tag() { sed -n "s/^$1 //p" /fake/tags; }
case "$*" in
  "compose version"|version*) echo ok ;;
  ps*) echo "web worker app-agent" | tr ' ' '\n' ;;
  "inspect --type container"*)
    node -e '
      const { readFileSync, existsSync } = require("fs");
      const running = (n) => (existsSync("/fake/running") ? readFileSync("/fake/running", "utf8").trim() : "old");
      const all = [["web", "web"], ["worker", "worker"], ["app-agent", "agent"]].filter(([s]) => process.argv.slice(1).includes(s));
      console.log(JSON.stringify(all.map(([s, i]) => ({ Id: s, Name: "/home-panel-" + s + "-1", Image: "sha256:" + running(), RestartCount: 0, Mounts: [], HostConfig: { NetworkMode: "x" },
        Config: { Image: "home-panel-" + i, Env: [], Labels: { "com.docker.compose.project": "home-panel", "com.docker.compose.service": s } },
        State: { Status: running() === "crash" ? "exited" : "running", StartedAt: "t", ExitCode: 1, Health: { Status: "healthy" } } }))));' -- "${@:4}" ;;
  "inspect --type image"*) echo '[]' ;;
  "tag "*:nexus-host-rollback) ;;
  "tag sha256:"*) sed -i "s/^${3#home-panel-} .*/${3#home-panel-} ${2#sha256:}/" /fake/tags ;;
  "compose build"*) [ -f /fake/break-build ] && { echo "build error" >&2; exit 1; }; sed -i "s/ .*/ $(cat version)/" /fake/tags ;;
  "compose up"*) tag web > /fake/running ;;
  "image ls"*) ;;
  *) echo "stand-in: unknown $*" >&2; exit 1 ;;
esac
DOCKER
chmod +x /usr/local/bin/docker

# ---- a live checkout that belongs to a normal account ----
useradd -m owner
su owner -s /bin/bash -c '
  set -e; cd ~; git config --global user.name T; git config --global user.email t@example.test; git config --global init.defaultBranch main
  git init -q --bare origin.git; git clone -q origin.git work 2>/dev/null; cd work; mkdir scripts
  echo "services: {}" > docker-compose.yml; echo .env > .gitignore; echo one > version
  printf "#!/bin/sh\n[ \"\$(id -un)\" = owner ] || exit 1\n[ -f /fake/break-backup ] && exit 1\necho \"POSTGRES is topsecretvalue\"\necho \"Verified: yes\"\n" > scripts/backup-live.sh; chmod +x scripts/backup-live.sh
  git add -A; git commit -qm one; git push -q origin main; cd ..; git clone -q origin.git home-panel
  printf "COMPOSE_PROJECT_NAME=home-panel\nPOSTGRES_PASSWORD=topsecretvalue\n" > home-panel/.env'
release() { su owner -s /bin/bash -c "cd ~/work && echo $1 > version && git commit -qam $1 && git push -q origin main"; }
live() { su owner -s /bin/bash -c "cd ~/home-panel && $1"; }

say "installer"
bash -c 'SUDO_USER=owner /nexus/scripts/install-host-service.sh'
systemctl is-active --quiet nexus-host || fail "not active"
[ "$(stat -c '%U:%g %a' /run/nexus-host/nexus-host.sock)" = "root:1000 660" ] || fail "socket rights: $(stat -c '%U:%g %a' /run/nexus-host/nexus-host.sock)"
[ -z "$(find /usr/local/lib/nexus-host ! -user root -o -perm /022)" ] || fail "program files are writable by others"
setpriv --reuid=1000 --regid=1000 --clear-groups node -e 'require("http").get({socketPath:"/run/nexus-host/nexus-host.sock",path:"/jobs"},(r)=>process.exit(r.statusCode===200?0:1)).on("error",()=>process.exit(1))' || fail "the web container's user cannot connect"
setpriv --reuid=1234 --regid=1234 --clear-groups node -e 'require("http").get({socketPath:"/run/nexus-host/nexus-host.sock",path:"/jobs"},()=>process.exit(1)).on("error",(e)=>process.exit(e.code==="EACCES"?0:1))' || fail "another user can connect"
cat /etc/nexus-host/config.json

say "the first check runs by itself, in a unit of its own, and survives a restart of the service"
inode="$(stat -c %i /run/nexus-host)"
first="$(get "$(api GET /jobs)" '.jobs[0].id')"
systemctl show --property=ActiveState,ControlGroup "nexus-host-job-$first.service"
SUDO_USER=owner /nexus/scripts/install-host-service.sh >/dev/null 2>&1 && fail "the installer ran during a job"
systemctl restart nexus-host
[ "$(stat -c %i /run/nexus-host)" = "$inode" ] || fail "the socket folder was replaced: the web container would lose it"
for _ in $(seq 1 20); do [[ "$(api GET /jobs)" == *'"jobs"'* ]] && break; sleep 0.3; done
out="$(wait_job "$first")"; get "$out" '.log'
[ "$(get "$out" '.job.status')" = succeeded ] || fail "check: $out"
updates="$(api GET /updates)"
get "$updates" '.debian.packages.length + " packages, blocked: " + JSON.parse(process.argv[1]).debian.blocked'
get "$updates" '.components'
[ "$(get "$updates" '.components[0].status')" = current ] || fail "nexus state"

say "Debian: a real upgrade"
[ "$(get "$updates" '.debian.packages.length')" -gt 0 ] || fail "nothing to upgrade in the old image"
out="$(run_job /updates/debian)"; get "$out" '.log' | tail -4
[ "$(get "$out" '.job.status')" = succeeded ] || fail "upgrade: $(get "$out" '.log')"
[ "$(get "$(api GET /updates)" '.debian.packages.length')" = 0 ] || fail "packages are left"
[ "$(get "$(api POST /updates/debian)" '.error')" = up_to_date ] || fail "up_to_date expected"

say "Nexus: a good update, as the owner"
release two; run_job /updates/check >/dev/null
out="$(run_job /updates/components/nexus)"; get "$out" '.log'
[ "$(get "$out" '.job.status')" = succeeded ] && [ "$(cat /fake/running)" = two ] || fail "nexus update"
[[ "$out" == *topsecretvalue* ]] && fail "a secret is in the log"
[[ "$out" == *"POSTGRES is ***"* ]] || fail "the secret was not blanked"
[[ "$(su owner -s /bin/bash -c 'git -C ~/origin.git tag')" =~ ^deploy-[0-9]{8}-[0-9]{4}$ ]] || fail "no pushed tag"
grep -E '^root: compose (build|up)' /fake/calls && fail "root ran compose on the checkout"
[ -z "$(find /home/owner/home-panel -user root)" ] || fail "files of root in the checkout"

say "Nexus: a version that does not start is rolled back; a failed backup or a local change stops it before that"
release crash; run_job /updates/check >/dev/null; sleep 61 # one deploy tag per minute
out="$(run_job /updates/components/nexus)"; get "$out" '.log' | tail -6
[ "$(get "$out" '.job.status')" = rolled_back ] && [ "$(cat /fake/running)" = two ] && [ "$(live 'cat version')" = two ] || fail "rollback: $out"
touch /fake/break-backup
out="$(run_job /updates/components/nexus)"
[ "$(get "$out" '.job.status + "/" + JSON.parse(process.argv[1]).job.error')" = failed/backup_failed ] && [ "$(live 'cat version')" = two ] || fail "backup: $out"
live 'echo x > stray'; run_job /updates/check >/dev/null
[ "$(get "$(api POST /updates/components/nexus)" '.reason')" = local_changes ] || fail "local changes"

say "cloudflared: a good update, then a version that does not stay up"
deb() { # version, seconds the program lives
  local d="/tmp/deb-$1"; mkdir -p "$d/DEBIAN" "$d/usr/bin" /repo
  printf 'Package: cloudflared\nVersion: %s\nArchitecture: all\nMaintainer: t <t@example.test>\nDescription: test\n' "$1" > "$d/DEBIAN/control"
  printf '#!/bin/sh\n# %s\nexec sleep %s\n' "$1" "$2" > "$d/usr/bin/cloudflared"; chmod 755 "$d/usr/bin/cloudflared"
  rm -f /repo/*.deb; dpkg-deb --build "$d" "/repo/cloudflared_$1.deb" >/dev/null
  { cat "$d/DEBIAN/control"; printf 'Filename: ./cloudflared_%s.deb\nSize: %s\nSHA256: %s\n' "$1" "$(stat -c %s "/repo/cloudflared_$1.deb")" "$(sha256sum "/repo/cloudflared_$1.deb" | cut -d' ' -f1)"; } > /repo/Packages
}
echo 'deb [trusted=yes] file:/repo ./' > /etc/apt/sources.list.d/test.list
printf '[Service]\nExecStart=/usr/bin/cloudflared\nRestart=always\nRestartSec=1\n' > /etc/systemd/system/cloudflared.service
deb 1.0 infinity; apt-get update -qq; apt-get install -qq -y cloudflared >/dev/null 2>&1; systemctl daemon-reload; systemctl start cloudflared
deb 2.0 infinity; run_job /updates/check >/dev/null
out="$(run_job /updates/components/cloudflared)"
[ "$(get "$out" '.job.status')" = succeeded ] && grep -q 'infinity' /usr/bin/cloudflared && [ "$(dpkg-query -W -f '${Version}' cloudflared)" = 2.0 ] || fail "cloudflared: $(get "$out" '.log')"
deb 3.0 1; run_job /updates/check >/dev/null
out="$(run_job /updates/components/cloudflared)"; get "$out" '.log' | tail -6
[ "$(get "$out" '.job.status')" = rolled_back ] && grep -q '^# 2.0' /usr/bin/cloudflared && systemctl is-active --quiet cloudflared || fail "cloudflared rollback"

say "as root: owners, modes, links and extended attributes come back"
mkdir -p /data/x; echo a > /data/x/f; chown 123:456 /data/x/f; chmod 4750 /data/x/f; setfattr -n user.k -v v /data/x/f; ln -s /etc/passwd /data/x/l
node --input-type=module -e '
  import { backupMounts, newBackupFolder, restoreMounts, writeManifest } from "/usr/local/lib/nexus-host/src/backup.ts";
  import { JobLog } from "/usr/local/lib/nexus-host/src/jobs.ts";
  import { writeFileSync, rmSync } from "node:fs";
  const log = new JobLog("/tmp/log"); const folder = newBackupFolder("/var/backups/nexus-host", "t");
  const m = { source: "/data/x", destination: "/x", real: "/data/x", isDirectory: true, bytes: 1, backedUp: true, reason: null };
  writeManifest(folder, { container: "t", image: "", imageId: "", composeFiles: [], takenAt: "", mounts: await backupMounts([m], folder, log), notBackedUp: [], dump: null });
  rmSync("/data/x/f"); writeFileSync("/data/x/f", "b"); await restoreMounts(folder, log);'
[ "$(stat -c '%u:%g %a' /data/x/f) $(cat /data/x/f) $(getfattr --only-values -n user.k /data/x/f) $(readlink /data/x/l)" = "123:456 4750 a v /etc/passwd" ] || fail "restore: $(stat -c '%u:%g %a' /data/x/f)"
systemd-run --collect --quiet --on-active=1 --timer-property=AccuracySec=1s -- touch /tmp/timer-works; sleep 3; [ -f /tmp/timer-works ] || fail "the delayed start used for power does not work"

say "installer again, then uninstall"
before="$(sha256sum /etc/nexus-host/config.json)"
SUDO_USER=owner /nexus/scripts/install-host-service.sh | tail -3
[ "$(sha256sum /etc/nexus-host/config.json)" = "$before" ] || fail "the configuration changed"
for _ in $(seq 1 60); do [ -n "$(systemctl list-units --plain --no-legend 'nexus-host-job-*')" ] || break; sleep 0.5; done
/nexus/scripts/install-host-service.sh --uninstall
[ ! -e /usr/local/lib/nexus-host ] && [ ! -e /etc/systemd/system/nexus-host.service ] && [ -d /var/backups/nexus-host/t ] || fail "uninstall"
say "ALL PASSED"
