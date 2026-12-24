// The answers of the /server API (contracts/openapi.yaml). Written out here because the service is
// copied to the host alone, without the workspace; contract.test.ts fails when they drift apart.

export type UpdateStatus = "current" | "available" | "unknown";
export type BlockReason = "own_stack" | "store_app" | "not_compose" | "compose_missing" | "local_image" | "pinned_digest" | "database_major";
export type Warning = "compose_changed" | "backup_incomplete" | "restarts_dependents";
export const WARNINGS: readonly Warning[] = ["compose_changed", "backup_incomplete", "restarts_dependents"];

export interface ContainerUpdate {
  name: string;
  project: string | null;
  image: string;
  status: UpdateStatus;
  currentVersion: string | null;
  newVersion: string | null;
  blocked: BlockReason | null;
  warnings: Warning[];
}

export type MountReason = "read_only" | "too_large" | "shared" | "system";
export interface PlanMount {
  source: string;
  destination: string;
  bytes: number | null;
  backedUp: boolean;
  reason: MountReason | null;
}

export interface ContainerUpdatePlan {
  container: ContainerUpdate;
  mounts: PlanMount[];
  backupBytes: number;
  freeBytes: number;
  healthCheck: boolean;
  databaseDump: boolean;
}

export type ComponentId = "nexus" | "cloudflared" | "docker";
export const COMPONENTS: readonly ComponentId[] = ["nexus", "cloudflared", "docker"];
export interface ServerComponent {
  id: ComponentId;
  installed: boolean;
  status: UpdateStatus;
  currentVersion: string | null;
  newVersion: string | null;
  blocked: "local_changes" | "not_fast_forward" | "not_git" | null;
}

export interface DebianPackage {
  name: string;
  currentVersion: string | null;
  newVersion: string;
  security: boolean;
}
export interface DebianUpdates {
  checkedAt: string | null;
  packages: DebianPackage[];
  rebootRequired: boolean;
  restartsDocker: boolean;
  blocked: "would_remove" | "release_change" | null;
}

export type JobKind = "check" | "container_update" | "container_update_all" | "component_update" | "debian_upgrade" | "reboot" | "shutdown";
export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "rolled_back" | "interrupted";
export type JobStep =
  | "checking" | "backing_up" | "pulling" | "building" | "stopping" | "installing"
  | "starting" | "health_check" | "rolling_back" | "waiting_for_host";
export interface JobItem {
  name: string;
  status: "queued" | "running" | "succeeded" | "failed" | "rolled_back" | "skipped";
  error: string | null;
}
export interface ServerJob {
  id: string;
  kind: JobKind;
  target: string | null;
  status: JobStatus;
  step: JobStep | null;
  progressPct: number | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  items: JobItem[];
}

export interface ServerUpdates {
  host: { available: boolean; version: string | null; dryRun: boolean };
  checkedAt: string | null;
  containers: ContainerUpdate[];
  components: ServerComponent[];
  debian: DebianUpdates | null;
  activeJob: ServerJob | null;
}

/** A failure with one of the contract's error codes; the message goes to the job log only. */
export class JobError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}
