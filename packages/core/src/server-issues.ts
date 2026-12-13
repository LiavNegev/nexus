import type { ContainerInfo } from "./docker";
import type { HostState } from "./server-metrics";

/**
 * The Server page's "Issues" list: every current problem on the host, worked out from what the
 * worker and the Docker API already report. Pure functions, so the rules are unit-tested here.
 */

/** Every limit the rules below use, in one place. */
export const ISSUE_THRESHOLDS = {
  /** Disk use, percent of the disk. */
  diskWarningPct: 80,
  diskCriticalPct: 90,
  /** Container CPU, percent of one core (as `docker stats` shows it), averaged over the window. */
  containerCpuPct: 90,
  /** Container memory, percent of its limit (the host's RAM when it has none), averaged over the window. */
  containerMemPct: 90,
  /** Host CPU and memory, percent of the whole machine, averaged over the window. */
  hostCpuPct: 90,
  hostMemPct: 90,
  /** "Sustained": the average over this many minutes of 30-second samples... */
  sustainedMinutes: 10,
  /** ...and at least this many samples in it (5 minutes), so a fresh start is not judged on one reading. */
  minSamples: 10,
  /** A running container restarted this often and started again recently is in a restart loop. */
  restartLoopCount: 3,
  restartLoopWindowMinutes: 10,
} as const;

export type IssueSeverity = "critical" | "warning" | "info";
export type IssueKind =
  | "crashed"
  | "oomKilled"
  | "dead"
  | "restartLoop"
  | "unhealthy"
  | "diskCritical"
  | "stoppedExpected"
  | "cpuHigh"
  | "memHigh"
  | "hostCpuHigh"
  | "hostMemHigh"
  | "diskWarning"
  | "updateAvailable";

export interface ServerIssue {
  /** Which issue, stable while it lasts: "<kind group>:<container or disk>". */
  key: string;
  kind: IssueKind;
  severity: IssueSeverity;
  /** Container name, disk label, or "host". */
  target: string;
  /** Container to open when the issue is tapped; null for disks and the host. */
  container: string | null;
  /** The state the issue is in; an acknowledgement holds only for this state. */
  signature: string;
  /** Values for the one-line reason (translation key server.issues.reason.<kind>). */
  params: Record<string, string | number>;
  acknowledged: boolean;
}

export interface ContainerLoad {
  /** Averages over the sustained window, null without enough samples. */
  cpuPct: number | null;
  memPct: number | null;
}

export interface IssueInput {
  containers: readonly Pick<ContainerInfo, "name" | "state" | "health" | "exitCode" | "oomKilled" | "restartCount" | "restartPolicy" | "startedAt" | "imageId">[];
  host: Pick<HostState, "disks"> | null;
  /** Sustained load per container name. */
  load: ReadonlyMap<string, ContainerLoad>;
  hostLoad: ContainerLoad | null;
  /** Remote digest of the newer image, per container name with an update waiting. */
  updates: ReadonlyMap<string, string>;
  now?: Date;
}

export interface IssueAck {
  issueKey: string;
  signature: string;
  severity: string;
}

const SEVERITY_RANK: Record<IssueSeverity, number> = { critical: 3, warning: 2, info: 1 };
const KIND_ORDER: IssueKind[] = [
  "crashed",
  "oomKilled",
  "dead",
  "restartLoop",
  "unhealthy",
  "diskCritical",
  "stoppedExpected",
  "cpuHigh",
  "memHigh",
  "hostCpuHigh",
  "hostMemHigh",
  "diskWarning",
  "updateAvailable",
];

/** Exit codes of a container that was told to stop (SIGKILL / SIGTERM) or ended normally. */
const CLEAN_EXIT = new Set([0, 137, 143]);
/** Restart policies that say the container is meant to be up. */
const MEANT_TO_RUN = new Set(["always", "unless-stopped"]);

const rank = (severity: string) => SEVERITY_RANK[severity as IssueSeverity] ?? 0;

/** Most severe first, then by kind, then by name. */
export function sortIssues<T extends Pick<ServerIssue, "severity" | "kind" | "target">>(issues: T[]): T[] {
  return [...issues].sort(
    (a, b) => rank(b.severity) - rank(a.severity) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.target.localeCompare(b.target),
  );
}

/**
 * An acknowledgement still covers the issue only if it was made for the same state (signature)
 * and the issue is not more severe now than it was then.
 */
export function isCovered(issue: Pick<ServerIssue, "key" | "signature" | "severity">, ack: IssueAck | undefined): boolean {
  return !!ack && ack.issueKey === issue.key && ack.signature === issue.signature && rank(issue.severity) <= rank(ack.severity);
}

