import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import type { AppInstallStatus, AppJobAction } from "@panel/db/schema";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

// Database side of the app store. The web app creates installs and jobs; the
// agent claims jobs, appends their log and records the outcome. The agent's
// Postgres role may only touch these two tables (and add notifications).

const { appInstalls: installs, appJobs: jobs } = schema;

export interface InstallView {
  appId: string;
  status: AppInstallStatus;
  fieldValues: Record<string, string | number | boolean>;
  ports: Record<string, number>;
  installedAt: string;
}

export interface JobView {
  id: string;
  appId: string;
  action: AppJobAction;
  status: "queued" | "running" | "done" | "failed";
  log: string;
  error: string | null;
  requestedAt: string;
  finishedAt: string | null;
}

type JobRow = typeof jobs.$inferSelect;

function toJobView(row: JobRow): JobView {
  return {
    id: row.id,
    appId: row.appId,
    action: row.action,
    status: row.status,
    log: row.log,
    error: row.error,
    requestedAt: row.requestedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

// ----- web side -----

export async function listInstalls(db: Database): Promise<InstallView[]> {
  const rows = await db.select().from(installs).orderBy(installs.installedAt);
  return rows.map((row) => ({
    appId: row.appId,
    status: row.status,
    fieldValues: row.fieldValues,
    ports: row.ports,
    installedAt: row.installedAt.toISOString(),
  }));
}

/** The newest job of each app that is still waiting or running. */
export async function activeJobs(db: Database): Promise<JobView[]> {
  const rows = await db.select().from(jobs).where(inArray(jobs.status, ["queued", "running"])).orderBy(desc(jobs.requestedAt));
  return rows.map(toJobView);
}

export async function getJob(db: Database, id: string): Promise<JobView | null> {
  const [row] = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
  return row ? toJobView(row) : null;
}

export async function lastJob(db: Database, appId: string): Promise<JobView | null> {
  const [row] = await db.select().from(jobs).where(eq(jobs.appId, appId)).orderBy(desc(jobs.requestedAt)).limit(1);
  return row ? toJobView(row) : null;
}

export type QueueResult = { ok: true; jobId: string } | { ok: false; error: "already_installed" | "not_installed" | "busy" };

/** Records the install and queues the job that performs it. */
export async function queueInstall(
  db: Database,
  userId: string,
  appId: string,
  input: { fields: Record<string, string | boolean>; passwords: Record<string, string>; webPort?: number },
): Promise<QueueResult> {
  return db.transaction(async (tx) => {
    await lockApp(tx, appId);
    const [existing] = await tx.select({ status: installs.status }).from(installs).where(eq(installs.appId, appId)).limit(1);
    if (existing && existing.status !== "failed") return { ok: false, error: "already_installed" } as const;
    if (await hasActiveJob(tx, appId)) return { ok: false, error: "busy" } as const;
    await tx
      .insert(installs)
      .values({ userId, appId, status: "installing", fieldValues: input.fields })
      .onConflictDoUpdate({ target: installs.appId, set: { status: "installing", fieldValues: input.fields, updatedAt: new Date() } });
    const [job] = await tx
      .insert(jobs)
      .values({ userId, appId, action: "install", options: { fields: input.fields, passwords: input.passwords, webPort: input.webPort ?? null } })
      .returning({ id: jobs.id });
    return { ok: true, jobId: job!.id } as const;
  });
}

/** Queues start/stop/restart/update/uninstall for an installed app. */
export async function queueAction(
  db: Database,
  userId: string,
  appId: string,
  action: Exclude<AppJobAction, "install">,
  options: Record<string, unknown> = {},
): Promise<QueueResult> {
  return db.transaction(async (tx) => {
    await lockApp(tx, appId);
    const [existing] = await tx.select({ id: installs.id }).from(installs).where(eq(installs.appId, appId)).limit(1);
    if (!existing) return { ok: false, error: "not_installed" } as const;
    if (await hasActiveJob(tx, appId)) return { ok: false, error: "busy" } as const;
    const [job] = await tx.insert(jobs).values({ userId, appId, action, options }).returning({ id: jobs.id });
    return { ok: true, jobId: job!.id } as const;
  });
}

/**
 * Container updates from the Server page share this queue (and the agent that runs it), so no
 * new table is needed. Their app id is "container:<name>", which no catalog app can have.
 */
export const CONTAINER_JOB_PREFIX = "container:";

export interface ContainerUpdateOptions {
  /** The container as the person saw it when they confirmed: the agent refuses if it changed since. */
  containerId: string;
  /** Image reference to pull again, tag included: the update never moves to another tag. */
  image: string;
}

/** Queues "pull the same tag again and recreate the container"; one job per container at a time. */
export async function queueContainerUpdate(db: Database, userId: string, name: string, options: ContainerUpdateOptions): Promise<QueueResult> {
  const appId = `${CONTAINER_JOB_PREFIX}${name}`;
  return db.transaction(async (tx) => {
    await lockApp(tx, appId);
    if (await hasActiveJob(tx, appId)) return { ok: false, error: "busy" } as const;
    const [job] = await tx.insert(jobs).values({ userId, appId, action: "update", options: { ...options } }).returning({ id: jobs.id });
    return { ok: true, jobId: job!.id } as const;
  });
}

/** Serializes queueing for one app until the transaction ends, so two requests cannot both pass the checks. */
async function lockApp(tx: Pick<Database, "execute">, appId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`app:${appId}`}))`);
}

async function hasActiveJob(tx: Pick<Database, "select">, appId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.appId, appId), inArray(jobs.status, ["queued", "running"])))
    .limit(1);
  return row !== undefined;
}

// ----- agent side -----

export type ClaimedJob = JobRow;

/** Takes the oldest queued job and marks it running. Null when there is none. */
export async function claimNextJob(db: Database): Promise<ClaimedJob | null> {
  const result = await db.execute<{ id: string }>(sql`
    update app_jobs set status = 'running', started_at = now()
    where id = (select id from app_jobs where status = 'queued' order by requested_at limit 1 for update skip locked)
    returning id`);
  const id = result.rows[0]?.id;
  if (!id) return null;
  const [row] = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
  return row ?? null;
}

/** After an agent restart nothing is running any more: those jobs failed half way. */
export async function failInterruptedJobs(db: Database): Promise<void> {
  const interrupted = await db
    .update(jobs)
    .set({ status: "failed", error: "interrupted: the agent restarted during this job", finishedAt: new Date(), options: withoutPasswords })
    .where(eq(jobs.status, "running"))
    .returning({ appId: jobs.appId, action: jobs.action });
  for (const job of interrupted) {
    if (job.action === "install") await setInstallStatus(db, job.appId, "failed");
  }
}

const MAX_LOG = 40_000;

/** Adds output to the job's log, keeping only the newest part of very long logs. */
export async function appendJobLog(db: Database, id: string, text: string): Promise<void> {
  if (!text) return;
  await db
    .update(jobs)
    .set({ log: sql`right(${jobs.log} || ${text}, ${MAX_LOG})` })
    .where(eq(jobs.id, id));
}

/** Replaces the job's options, used to remove passwords once the agent has read them. */
export async function replaceJobOptions(db: Database, id: string, options: Record<string, unknown>): Promise<void> {
  await db.update(jobs).set({ options }).where(eq(jobs.id, id));
}

/** Whatever happened in a job, the passwords it carried do not outlive it. */
const withoutPasswords = sql`${jobs.options} - 'passwords'`;

export async function finishJob(db: Database, id: string, error: string | null): Promise<void> {
  await db
    .update(jobs)
    .set({ status: error ? "failed" : "done", error: error?.slice(0, 2000) ?? null, finishedAt: new Date(), options: withoutPasswords })
    .where(eq(jobs.id, id));
}

export async function getInstall(db: Database, appId: string) {
  const [row] = await db.select().from(installs).where(eq(installs.appId, appId)).limit(1);
  return row ?? null;
}

export async function setInstallStatus(db: Database, appId: string, status: AppInstallStatus, ports?: Record<string, number>): Promise<void> {
  await db
    .update(installs)
    .set({ status, updatedAt: new Date(), ...(ports ? { ports } : {}) })
    .where(eq(installs.appId, appId));
}

export async function deleteInstall(db: Database, appId: string): Promise<void> {
  await db.delete(installs).where(eq(installs.appId, appId));
}

/** Host ports already given to other installed apps, so two installs never get the same one. */
export async function portsOfOtherInstalls(db: Database, appId: string): Promise<number[]> {
  const rows = await db.select({ appId: installs.appId, ports: installs.ports }).from(installs);
  return rows.filter((row) => row.appId !== appId).flatMap((row) => Object.values(row.ports));
}
