import { describe, expect, it } from "vitest";
import { demuxDockerStream, type RawContainerStats } from "./docker";
import { containerRates, cpuPercent, detectProblems, parseCpuTimes, parseMemInfo } from "./server-metrics";

describe("parseCpuTimes / cpuPercent", () => {
  it("parses the aggregate cpu line", () => {
    const times = parseCpuTimes("cpu  100 0 50 800 50 0 0 0 0 0\ncpu0 1 2 3 4 5 6 7 8 9 10\n");
    expect(times).toEqual({ idle: 850, total: 1000 });
  });

  it("returns null for unexpected input", () => {
    expect(parseCpuTimes("nothing here")).toBeNull();
  });

  it("computes the busy share between two readings", () => {
    expect(cpuPercent({ idle: 850, total: 1000 }, { idle: 900, total: 1200 })).toBeCloseTo(75);
  });

  it("returns null when no time has passed", () => {
    expect(cpuPercent({ idle: 1, total: 10 }, { idle: 1, total: 10 })).toBeNull();
  });
});

describe("parseMemInfo", () => {
  it("counts used memory without reclaimable cache", () => {
    const info = parseMemInfo("MemTotal:       32000000 kB\nMemFree:          400000 kB\nMemAvailable:   20000000 kB\n");
    expect(info).toEqual({ total: 32000000 * 1024, used: 12000000 * 1024 });
  });
});

describe("containerRates", () => {
  const base: RawContainerStats = { cpuTotal: 1e9, systemTotal: 100e9, onlineCpus: 8, memUsed: 0, memLimit: 0, netRx: 1000, netTx: 500 };

  it("matches docker stats: share of system time times cores", () => {
    const next = { ...base, cpuTotal: 2e9, systemTotal: 108e9, netRx: 4000, netTx: 500 };
    const rates = containerRates(base, next, 30);
    expect(rates.cpuPct).toBeCloseTo(100);
    expect(rates.netRx).toBe(100);
    expect(rates.netTx).toBe(0);
  });

  it("has no rates on the first reading", () => {
    expect(containerRates(undefined, base, 30)).toEqual({ cpuPct: null, netRx: null, netTx: null });
  });

  it("skips the reading after counters reset (container restarted)", () => {
    const restarted = { ...base, cpuTotal: 10, systemTotal: 108e9, netRx: 0 };
    const rates = containerRates(base, restarted, 30);
    expect(rates.cpuPct).toBeNull();
    expect(rates.netRx).toBeNull();
  });
});

describe("detectProblems", () => {
  const container = (overrides: object) => ({
    name: "app",
    state: "running" as const,
    health: null,
    exitCode: 0,
    oomKilled: false,
    ...overrides,
  });
  const none = new Map<string, number>();

  it("flags a disk that shows the system disk instead of itself, and not as full", () => {
    const problems = detectProblems([], [{ label: "data", total: 100, used: 99, notMounted: true }], new Map());
    expect(problems.map((p) => p.kind)).toEqual(["server.diskNotMounted"]);
  });

  it("is quiet for healthy containers and a deliberate stop", () => {
    const stopped = [container({}), container({ name: "a", state: "exited", exitCode: 143 }), container({ name: "b", state: "exited", exitCode: 0 })];
    expect(detectProblems(stopped, [], none)).toEqual([]);
  });

  it("flags a crash, an OOM kill, an unhealthy check and a restart loop", () => {
    const problems = detectProblems(
      [
        container({ name: "crash", state: "exited", exitCode: 1 }),
        container({ name: "oom", state: "exited", exitCode: 137, oomKilled: true }),
        container({ name: "sick", health: "unhealthy" }),
        container({ name: "loop", state: "restarting" }),
      ],
      [],
      new Map([["loop", 4]]),
    );
    expect(problems.map((p) => p.key)).toEqual(["exited:crash", "oom:oom", "unhealthy:sick", "restart-loop:loop"]);
    expect(problems[0]?.params).toEqual({ name: "crash", code: 1 });
  });

  it("flags full disks with rising severity", () => {
    const gb = 1e9;
    const problems = detectProblems(
      [],
      [
        { label: "ok", total: 100 * gb, used: 50 * gb },
        { label: "warn", total: 100 * gb, used: 91 * gb },
        { label: "crit", total: 100 * gb, used: 98 * gb },
      ],
      none,
    );
    expect(problems.map((p) => [p.key, p.severity])).toEqual([
      ["disk:warn", "warning"],
      ["disk:crit", "critical"],
    ]);
  });
});

describe("demuxDockerStream", () => {
  const frame = (text: string) => {
    const payload = new TextEncoder().encode(text);
    const bytes = new Uint8Array(8 + payload.length);
    bytes[0] = 1;
    new DataView(bytes.buffer).setUint32(4, payload.length);
    bytes.set(payload, 8);
    return bytes;
  };

  it("strips frame headers, even when frames are split across chunks", async () => {
    const all = new Uint8Array([...frame("hello\n"), ...frame("שלום\n")]);
    const source = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(all.slice(0, 5));
        controller.enqueue(all.slice(5, 17));
        controller.enqueue(all.slice(17));
        controller.close();
      },
    });
    const text = await new Response(source.pipeThrough(demuxDockerStream())).text();
    expect(text).toBe("hello\nשלום\n");
  });
});
