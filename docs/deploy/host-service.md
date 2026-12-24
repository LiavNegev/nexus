# The host service (`nexus-host`)

The Server page can install updates and reboot the server. The panel itself cannot do that: it runs in
containers without rights on the server, and it would stop itself halfway through its own update. So a
small program runs next to it, directly on the server: **`nexus-host`**, a systemd service like `ssh`
or `cloudflared`. Decision and reasons: ADR-028 in [PLAN.md](../PLAN.md).

Without it everything else in Nexus works; the Server page just says that updates are not available.

## How it fits together

```
browser / app ──► web container ──► /run/nexus-host/nexus-host.sock ──► nexus-host (root)
                  admin? password?         a file, not a network port         │
                  audit log                                                   └─► one job at a time,
                                                                                  a systemd unit of its own
```

- It listens on a **Unix socket**: a special file that only root and group 1000 (the web container's
  user) may open. There is no network port.
- It knows a **fixed list of actions**: look for updates, update a container, update Nexus, cloudflared or
  Docker, install Debian updates, reboot, shut down. There is no way to send it a command.
- Every action runs as its **own systemd unit**, `nexus-host-job-<id>`. That is why an update goes on while
  the panel, Docker or `nexus-host` itself restarts. The page reconnects and shows the result.

## Install

You need Debian with systemd, Docker with Compose, Node.js 22.18 or newer as `/usr/bin/node`, and git.

```bash
cd ~/home-panel                              # the live checkout
sudo scripts/install-host-service.sh
```

The script says what it does. It copies the program to `/usr/local/lib/nexus-host` (owned by root, so
nobody else can change what root runs), writes a configuration if there is none, installs and starts the
service, and checks that it answers. It finds the live install in `~/home-panel` of the account that
called `sudo`; for another folder use `sudo NEXUS_LIVE_DIR=/path scripts/install-host-service.sh`.

If the web container is older than this feature, recreate it once (`docker compose up -d`) so it gets the
socket folder.

**Update the service:** run the same command again after an update of Nexus. The service does not replace
itself; the log of a Nexus update says when a newer version is waiting.

## Check that it works

```bash
systemctl status nexus-host                  # active (running)
journalctl -u nexus-host -n 50               # what it did; one line per job
systemctl list-units 'nexus-host-job-*'      # the job running now, if any
```

The Server page shows the list of updates a minute after the install. Logs of the last 50 jobs are on that page
and in `/var/lib/nexus-host/jobs/<id>/log.txt`.

## What each update does

**A container** (Compose containers only; the tag in the Compose file stays as it is):
1. Checks that it can be updated, and that there is room on the disk.
2. Downloads the new image while the old container still runs.
3. Compares database versions. Another major version (Postgres 16 → 17) is **refused**: such data must be migrated by hand.
4. Postgres: writes a full SQL dump. Then stops the container and copies its writable folders, and compares the copy with the original.
5. Starts the new version and waits until it is healthy (3 to 10 minutes; without a health check: 30 seconds of running without a restart).
6. If that fails: old image and old data come back. The page shows "rolled back".

The page asks for a confirmation first when:
- **the backup is not complete**: a folder is over 2 GiB, cannot be read, or another container writes to it too (a media library). It is left alone, and it is *not* put back by a rollback.
- **the Compose file was edited** since the container was created: the edits apply too, and stay after a rollback. A container
  with `network_mode: service:...` always shows this, because Compose offers no way to compare it.
- **other containers use its network** and restart with it.

"Update all" skips containers that need such a confirmation.

**Nexus**: the same steps as a deploy by hand ([backup-and-restore.md](backup-and-restore.md)): verified backup, pushed tag,
`git pull`, build, start, check. All of it runs as the owner of the checkout, not as root. It refuses when the
checkout has local changes. A rollback brings back the old code and images; the database keeps added tables.

**cloudflared, Docker**: only those Debian packages. Afterwards the tunnel must stay up, or all containers that ran before
must run again. Otherwise the old version is put back. For Docker that needs the old packages to still be in Debian's
repository; if they are not, the log says so and you have to repair it by hand. For cloudflared the kept program file
is put back instead; Debian then still lists the newer version as installed, so it is not offered again until the next release.

**Debian**: `apt-get upgrade` including new kernels. It is simulated first and stops if anything would be removed or the
Debian release would change. Changed configuration files are kept. There is **no rollback** for Debian packages.
The list includes `docker.io` and `cloudflared`; when Docker is on it, all containers restart.

