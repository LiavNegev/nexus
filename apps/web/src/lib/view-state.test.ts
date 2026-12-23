import { beforeEach, describe, expect, it } from "vitest";
import { clearViewState, isRecent, pickOption, readLastScreen, readView, REOPEN_WINDOW_MS, reopenTargets, saveLastScreen, writeView } from "./view-state";

function fakeStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    key: (index: number) => [...map.keys()][index] ?? null,
    get length() {
      return map.size;
    },
  };
}

beforeEach(() => clearViewState(null));

describe("remembered modes", () => {
  it("survive a reload and fall back when the option is gone", () => {
    const store = fakeStorage();
    writeView("tasks.list.own", "b", store);
    expect([...store.map]).toEqual([["nx.view.tasks.list.own", "b"]]);
    expect(pickOption(readView("tasks.list.own", store), "a", ["a", "b"])).toBe("b");
    expect(pickOption("deleted", "a", ["a", "b"])).toBe("a");
    expect(pickOption(null, 7, [7, 30, 90])).toBe(7);
    expect(pickOption("30", 7, [7, 30, 90])).toBe(30);
    expect(pickOption<boolean>("true", false, [true, false])).toBe(true);
  });

  it("another tab's change does not move this one", () => {
    const store = fakeStorage();
    expect(readView("x", store)).toBeNull();
    store.setItem("nx.view.x", "other tab");
    expect(readView("x", store)).toBeNull();
  });
});

describe("the last screen", () => {
  it("counts as recent for three hours", () => {
    const store = fakeStorage();
    saveLastScreen("/tasks?list=1", 1_000, store);
    const last = readLastScreen(store)!;
    expect(last).toEqual({ path: "/tasks?list=1", at: 1_000 });
    expect(isRecent(last, 1_000 + REOPEN_WINDOW_MS - 1)).toBe(true);
    expect(isRecent(last, 1_000 + REOPEN_WINDOW_MS)).toBe(false);
    expect(isRecent(last, 0)).toBe(false);
  });

  it("never leaves the panel and ignores broken values", () => {
    const store = fakeStorage();
    for (const path of ["//evil.example", "https://evil.example", "/\\evil.example", ""]) {
      saveLastScreen(path, 1, store);
      expect(readLastScreen(store)).toBeNull();
    }
    store.setItem("nx.screen", "{broken");
    expect(readLastScreen(store)).toBeNull();
  });

  it("falls back from a detail page to its module, and to Home when the module is not theirs", () => {
    const screens = ["/", "/shared", "/server", "/shopping"];
    expect(reopenTargets("/server/web", screens)).toEqual(["/server/web", "/server"]);
    expect(reopenTargets("/shopping?instance=1", screens)).toEqual(["/shopping?instance=1", "/shopping"]);
    expect(reopenTargets("/shopping", screens)).toEqual(["/shopping"]);
    expect(reopenTargets("/admin", screens)).toEqual([]);
    expect(reopenTargets("/", screens)).toEqual([]);
  });
});

it("sign-out forgets modes, the older saved choices and the last screen, and nothing else", () => {
  const store = fakeStorage();
  writeView("shopping.store.own", "true", store);
  saveLastScreen("/shopping", 1, store);
  store.setItem("panel.calendar.view", "agenda");
  store.setItem("panel.server.sort", "cpu");
  // Check-offs still waiting for a connection, and the theme, are not view state.
  store.setItem("panel.shopping.pending", "[1]");
  store.setItem("theme", "dark");
  clearViewState(store);
  expect([...store.map.keys()].sort()).toEqual(["panel.shopping.pending", "theme"]);
  expect(readView("shopping.store.own", store)).toBeNull();
});
