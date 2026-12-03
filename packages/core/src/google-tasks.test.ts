import { describe, expect, it } from "vitest";
import { GoogleError } from "./google-calendar";
import { dueFromGoogle, dueToGoogle, toGooglePatch, toGoogleInsert, toTask, toTaskList } from "./google-tasks";

describe("due dates", () => {
  it("keeps only the date from Google's midnight-UTC timestamp", () => {
    expect(dueFromGoogle("2026-12-05T00:00:00.000Z")).toBe("2026-12-05");
    expect(dueFromGoogle("2026-12-05T00:00:00Z")).toBe("2026-12-05");
    expect(dueFromGoogle(undefined)).toBeNull();
    expect(dueFromGoogle("")).toBeNull();
    expect(dueFromGoogle("garbage")).toBeNull();
  });

  it("sends the date as midnight UTC, so the day does not shift in any time zone", () => {
    expect(dueToGoogle("2026-12-05")).toBe("2026-12-05T00:00:00.000Z");
    expect(dueFromGoogle(dueToGoogle("2027-01-01"))).toBe("2027-01-01");
  });
});

describe("toTask", () => {
  it("maps an open task with a parent and a due date", () => {
    expect(toTask("L1", { id: "t1", title: "Buy milk", notes: "2 liters", status: "needsAction", due: "2026-12-05T00:00:00.000Z", parent: "t0", position: "0001" })).toEqual({
      id: "t1",
      listId: "L1",
      title: "Buy milk",
      notes: "2 liters",
      status: "needsAction",
      due: "2026-12-05",
      completedAt: null,
      parentId: "t0",
      position: "0001",
    });
  });

  it("maps a completed task and fills the gaps Google leaves out", () => {
    expect(toTask("L1", { id: "t2", status: "completed", completed: "2026-12-01T10:00:00.000Z" })).toMatchObject({
      title: "",
      notes: null,
      status: "completed",
      completedAt: "2026-12-01T10:00:00.000Z",
      due: null,
      parentId: null,
      position: "",
    });
    // A task that is open again must not report a completion time.
    expect(toTask("L1", { id: "t3", status: "needsAction", completed: "2026-12-01T10:00:00.000Z" }).completedAt).toBeNull();
  });
});

describe("toTaskList", () => {
  it("maps title and update time", () => {
    expect(toTaskList({ id: "L1", title: "Home", updated: "2026-12-01T10:00:00.000Z" })).toEqual({ id: "L1", title: "Home", updatedAt: "2026-12-01T10:00:00.000Z" });
  });
});

describe("request bodies", () => {
  it("insert leaves out empty fields", () => {
    expect(toGoogleInsert({ title: "A" })).toEqual({ title: "A" });
    expect(toGoogleInsert({ title: "A", notes: null, due: null })).toEqual({ title: "A" });
    expect(toGoogleInsert({ title: "A", notes: "n", due: "2026-12-05" })).toEqual({ title: "A", notes: "n", due: "2026-12-05T00:00:00.000Z" });
  });

  it("patch sends only what changed and clears with null", () => {
    expect(toGooglePatch({ title: "B" })).toEqual({ title: "B" });
    expect(toGooglePatch({ notes: null, due: null })).toEqual({ notes: null, due: null });
    expect(toGooglePatch({ due: "2026-12-06" })).toEqual({ due: "2026-12-06T00:00:00.000Z" });
  });

  it("completing sets `completed`, reopening clears it", () => {
    const now = new Date("2026-12-02T08:00:00Z");
    expect(toGooglePatch({ status: "completed" }, now)).toEqual({ status: "completed", completed: "2026-12-02T08:00:00.000Z" });
    expect(toGooglePatch({ status: "needsAction" }, now)).toEqual({ status: "needsAction", completed: null });
  });
});

describe("scope-insufficient detection", () => {
  it("recognises both of Google's reason formats on a 403", () => {
    expect(new GoogleError("x", 403, "PERMISSION_DENIED", ["ACCESS_TOKEN_SCOPE_INSUFFICIENT"]).scopeInsufficient).toBe(true);
    expect(new GoogleError("x", 403, "PERMISSION_DENIED", ["insufficientPermissions"]).scopeInsufficient).toBe(true);
  });

  it("does not mistake other failures for a missing scope", () => {
    expect(new GoogleError("x", 403, "PERMISSION_DENIED", ["rateLimitExceeded"]).scopeInsufficient).toBe(false);
    expect(new GoogleError("x", 403).scopeInsufficient).toBe(false);
    expect(new GoogleError("x", 401, "UNAUTHENTICATED", ["ACCESS_TOKEN_SCOPE_INSUFFICIENT"]).scopeInsufficient).toBe(false);
  });
});
