/**
 * A fake Docker API for tests (node:http): inspect, list and logs of a few made-up containers.
 * Logs come in Docker's multiplexed format (8-byte frame headers) unless the container has a TTY.
 */
import { createServer, type Server } from "node:http";

export interface FakeContainer {
  name: string;
  tty?: boolean;
  /** Lines in order; "err:" prefix = stderr. */
  lines: string[];
}

export interface FakeDocker {
  url: string;
  /** The query string of the last logs request. */
  lastLogsQuery: URLSearchParams | null;
  close(): Promise<void>;
}

const frame = (stream: 1 | 2, text: string) => {
  const body = Buffer.from(text);
  const header = Buffer.alloc(8);
  header[0] = stream;
  header.writeUInt32BE(body.length, 4);
  return Buffer.concat([header, body]);
};

export function startFakeDocker(port: number, containers: FakeContainer[]): Promise<FakeDocker> {
  const byName = new Map(containers.map((c) => [c.name, c]));
  const fake: FakeDocker = { url: `http://127.0.0.1:${port}`, lastLogsQuery: null, close: () => new Promise((resolve) => server.close(() => resolve())) };
  let statsReadings = 0;
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", fake.url);
    const json = (status: number, body: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (url.pathname === "/containers/json") return json(200, containers.map((c) => ({ Id: `id-${c.name}`, Ports: [] })));
    const match = /^\/containers\/([^/]+)\/(json|logs|stats)$/.exec(url.pathname);
    const container = match && (byName.get(decodeURIComponent(match[1]!)) ?? containers.find((c) => `id-${c.name}` === match[1]));
    if (!match || !container) return json(404, { message: "No such container" });
    if (match[2] === "json") {
      return json(200, {
        Id: `id-${container.name}`, Name: `/${container.name}`, Image: "sha256:abc", RestartCount: 0,
        Config: { Image: "example/app:1", Tty: container.tty ?? false, Labels: {} },
        HostConfig: { RestartPolicy: { Name: "no" } },
        State: { Status: "running", ExitCode: 0, OOMKilled: false, StartedAt: "2026-01-01T00:00:00Z", FinishedAt: "0001-01-01T00:00:00Z" },
      });
    }
    if (match[2] === "stats") {
      // Every reading: 4 cores went on by 1 s each, the container used 1 s of one of them.
      const n = ++statsReadings;
      return json(200, {
        cpu_stats: { cpu_usage: { total_usage: n * 1e9 }, system_cpu_usage: n * 4e9, online_cpus: 4 },
        memory_stats: { usage: 1500, limit: 9000, stats: { inactive_file: 500 } },
      });
    }
    fake.lastLogsQuery = url.searchParams;
    const tail = Number(url.searchParams.get("tail") ?? container.lines.length);
    const lines = container.lines.slice(-tail || undefined);
    response.writeHead(200, { "Content-Type": "application/vnd.docker.raw-stream" });
    const parts = lines.map((line) => {
      const err = line.startsWith("err:");
      const text = `${err ? line.slice(4) : line}\n`;
      return container.tty ? Buffer.from(text) : frame(err ? 2 : 1, text);
    });
    // One write per frame, so the test also covers frames split across network chunks.
    parts.forEach((part) => response.write(part));
    response.end();
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(fake)));
}