## Configuration

`/etc/nexus-host/config.json`; after a change: `sudo systemctl restart nexus-host`. A wrong key or value stops the
service from starting, and `journalctl -u nexus-host` names it.

| Key | Default | Meaning |
|---|---|---|
| `liveDir`, `liveOwner` | found by the installer | The Nexus checkout and the account it belongs to (never root). Both `null`: no Nexus update. |
| `panelProject` | from `.env` | Compose project of Nexus. Its containers are only updated as "Nexus". |
| `backupDir` | `/var/backups/nexus-host` | Where container backups go. |
| `backupLimitBytes` | 2147483648 | A folder larger than this is not backed up. |
| `keepBackups` | 3 | Backups kept per container. |
| `healthTimeoutSec`, `healthMaxSec`, `stableSec` | 180, 600, 30 | How long to wait for "healthy". |
| `checkIntervalHours` | 24 | How often it looks for updates by itself. |
| `socketPath`, `socketGid`, `stateDir` | see the file | Leave them. `socketGid` is the group of the web container. |
| `dryRunHost`, `onlyContainers`, `insecureRegistries`, `jobRunner` | off | For tests only. |

## Backups, and restoring one by hand

`/var/backups/nexus-host/<container>/<date-time>/` (readable by root only, times in UTC):

| File | What it is |
|---|---|
| `manifest.json` | Which archive belongs to which folder, the old image, the Compose files. |
| `mount-0.tar`, ... | One archive per folder. |
| `dump.sql` | Postgres only: all databases as SQL. |
| `SHA256SUMS`, `VERIFIED` | Checksums; `VERIFIED` is written last. Without it the backup is not complete. |

They are on the same disk as the data. They are a way back from a bad update, not a replacement for real backups.

To restore, for example, `sonarr`:

```bash
sudo -i
cd /var/backups/nexus-host/sonarr/20261224-101500
ls VERIFIED && sha256sum -c SHA256SUMS         # complete and undamaged?
cat manifest.json                              # "real" = the folder, "imageId" = the old image
docker stop sonarr
mv /opt/arr-stack/config/sonarr /opt/arr-stack/config/sonarr.broken      # keep it until all is well
mkdir /opt/arr-stack/config/sonarr
tar --extract --file mount-0.tar --preserve-permissions --same-owner --numeric-owner --acls --xattrs --xattrs-include='*' -C /opt/arr-stack/config/sonarr
docker start sonarr
```

To go back to the old image as well, if it is still on the server: `docker tag <imageId> <image name>`, then
`docker compose up -d --pull never <service>` in the stack's folder. For Postgres, `dump.sql` goes into an **empty** database
server of the same or a newer version: `docker exec -i <container> psql -U postgres < dump.sql`.

**When a job ends with "rollback failed"** its log names the kept image (`nexus-host-rollback:...`) and the backup folder. Those are
what the steps above need. The image is kept until you remove it; copy the backup folder elsewhere before you update that
container again, because only the newest three are kept.

**When the power fails during an update**, the service undoes the half-done container update at the next start.

## Security

- Root never runs code from the git checkout: the program is a root-owned copy, and git, the build and the backup script
  run as the owner of the checkout.
- `web` lets only admins through (403 for everybody else), asks for the password again for reboot and shutdown, and writes every
  attempt to the audit log. The service checks all input again.
- Programs are started without a shell, and a container name must be that of an existing container.
- Passwords from container settings are blanked in job logs.
- The service's own unit is locked down: no network, read-only system, two capabilities. The jobs are not: apt and
  Docker need full rights.
- What remains: whoever takes over the **web container** can start these actions (not reboot without going through the socket
  directly, which they then can too). They cannot run anything else. This is why the socket is mounted into `web` only.

## Uninstall

```bash
sudo scripts/install-host-service.sh --uninstall
```

This removes the service and the program. The configuration, job history and backups stay; delete
`/etc/nexus-host`, `/var/lib/nexus-host` and `/var/backups/nexus-host` yourself if you do not want them.

## Trying it without risk (development)

- `pnpm --filter host dev` starts a copy for the dev stack as your own user. Host actions are simulated, and it only sees containers named `nexus-hosttest-*`.
- `pnpm --filter host test:integration` updates and rolls back real throwaway containers (about 2 minutes).
- `pnpm --filter host test:root` runs the installer, real apt upgrades and the Nexus and cloudflared updates inside a throwaway container (about 4 minutes).
