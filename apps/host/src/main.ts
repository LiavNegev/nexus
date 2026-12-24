import { loadConfig, VERSION } from "./config.ts";
import { sleep } from "./exec.ts";
import { JobStore } from "./jobs.ts";
import { HostService } from "./server.ts";
import { runJob } from "./tasks.ts";

// nexus-host serve          the service (systemd unit nexus-host.service)
// nexus-host run-job <id>   one job, started by the service in a unit of its own
// nexus-host check-config   used by the installer

const [command, id] = process.argv.slice(2);
const config = loadConfig();

if (command === "serve") {
  const service = new HostService(config);
  const server = await service.listen();
  console.log(`[nexus-host] ${VERSION} listening on ${config.socketPath}${config.dryRunHost ? " (dry run: host actions are simulated)" : ""}`);
  const tick = () => service.tick().catch((error: unknown) => console.error("[nexus-host] housekeeping failed:", error));
  void tick();
  setInterval(tick, 3_600_000);
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => {
    server.close();
    process.exit(0);
  });
} else if (command === "run-job" && id) {
  const store = new JobStore(config.stateDir);
  // As a plain process: wait until the service has noted our process number, then take over the file.
  for (let i = 0; i < 100 && process.env.INVOCATION_ID === undefined && store.get(id)?.pid !== process.pid; i++) await sleep(50);
  await runJob(config, store, id);
} else if (command === "check-config") {
  console.log("config ok");
} else {
  console.error("usage: main.ts serve | run-job <id> | check-config");
  process.exit(2);
}
