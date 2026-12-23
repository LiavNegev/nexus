import { describe, expect, it } from "vitest";
import { settleWithin, TIMED_OUT } from "./deadline";

const later = <T,>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

describe("settleWithin", () => {
  it("returns the value of a promise that settles in time", async () => {
    expect(await settleWithin(later(5, "page"), 100)).toEqual({ ok: true, value: "page" });
  });

  it("returns the error of a promise that fails in time (a redirect or 404 keeps its status)", async () => {
    const error = new Error("NEXT_REDIRECT");
    expect(await settleWithin(Promise.reject(error), 100)).toEqual({ ok: false, error });
  });

  it("gives up after the deadline but leaves the promise running", async () => {
    const slow = later(60, "late");
    expect(await settleWithin(slow, 10)).toBe(TIMED_OUT);
    expect(await slow).toBe("late");
  });

  it("does not leave an unhandled rejection when a timed-out promise fails later", async () => {
    const failing = new Promise((_, reject) => setTimeout(() => reject(new Error("db down")), 20));
    expect(await settleWithin(failing, 5)).toBe(TIMED_OUT);
    await expect(failing).rejects.toThrow("db down");
  });
});
