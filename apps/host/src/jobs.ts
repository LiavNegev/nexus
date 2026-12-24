import { randomUUID } from "node:crypto";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { JobItem, JobKind, JobStatus, JobStep, ServerJob, Warning } from "./types.ts";

// Jobs live as files, so they survive the service, Docker and the panel:
//   <stateDir>/jobs/<id>/job.json   state (replaced atomically)
//   <stateDir>/jobs/<id>/log.txt    log
//   <stateDir>/jobs/<id>/undo.json  how to undo a container update that was cut off
//   <stateDir>/active               id of the one running job (created with O_EXCL)

export interface JobRecord extends ServerJob {
  acceptWarnings: Warning[];
  bootId: string;
  /** Process id when the job is a plain process; systemd jobs are found by their unit name. */
  pid: number | null;
  /** The job was cut off and is now only undoing its half-done work. */
  recovering: boolean;
}

const KEEP_JOBS = 50;
const MAX_LOG_BYTES = 4 * 1024 * 1024;
const MAX_LOG_ANSWER = 64 * 1024;
export const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const isActive = (job: Pick<ServerJob, "status">) => job.status === "queued" || job.status === "running";
export const readBootId = () => readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();

export function writeAtomic(file: string, value: unknown): void {
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(value), { mode: 0o600 });
  renameSync(temp, file);
}

/** Only what the contract names. */
export function publicJob(job: JobRecord): ServerJob {
  const { id, kind, target, status, step, progressPct, error, startedAt, finishedAt, items } = job;
  return { id, kind, target, status, step, progressPct, error, startedAt, finishedAt, items };
}

/** What a job whose process is gone turned into. */
export function afterProcessGone(job: Pick<JobRecord, "kind" | "bootId">, bootId: string): "succeeded" | "interrupted" {
  return (job.kind === "reboot" || job.kind === "shutdown") && job.bootId !== bootId ? "succeeded" : "interrupted";
}

export class JobStore {
  private readonly dir: string;
  private readonly lock: string;

  constructor(stateDir: string) {
    this.dir = path.join(stateDir, "jobs");
    this.lock = path.join(stateDir, "active");
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
  }

  folder(id: string): string {
    if (!JOB_ID.test(id)) throw new Error("not a job id");
    return path.join(this.dir, id);
  }

  get(id: string): JobRecord | null {
    if (!JOB_ID.test(id)) return null;
    try {
      return JSON.parse(readFileSync(path.join(this.folder(id), "job.json"), "utf8")) as JobRecord;
    } catch {
      return null;
    }
  }

  save(job: JobRecord): void {
    writeAtomic(path.join(this.folder(job.id), "job.json"), job);
  }

  /** Newest first. */
  list(limit = KEEP_JOBS): JobRecord[] {
    return readdirSync(this.dir)
      .map((id) => this.get(id))
      .filter((job) => job !== null)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .slice(0, limit);
  }

  /** The job holding the lock, finished or not. */
  holder(): JobRecord | null {
    try {
      return this.get(readFileSync(this.lock, "utf8").trim());
    } catch {
      return null;
    }
  }

  /** Creates a job, or names the one already running. */
  create(kind: JobKind, target: string | null, options: { acceptWarnings?: Warning[]; items?: string[] } = {}): { job: JobRecord } | { busy: string } {
    const id = randomUUID();
    // Twice: a lock left by a finished or lost job is removed on the first try.
    for (let attempt = 0; ; attempt++) {
      try {
        writeFileSync(this.lock, id, { flag: "wx", mode: 0o600 });
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        const holder = this.holder();
        if (holder && isActive(holder)) return { busy: holder.id };
        if (attempt > 0) throw new Error("the job lock cannot be taken");
        rmSync(this.lock, { force: true });
      }
    }
    const job: JobRecord = {
      id, kind, target,
      status: "queued", step: null, progressPct: null, error: null,
      startedAt: new Date().toISOString(), finishedAt: null,
      items: (options.items ?? []).map((name): JobItem => ({ name, status: "queued", error: null })),
      acceptWarnings: options.acceptWarnings ?? [],
      bootId: readBootId(), pid: null, recovering: false,
    };
    try {
      mkdirSync(this.folder(id), { mode: 0o700 });
      this.save(job);
      this.prune();
    } catch (error) {
      rmSync(this.lock, { force: true });
      throw error;
    }
    return { job };
  }