/** Every current issue, sorted, marked acknowledged where one of `acks` still covers it. */
export function findIssues(input: IssueInput, acks: readonly IssueAck[] = []): ServerIssue[] {
  const now = (input.now ?? new Date()).getTime();
  const t = ISSUE_THRESHOLDS;
  const issues: Omit<ServerIssue, "acknowledged">[] = [];
  const add = (group: string, issue: Omit<ServerIssue, "acknowledged" | "key">) => issues.push({ key: `${group}:${issue.target}`, ...issue });

  for (const c of input.containers) {
    // A run is identified by its start time: a new crash after a good run is a new state.
    const run = c.startedAt ?? "never";
    const base = { target: c.name, container: c.name };
    // One "down" issue per container; its kind and signature say how it went down.
    if (c.state === "dead") add("down", { ...base, kind: "dead", severity: "critical", signature: `dead@${run}`, params: {} });
    else if (c.state === "exited" && c.oomKilled) add("down", { ...base, kind: "oomKilled", severity: "critical", signature: `oom@${run}`, params: {} });
    else if (c.state === "exited" && !CLEAN_EXIT.has(c.exitCode))
      add("down", { ...base, kind: "crashed", severity: "critical", signature: `exit${c.exitCode}@${run}`, params: { code: c.exitCode } });
    else if (c.state === "exited" && MEANT_TO_RUN.has(c.restartPolicy))
      add("down", { ...base, kind: "stoppedExpected", severity: "warning", signature: `stopped@${run}`, params: { code: c.exitCode } });

    const recentStart = c.startedAt !== null && now - Date.parse(c.startedAt) < t.restartLoopWindowMinutes * 60_000;
    if (c.state === "restarting" || (c.state === "running" && c.restartCount >= t.restartLoopCount && recentStart))
      add("loop", { ...base, kind: "restartLoop", severity: "critical", signature: `loop@${c.imageId}`, params: { count: c.restartCount } });

    if (c.state === "running" && c.health === "unhealthy") add("health", { ...base, kind: "unhealthy", severity: "critical", signature: `unhealthy@${run}`, params: {} });

    const load = c.state === "running" ? input.load.get(c.name) : undefined;
    if (load?.cpuPct != null && load.cpuPct >= t.containerCpuPct)
      add("cpu", { ...base, kind: "cpuHigh", severity: "warning", signature: `cpu@${run}`, params: { value: Math.round(load.cpuPct), minutes: t.sustainedMinutes } });
    if (load?.memPct != null && load.memPct >= t.containerMemPct)
      add("mem", { ...base, kind: "memHigh", severity: "warning", signature: `mem@${run}`, params: { value: Math.round(load.memPct), minutes: t.sustainedMinutes } });

    const digest = input.updates.get(c.name);
    if (digest) add("update", { ...base, kind: "updateAvailable", severity: "info", signature: digest, params: {} });
  }

  for (const disk of input.host?.disks ?? []) {
    if (disk.notMounted || disk.total <= 0) continue;
    const pct = (disk.used / disk.total) * 100;
    const target = disk.label;
    // Same key for both levels: crossing 90% after acknowledging 80% counts as getting worse.
    if (pct > t.diskCriticalPct) add("disk", { target, container: null, kind: "diskCritical", severity: "critical", signature: "disk", params: { value: Math.round(pct) } });
    else if (pct > t.diskWarningPct) add("disk", { target, container: null, kind: "diskWarning", severity: "warning", signature: "disk", params: { value: Math.round(pct) } });
  }

  if (input.hostLoad?.cpuPct != null && input.hostLoad.cpuPct >= t.hostCpuPct)
    add("cpu", { target: "host", container: null, kind: "hostCpuHigh", severity: "warning", signature: "host", params: { value: Math.round(input.hostLoad.cpuPct), minutes: t.sustainedMinutes } });
  if (input.hostLoad?.memPct != null && input.hostLoad.memPct >= t.hostMemPct)
    add("mem", { target: "host", container: null, kind: "hostMemHigh", severity: "warning", signature: "host", params: { value: Math.round(input.hostLoad.memPct), minutes: t.sustainedMinutes } });

  const byKey = new Map(acks.map((ack) => [ack.issueKey, ack]));
  return sortIssues(issues.map((issue) => ({ ...issue, acknowledged: isCovered(issue, byKey.get(issue.key)) })));
}

/**
 * Acknowledgements whose issue is gone (the container was started, the disk cleaned up). They are
 * dropped so the same problem coming back later shows as active again.
 */
export function staleAcks(issues: readonly Pick<ServerIssue, "key">[], acks: readonly IssueAck[]): string[] {
  const present = new Set(issues.map((issue) => issue.key));
  return acks.filter((ack) => !present.has(ack.issueKey)).map((ack) => ack.issueKey);
}
