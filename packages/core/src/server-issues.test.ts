import { describe, expect, it } from "vitest";
import { findIssues, isCovered, staleAcks, type IssueInput } from "./server-issues";

type C = IssueInput["containers"][number];
const NOW = new Date("2026-12-13T12:00:00Z");

function container(overrides: Partial<C> & { name: string }): C {
  return {
    state: "running",
    health: null,
    exitCode: 0,
    oomKilled: false,
    restartCount: 0,
    restartPolicy: "unless-stopped",
    startedAt: "2026-12-01T00:00:00Z",
    imageId: "sha256:aaa",
    ...overrides,
  };
}

function input(overrides: Partial<IssueInput> = {}): IssueInput {
  return { containers: [], host: null, load: new Map(), hostLoad: null, updates: new Map(), now: NOW, ...overrides };
}

describe("findIssues", () => {
  it("flags a non-zero exit as critical and an available update as info, most severe first", () => {
    const issues = findIssues(
      input({
        containers: [
          container({ name: "postgres" }),
          container({ name: "mc-fans-backup", state: "exited", exitCode: 255, restartPolicy: "unless-stopped" }),
        ],
        updates: new Map([["postgres", "sha256:new"]]),
      }),
    );
    expect(issues.map((i) => [i.severity, i.kind, i.target])).toEqual([
      ["critical", "crashed", "mc-fans-backup"],
      ["info", "updateAvailable", "postgres"],
    ]);
    expect(issues[0]!.params).toEqual({ code: 255 });
  });

  it("a clean stop is a warning only when the restart policy says it should run", () => {
    const issues = findIssues(
      input({
        containers: [
          container({ name: "mc-fans", state: "exited", exitCode: 137, restartPolicy: "unless-stopped" }),
          container({ name: "migrate", state: "exited", exitCode: 0, restartPolicy: "no" }),
        ],
      }),
    );
    expect(issues.map((i) => [i.kind, i.severity, i.target])).toEqual([["stoppedExpected", "warning", "mc-fans"]]);
  });

  it("unhealthy, OOM-killed, dead and restart loops are critical", () => {
    const issues = findIssues(
      input({
        containers: [
          container({ name: "a", health: "unhealthy" }),
          container({ name: "b", state: "exited", exitCode: 137, oomKilled: true }),
          container({ name: "c", state: "dead" }),
          container({ name: "d", state: "restarting", restartCount: 7 }),
          container({ name: "e", restartCount: 4, startedAt: "2026-12-13T11:58:00Z" }),
          // Restarted often long ago, fine since: not a loop.
          container({ name: "f", restartCount: 4, startedAt: "2026-12-12T11:58:00Z" }),
        ],
      }),
    );
    expect(issues.map((i) => `${i.kind}:${i.target}`).sort()).toEqual(["dead:c", "oomKilled:b", "restartLoop:d", "restartLoop:e", "unhealthy:a"]);
    expect(issues.every((i) => i.severity === "critical")).toBe(true);
  });

  it("disk above 80% is a warning, above 90% critical, under the same key", () => {
    const disks = (pct: number) => ({ disks: [{ label: "root", total: 100, used: pct }] });
    expect(findIssues(input({ host: disks(79) }))).toEqual([]);
    const warning = findIssues(input({ host: disks(85) }))[0]!;
    const critical = findIssues(input({ host: disks(95) }))[0]!;
    expect([warning.kind, warning.severity, critical.kind, critical.severity]).toEqual(["diskWarning", "warning", "diskCritical", "critical"]);
    expect(warning.key).toBe(critical.key);
    expect(warning.container).toBeNull();
  });

  it("sustained CPU and memory are warnings; a stopped container's old samples are ignored", () => {
    const issues = findIssues(
      input({
        containers: [container({ name: "busy" }), container({ name: "gone", state: "exited", restartPolicy: "no" })],
        load: new Map([
          ["busy", { cpuPct: 150, memPct: 95 }],
          ["gone", { cpuPct: 200, memPct: 99 }],
        ]),
        hostLoad: { cpuPct: 50, memPct: 92 },
      }),
    );
    expect(issues.map((i) => `${i.severity}:${i.kind}:${i.target}`)).toEqual(["warning:cpuHigh:busy", "warning:memHigh:busy", "warning:hostMemHigh:host"]);
  });
});

describe("acknowledgements", () => {
  const crashed = (code: number, startedAt = "2026-12-01T00:00:00Z") =>
    findIssues(input({ containers: [container({ name: "x", state: "exited", exitCode: code, startedAt })] }))[0]!;

  it("cover the same state and come back when the exit code or the run changes", () => {
    const issue = crashed(255);
    const ack = { issueKey: issue.key, signature: issue.signature, severity: issue.severity };
    const again = findIssues(input({ containers: [container({ name: "x", state: "exited", exitCode: 255 })] }), [ack])[0]!;
    expect(again.acknowledged).toBe(true);
    expect(isCovered(crashed(1), ack)).toBe(false);
    expect(isCovered(crashed(255, "2026-12-10T00:00:00Z"), ack)).toBe(false);
  });

  it("come back when the issue gets more severe", () => {
    const at = (pct: number) => findIssues(input({ host: { disks: [{ label: "root", total: 100, used: pct }] } }))[0]!;
    const warning = at(85);
    const ack = { issueKey: warning.key, signature: warning.signature, severity: warning.severity };
    expect(isCovered(at(88), ack)).toBe(true);
    expect(isCovered(at(95), ack)).toBe(false);
  });

  it("come back for a newer update", () => {
    const withDigest = (digest: string) => findIssues(input({ containers: [container({ name: "p" })], updates: new Map([["p", digest]]) }))[0]!;
    const first = withDigest("sha256:1");
    const ack = { issueKey: first.key, signature: first.signature, severity: first.severity };
    expect(isCovered(withDigest("sha256:1"), ack)).toBe(true);
    expect(isCovered(withDigest("sha256:2"), ack)).toBe(false);
  });

  it("of issues that are gone are listed as stale", () => {
    const issue = crashed(255);
    expect(staleAcks([issue], [{ issueKey: issue.key, signature: "s", severity: "critical" }, { issueKey: "down:old", signature: "s", severity: "warning" }])).toEqual(["down:old"]);
  });
});
