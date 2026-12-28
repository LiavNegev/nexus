import { describe, expect, it } from "vitest";
import { nextSeen, printTransition, wasCancelled, type SeenPrint } from "./alerts";

const now = new Date("2026-12-28T12:00:00Z");
const seen = (state: SeenPrint["state"], minutesAgo = 1): SeenPrint => ({ prefix: "a1", state, seenAt: new Date(now.getTime() - minutesAgo * 60_000).toISOString() });

describe("printTransition", () => {
  it.each([
    ["printing", "finished", "finished"],
    ["paused", "finished", "finished"],
    ["printing", "failed", "failed"],
    ["paused", "failed", "failed"],
    ["printing", "paused", null],
    ["printing", "idle", null],
    ["printing", "offline", null],
    ["printing", "unknown", null],
    ["finished", "finished", null],
    ["failed", "failed", null],
    ["idle", "finished", null],
    ["preparing", "failed", null],
  ] as const)("%s -> %s is %s", (from, to, expected) => {
    expect(printTransition(seen(from), "a1", to, now)).toBe(expected);
  });
  it("says nothing at first sight, for another printer, or after a day of silence", () => {
    expect(printTransition(undefined, "a1", "finished", now)).toBeNull();
    expect(printTransition(seen("printing"), "p1s", "finished", now)).toBeNull();
    expect(printTransition(seen("printing", 25 * 60), "a1", "finished", now)).toBeNull();
  });
  it("a print that ends while Home Assistant is away is reported afterwards, once", () => {
    let last: SeenPrint | undefined = seen("printing", 30);
    last = nextSeen(last, "a1", "offline", now);
    last = nextSeen(last, "a1", "unknown", now);
    expect(last?.state).toBe("printing");
    expect(printTransition(last, "a1", "finished", now)).toBe("finished");
    last = nextSeen(last, "a1", "finished", now);
    expect(printTransition(last, "a1", "finished", now)).toBeNull();
  });
});

it("knows a print the user stopped from one that failed", () => {
  expect(wasCancelled([{ attributes: {} }, { attributes: { code: "0300_400C", error: "The task was canceled." } }])).toBe(true);
  expect(wasCancelled([{ attributes: { code: "0700_8006" } }])).toBe(false);
  expect(wasCancelled([])).toBe(false);
});