  finish(job: JobRecord, status: Exclude<JobStatus, "queued" | "running">, error: string | null): void {
    Object.assign(job, { status, error, step: null, finishedAt: new Date().toISOString(), progressPct: status === "succeeded" ? 100 : job.progressPct });
    this.save(job);
    if (this.holder()?.id === job.id) rmSync(this.lock, { force: true });
  }

  private prune(): void {
    for (const old of this.list(Infinity).slice(KEEP_JOBS)) if (!isActive(old)) rmSync(this.folder(old.id), { recursive: true, force: true });
  }

  /** Log text from a byte offset on, never cutting a character in half. */
  readLog(id: string, after: number): { log: string; logOffset: number } {
    const file = path.join(this.folder(id), "log.txt");
    if (!existsSync(file)) return { log: "", logOffset: 0 };
    const size = statSync(file).size;
    const start = Math.min(after, size);
    const buffer = Buffer.alloc(Math.min(MAX_LOG_ANSWER, size - start));
    const fd = openSync(file, "r");
    let read = 0;
    try {
      read = readSync(fd, buffer, 0, buffer.length, start);
    } finally {
      closeSync(fd);
    }
    const end = wholeCharacters(buffer.subarray(0, read));
    return { log: buffer.subarray(0, end).toString("utf8"), logOffset: start + end };
  }
}

/** Length of the buffer without a UTF-8 character that is cut off at its end. */
export function wholeCharacters(buffer: Buffer): number {
  let lead = buffer.length - 1;
  while (lead >= 0 && buffer.length - lead < 4 && (buffer[lead]! & 0xc0) === 0x80) lead--;
  if (lead < 0) return buffer.length;
  const byte = buffer[lead]!;
  const length = byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : byte >= 0xc0 ? 2 : 1;
  return buffer.length - lead < length ? lead : buffer.length;
}

/** Appends to a job's log. Known secret values are blanked, even if a program prints them in an error. */
export class JobLog {
  private readonly file: string;
  private readonly secrets = new Set<string>();
  private size: number;
  private rest = "";

  constructor(file: string) {
    this.file = file;
    this.size = existsSync(file) ? statSync(file).size : 0;
  }

  hide(values: Iterable<string>): void {
    // Short values ("1", "true", a port) would blank half the log and protect nothing.
    for (const value of values) if (value.length >= 6) this.secrets.add(value);
  }

  line(text: string): void {
    this.flush();
    this.append(`${new Date().toISOString().slice(11, 19)} ${text}\n`);
  }

  /** Raw program output; kept back until the line is complete, so a secret is never cut in two. */
  write(chunk: Buffer | string): void {
    const text = this.rest + chunk.toString("utf8").replaceAll("\r", "\n");
    const cut = text.lastIndexOf("\n") + 1;
    this.rest = text.slice(cut);
    if (cut > 0) this.append(text.slice(0, cut).split("\n").filter((l) => l.trim() !== "").map((l) => `  ${l}\n`).join(""));
  }

  flush(): void {
    if (this.rest) {
      const rest = this.rest;
      this.rest = "";
      this.append(`  ${rest}\n`);
    }
  }

  private append(text: string): void {
    if (this.size >= MAX_LOG_BYTES || text === "") return;
    let clean = text;
    for (const secret of [...this.secrets].sort((a, b) => b.length - a.length)) clean = clean.replaceAll(secret, "***");
    this.size += Buffer.byteLength(clean);
    if (this.size >= MAX_LOG_BYTES) clean += "(log is full; the rest is not recorded)\n";
    appendFileSync(this.file, clean, { mode: 0o600 });
  }
}

/** What a running job gets: its record, its log and a way to report progress. */
export interface JobContext {
  store: JobStore;
  job: JobRecord;
  log: JobLog;
  step(step: JobStep, progressPct?: number): void;
}

export function jobContext(store: JobStore, job: JobRecord): JobContext {
  return {
    store,
    job,
    log: new JobLog(path.join(store.folder(job.id), "log.txt")),
    step(step, progressPct) {
      job.step = step;
      // With several containers the bar follows the finished ones, not each one's steps.
      if (progressPct !== undefined && job.items.length === 0) job.progressPct = progressPct;
      store.save(job);
    },
  };
}
