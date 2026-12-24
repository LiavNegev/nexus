import type { components } from "@panel/core/api/openapi";

export type ServerJob = components["schemas"]["ServerJob"];
type JobDetail = components["schemas"]["ServerJobDetail"];

export const isActive = (job: Pick<ServerJob, "status">) => job.status === "queued" || job.status === "running";

const POLL_MS = 1_500;
const MAX_RETRY_MS = 10_000;
/** The contract asks for at least 10 minutes: a Nexus update builds images, a server restarts slowly. */
export const GIVE_UP_MS = 15 * 60_000;
/** Enough to read what happened; a full apt run is far below it. */
const MAX_LOG = 300_000;

/** 1, 2, 4, 8, then every 10 seconds. */
export const retryDelay = (failures: number) => Math.min(1000 * 2 ** (failures - 1), MAX_RETRY_MS);

/**
 * following: answers arrive. reconnecting: they stopped; expected while Nexus, Docker or the
 * server restarts. lost: no answer for GIVE_UP_MS. gone: the server does not know the job.
 * signed_out: the session ended meanwhile.
 */
export type Connection = "following" | "reconnecting" | "lost" | "gone" | "signed_out";

export interface JobState {
  id: string;
  job: ServerJob | null;
  log: string;
  connection: Connection;
}

/** What one poll brought: the job, a definite "no", or no usable answer. */
export type Poll = JobDetail | "gone" | "signed_out" | "unreachable";

export async function pollJob(id: string, after: number): Promise<Poll> {
  try {
    const response = await fetch(`/api/v1/server/jobs/${id}?after=${after}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    // A proxy in front of a stopped panel answers with its own HTML pages, also with 200 or 404:
    // only the panel's JSON counts as an answer.
    const body = (await response.json()) as JobDetail & { error?: string };
    if (response.ok && body.job) return body;
    if (response.status === 404 && body.error === "not_found") return "gone";
    if (response.status === 401 || (response.status === 403 && body.error === "forbidden")) return "signed_out";
  } catch {
    // Falls through: the panel is restarting, or there is no connection.
  }
  return "unreachable";
}

interface Options {
  id: string;
  poll: (id: string, after: number) => Promise<Poll>;
  /** Waits up to `ms`; may return early (the tab came back to the front, the network is back). */
  wait: (ms: number) => Promise<void>;
  now: () => number;
  cancelled: () => boolean;
  onState: (state: JobState) => void;
}

/** Follows a job to its end, through restarts of everything it depends on. Resolves with the last state. */
export async function followJob({ id, poll, wait, now, cancelled, onState }: Options): Promise<JobState> {
  let state: JobState = { id, job: null, log: "", connection: "following" };
  let after = 0;
  let failures = 0;
  let lastAnswer = now();
  const update = (change: Partial<JobState>) => {
    state = { ...state, ...change };
    onState(state);
  };

  for (;;) {
    const answer = await poll(id, after);
    if (cancelled()) return state;
    if (typeof answer === "object") {
      failures = 0;
      lastAnswer = now();
      const more = answer.logOffset > after;
      after = answer.logOffset;
      update({ job: answer.job, log: (state.log + answer.log).slice(-MAX_LOG), connection: "following" });
      // The log comes in pieces: a finished job is done only when its last piece is here.
      if (!isActive(answer.job) && !more) return state;
      await wait(more && !isActive(answer.job) ? 0 : POLL_MS);
    } else if (answer === "gone") {
      update({ connection: "gone" });
      return state;
    } else {
      failures += 1;
      // One "signed out" can be a panel that is still starting; three in a row are real.
      if (answer === "signed_out" && failures >= 3) {
        update({ connection: "signed_out" });
        return state;
      }
      if (now() - lastAnswer >= GIVE_UP_MS) {
        update({ connection: "lost" });
        return state;
      }
      // A single missed poll is just a hiccup, not worth a message.
      if (failures > 1) update({ connection: "reconnecting" });
      await wait(retryDelay(failures));
    }
    if (cancelled()) return state;
  }
}
