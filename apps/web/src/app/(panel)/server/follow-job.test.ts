import { afterEach, describe, expect, it, vi } from "vitest";
import { followJob, GIVE_UP_MS, pollJob, retryDelay, type JobState, type Poll, type ServerJob } from "./follow-job";

const job = (status: ServerJob["status"]): ServerJob => ({
  id: "j", kind: "component_update", target: "nexus", status, step: null, progressPct: null, error: null, startedAt: "2026-12-24T10:00:00Z", finishedAt: null, items: [],
});
const answer = (status: ServerJob["status"], log: string, logOffset: number): Poll => ({ job: job(status), log, logOffset });

/** Runs the follower on a scripted list of answers (the last one repeats) with a fake clock. */
async function follow(script: Poll[]) {
  let clock = 0;
  const asked: number[] = [];
  const states: JobState[] = [];
  const end = await followJob({
    id: "j",
    poll: async (_, after) => {
      asked.push(after);
      return script[Math.min(asked.length, script.length) - 1]!;
    },
    wait: async (ms) => void (clock += ms),
    now: () => clock,
    cancelled: () => false,
    onState: (state) => states.push(state),
  });
  return { end, asked, states, clock };
}

describe("followJob", () => {
  it("collects the log by offset until the last piece", async () => {
    const { end, asked } = await follow([answer("running", "a", 1), answer("succeeded", "b", 2), answer("succeeded", "", 2)]);
    expect(asked).toEqual([0, 1, 2]);
    expect(end).toMatchObject({ log: "ab", connection: "following", job: { status: "succeeded" } });
  });
  it("shows reconnecting while the panel restarts, then the result", async () => {
    const { end, states } = await follow([answer("running", "a", 1), "unreachable", "unreachable", "unreachable", answer("succeeded", "", 1)]);
    expect(states.map((s) => s.connection)).toEqual(["following", "reconnecting", "reconnecting", "following"]);
    expect(end).toMatchObject({ log: "a", job: { status: "succeeded" } });
  });
  it("keeps trying for at least ten minutes", async () => {
    const { end, clock } = await follow([answer("running", "", 0), "unreachable"]);
    expect(end.connection).toBe("lost");
    expect(clock).toBeGreaterThanOrEqual(GIVE_UP_MS);
    expect(GIVE_UP_MS).toBeGreaterThanOrEqual(600_000);
  });
  it("stops for an unknown job, and for a session that really ended", async () => {
    expect((await follow(["gone"])).end.connection).toBe("gone");
    expect((await follow(["signed_out"])).end.connection).toBe("signed_out");
    expect((await follow(["signed_out", answer("succeeded", "", 0)])).end.connection).toBe("following");
  });
  it("backs off to ten seconds", () => {
    expect([1, 2, 3, 4, 5, 9].map(retryDelay)).toEqual([1000, 2000, 4000, 8000, 10_000, 10_000]);
  });
});

describe("pollJob", () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (body: string, status: number) => vi.stubGlobal("fetch", async () => new Response(body, { status }));
  it("takes only the panel's own answers seriously", async () => {
    reply("<html>Bad gateway</html>", 502);
    expect(await pollJob("j", 0)).toBe("unreachable");
    reply("<html>not here</html>", 404);
    expect(await pollJob("j", 0)).toBe("unreachable");
    reply('{"error":"not_found"}', 404);
    expect(await pollJob("j", 0)).toBe("gone");
    reply('{"error":"host_unavailable"}', 503);
    expect(await pollJob("j", 0)).toBe("unreachable");
  });
});
