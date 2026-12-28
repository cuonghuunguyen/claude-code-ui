// @module-tag user-visible
import { beforeEach, describe, expect, it } from "vitest";
import { FOCUS_TAB, SCHEDULED_TAB, NEW_TAB, keysFinal, avatarColor, avatarColors, closeMany, closeTab, stepNoWrap, groupTabs, loadCollapsed, loadPinned, savePinned, loadTabs, moveGroup, moveGroupTo, moveTab, moveTabIn, openTab, saveCollapsed, staleTabs, openFromHash, replaceTab, insertPaneTab, saveTabs, tabFromHash, tabHash } from "./tabs.ts";

describe("tabs", () => {
  it("restored tabs the daemon does not list are stale; the new-session tab always stays", () => {
    expect(staleTabs(["a", "gone", NEW_TAB, "b"], new Set(["a", "b"]))).toEqual(["gone"]);
    expect(staleTabs(["a", NEW_TAB], new Set(["a"]))).toEqual([]);
    // GH-1112: a standalone file tab has no session, so it is never stale and never blocks the final group keys.
    expect(staleTabs(["file:@local:/x/a.ts", "gone"], new Set())).toEqual(["gone"]);
    expect(keysFinal(["file:@local:/x/a.ts"], true, () => false)).toBe(true);
  });

  it("opening a session adds its tab at the end once; opening it again only focuses it", () => {
    expect(openTab([], "a")).toEqual(["a"]);
    expect(openTab(["a", "b"], "c")).toEqual(["a", "b", "c"]);
    const tabs = ["a", "b"];
    expect(openTab(tabs, "a")).toBe(tabs);
  });

  it("closing the active tab focuses its right neighbour, else its left one, else nothing", () => {
    expect(closeTab(["a", "b", "c"], "b", "b")).toEqual({ tabs: ["a", "c"], active: "c" });
    expect(closeTab(["a", "b", "c"], "c", "c")).toEqual({ tabs: ["a", "b"], active: "b" });
    expect(closeTab(["a"], "a", "a")).toEqual({ tabs: [], active: undefined });
  });

  it("closing another tab keeps the active one", () => {
    expect(closeTab(["a", "b", "c"], "a", "c")).toEqual({ tabs: ["b", "c"], active: "c" });
    expect(closeTab(["a", NEW_TAB], NEW_TAB, "a")).toEqual({ tabs: ["a"], active: "a" });
  });

  it("drag reorder moves a tab to the drop target's slot", () => {
    expect(moveTab(["a", "b", "c"], "a", "c")).toEqual(["b", "c", "a"]);
    expect(moveTab(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
    expect(moveTab(["a", "b", "c"], "b", "b")).toEqual(["a", "b", "c"]);
    expect(moveTab(["a", "b"], "x", "a")).toEqual(["a", "b"]);
  });

  it("the new-session tab becomes the created session's tab in place", () => {
    expect(replaceTab(["a", NEW_TAB, "b"], NEW_TAB, "s")).toEqual(["a", "s", "b"]);
    // Already open elsewhere (cannot happen for a fresh id, but no duplicate either way).
    expect(replaceTab(["s", NEW_TAB], NEW_TAB, "s")).toEqual(["s"]);
    expect(replaceTab(["a"], NEW_TAB, "s")).toEqual(["a", "s"]);
  });

  it("known projects get distinct avatar colors, stable for the same set", () => {
    const root = "/home/u/tester-root/";
    const cwds = ["webapp", "api-server", "docs-site"].map((n) => root + n);
    const colors = avatarColors([...cwds, cwds[0]!]);
    expect(new Set(cwds.map((c) => avatarColor(c, colors))).size).toBe(3);
    expect(avatarColors([...cwds].reverse())).toEqual(colors);
    const nine = Array.from({ length: 9 }, (_, i) => `/p/${i}`);
    expect(new Set(nine.map((c) => avatarColor(c, avatarColors(nine)))).size).toBe(9);
  });

  it("claude-ui open <path> links (GH-1112): #open-file= and #open-folder= parse, a Windows path survives, other hashes and a standalone tab hash are not these", () => {
    const win = String.raw`C:\a b\x.ts`;
    expect(openFromHash("#open-file=" + encodeURIComponent("/x/a b.ts"))).toEqual({ kind: "file", path: "/x/a b.ts" });
    expect(openFromHash("#open-folder=" + encodeURIComponent("/x/dir"))).toEqual({ kind: "folder", path: "/x/dir" });
    expect(openFromHash("#open-file=" + encodeURIComponent(win))).toEqual({ kind: "file", path: win });
    for (const h of ["", "#open-file=", "#open-file=%E0%A4%A", "#token=abc", "#new"]) expect(openFromHash(h)).toBeUndefined();
    expect(tabFromHash("#open-file=%2Fx%2Fa.ts")).toBeUndefined();
    const ref = "file:@local:/x/a.ts";
    expect(tabFromHash(tabHash(ref))).toBe(ref);
  });

  it("the URL hash keeps the active tab, also the new-session tab", () => {
    const id = "0b5e6f1c-1111-4222-8333-444455556666";
    expect(tabFromHash(tabHash(id))).toBe(id);
    // An OpenCode session id is no UUID: its link must still open it (GH-863).
    expect(tabFromHash(tabHash("ses_e05b93227ffeNKwoybf1RL1QK4"))).toBe("ses_e05b93227ffeNKwoybf1RL1QK4");
    expect(tabFromHash(tabHash(NEW_TAB))).toBe(NEW_TAB);
    expect(tabFromHash("#focus")).toBe(FOCUS_TAB);
    expect(tabFromHash(tabHash(FOCUS_TAB))).toBe(FOCUS_TAB);
    expect(tabFromHash("#scheduled")).toBe(SCHEDULED_TAB);
    expect(tabFromHash(tabHash(SCHEDULED_TAB))).toBe(SCHEDULED_TAB);
    expect(tabFromHash("")).toBeUndefined();
    expect(tabFromHash("#token=abc")).toBeUndefined();
  });
});

describe("tabs storage", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    globalThis.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    } as Storage;
  });

  it("GH-359 pinned tabs survive a reload; garbage gives none", () => {
    expect(loadPinned()).toEqual([]);
    savePinned(["x", "y"]);
    expect(loadPinned()).toEqual(["x", "y"]);
    store.set("claude-ui.pinned-tabs", "{oops");
    expect(loadPinned()).toEqual([]);
    store.set("claude-ui.pinned-tabs", JSON.stringify(["x", 3, "x"]));
    expect(loadPinned()).toEqual(["x"]);
  });

  it("open tabs and their order survive a reload", () => {
    saveTabs(["b", NEW_TAB, "a"]);
    expect(loadTabs()).toEqual(["b", NEW_TAB, "a"]);
  });

  it("garbage in storage gives no tabs", () => {
    expect(loadTabs()).toEqual([]);
    store.set("claude-ui.tabs", "{");
    expect(loadTabs()).toEqual([]);
    store.set("claude-ui.tabs", JSON.stringify({ a: 1 }));
    expect(loadTabs()).toEqual([]);
    store.set("claude-ui.tabs", JSON.stringify(["a", 3, "a"]));
    expect(loadTabs()).toEqual(["a"]);
  });
});

describe("tab groups by project", () => {
  const cwds: Record<string, string> = { a1: "/a", b1: "/b", a2: "/a", c1: "/c", b2: "/b" };
  const cwdOf = (id: string) => cwds[id];
  const flat = (t: string[]) => [...groupTabs(t, cwdOf).values()].flat();

  it("loading an interleaved list regroups in first-seen project order", () => {
    expect(flat(["a1", "b1", "a2", "c1", "b2"])).toEqual(["a1", "a2", "b1", "b2", "c1"]);
  });

  it("a new tab of a project lands at the end of its group", () => {
    expect(flat(openTab(["a1", "b1", "c1"], "a2"))).toEqual(["a1", "a2", "b1", "c1"]);
  });

  it("keysFinal: needs the session list and every tab resolved; the new-session tab is always final", () => {
    const known = new Set(["a", "b"]);
    const has = (id: string) => known.has(id);
    expect(keysFinal(["a", "b"], true, has)).toBe(true);
    expect(keysFinal(["a", NEW_TAB, "b"], true, has)).toBe(true);
    expect(keysFinal([], true, has)).toBe(true);
    expect(keysFinal(["a", "b"], false, has)).toBe(false); // list not loaded yet
    expect(keysFinal(["a", "c"], true, has)).toBe(false); // c not resolved yet
    const plan = "plan:0f8e7d6c-1234-4abc-8def-0123456789ab"; // a pane tab waits for its owner session
    expect(keysFinal([plan], true, () => false)).toBe(false);
    expect(keysFinal([plan], true, (id) => id === plan.slice(5))).toBe(true);
    expect(keysFinal([plan], true, () => false, new Set([plan.slice(5)]))).toBe(true);
  });

  it("keysFinal: a tab whose subscribe failed counts as resolved, so it cannot hide the group chips forever (GH-201)", () => {
    const has = (id: string) => id === "a";
    expect(keysFinal(["a", "c"], true, has, new Set(["c"]))).toBe(true);
    expect(keysFinal(["a", "c", "d"], true, has, new Set(["c"]))).toBe(false);
    expect(keysFinal(["a", "c"], false, has, new Set(["c"]))).toBe(false);
  });

  it("moveTabIn reorders inside a group and ignores a move into another group", () => {
    const t = ["a1", "a2", "b1", "b2", "c1"];
    expect(moveTabIn(t, cwdOf, "a2", "a1")).toEqual(["a2", "a1", "b1", "b2", "c1"]);
    expect(moveTabIn(t, cwdOf, "a1", "b1")).toBe(t);
  });

  it("moveGroup swaps a group with its neighbour, keeps tab order, stops at the ends", () => {
    const t = ["a1", "a2", "b1", "b2", "c1"];
    expect(moveGroup(t, cwdOf, "/b", -1)).toEqual(["b1", "b2", "a1", "a2", "c1"]);
    expect(moveGroup(t, cwdOf, "/a", 1)).toEqual(["b1", "b2", "a1", "a2", "c1"]);
    expect(moveGroup(t, cwdOf, "/a", -1)).toEqual(t);
  });

  it("group moves from an interleaved stored order use the grouped order", () => {
    const t = ["a1", "b1", "a2"];
    expect(moveGroup(t, cwdOf, "/a", 1)).toEqual(["b1", "a1", "a2"]);
    expect(moveGroupTo(["a1", "b1", "a2", "c1"], cwdOf, "/c", "/a")).toEqual(["c1", "a1", "a2", "b1"]);
    expect(moveGroupTo(["a1", "b1", "a2", "c1"], cwdOf, "/a", "/c")).toEqual(["b1", "c1", "a1", "a2"]);
    expect(moveGroupTo(t, cwdOf, "/x", "/a")).toEqual(["a1", "a2", "b1"]);
  });

  it("the worktree set starts from the old key until it has its own", () => {
    saveCollapsed(new Set(["/a", "/a/wt"]), "project");
    expect([...loadCollapsed("worktree")]).toEqual(["/a", "/a/wt"]);
    saveCollapsed(new Set(["/a/wt"]), "worktree");
    saveCollapsed(new Set(), "project");
    expect([...loadCollapsed("worktree")]).toEqual(["/a/wt"]);
  });

  it("collapsed groups are kept per grouping mode; by project keeps the old key", () => {
    saveCollapsed(new Set(["/a"]), "project");
    saveCollapsed(new Set(["/a/wt"]), "worktree");
    expect([...loadCollapsed("project")]).toEqual(["/a"]);
    expect([...loadCollapsed("worktree")]).toEqual(["/a/wt"]);
    expect(localStorage.getItem("claude-ui.tab-groups-collapsed")).toBe('["/a"]');
    localStorage.setItem("claude-ui.tab-groups-collapsed", "oops");
    expect(loadCollapsed().size).toBe(0);
  });

  it("with one key for every tab (no grouping) any tab moves anywhere", () => {
    expect(moveTabIn(["a1", "b1", "a2"], () => "", "a2", "a1")).toEqual(["a2", "a1", "b1"]);
    const t = ["a1", "b1", "a2"];
    expect([...groupTabs(t, () => "").values()].flat()).toEqual(t);
  });

  it("closeMany: an active tab in the group moves to the first tab after it, else the last before it, else none", () => {
    const tabs = ["a1", "a2", "b1", "b2"];
    expect(closeMany(tabs, ["a1", "a2"], "a2")).toEqual({ tabs: ["b1", "b2"], active: "b1" });
    expect(closeMany(tabs, ["b1", "b2"], "b1")).toEqual({ tabs: ["a1", "a2"], active: "a2" });
    expect(closeMany(tabs, tabs, "a1")).toEqual({ tabs: [], active: undefined });
    expect(closeMany(tabs, ["a1", "a2"], "b2")).toEqual({ tabs: ["b1", "b2"], active: "b2" });
    expect(closeMany(tabs, ["zz"], "a1")).toEqual({ tabs, active: "a1" });
    expect(closeMany(tabs, ["a1"], undefined)).toEqual({ tabs: ["a2", "b1", "b2"], active: undefined });
  });

  it("stepNoWrap: the neighbour in order, none past either end or for an unknown tab", () => {
    const order = ["focus", "a", "b"];
    expect(stepNoWrap(order, "focus", 1)).toBe("a");
    expect(stepNoWrap(order, "a", -1)).toBe("focus");
    expect(stepNoWrap(order, "b", 1)).toBeUndefined();
    expect(stepNoWrap(order, "focus", -1)).toBeUndefined();
    expect(stepNoWrap(order, "zz", 1)).toBeUndefined();
    expect(stepNoWrap(order, undefined, 1)).toBeUndefined();
  });
});

describe("GH-359 bulk close targets", () => {
  const tabs = ["a", "b", "c", "d"];
  const none = new Set<string>();
  it("others / right / all keep strip order and skip pinned tabs", async () => {
    const { closeTargets } = await import("./tabs.ts");
    expect(closeTargets(tabs, none, "b", "others")).toEqual(["a", "c", "d"]);
    expect(closeTargets(tabs, none, "b", "right")).toEqual(["c", "d"]);
    expect(closeTargets(tabs, none, "b", "all")).toEqual(tabs);
    expect(closeTargets(tabs, new Set(["c", "a"]), "b", "others")).toEqual(["d"]);
    expect(closeTargets(tabs, new Set(["d"]), "b", "right")).toEqual(["c"]);
    expect(closeTargets(tabs, new Set(["a"]), "b", "all")).toEqual(["b", "c", "d"]);
    expect(closeTargets(tabs, none, "d", "right")).toEqual([]);
  });
  it("otherGroupTargets skips the group and pinned tabs", async () => {
    const { otherGroupTargets } = await import("./tabs.ts");
    const cwd = (id: string) => ({ a: "/x", b: "/y", c: "/x", d: undefined }[id]);
    expect(otherGroupTargets(tabs, none, cwd, "/x")).toEqual(["b", "d"]);
    expect(otherGroupTargets(tabs, new Set(["b"]), cwd, "/x")).toEqual(["d"]);
    expect(otherGroupTargets(tabs, none, cwd, "")).toEqual(["a", "b", "c"]);
  });
});

describe("GH-359 pinned tabs", () => {
  const cwd = (id: string) => ({ a: "/web", b: "/api", c: "/web", d: "/api", e: "/web" })[id];
  it("pinOrder puts pinned tabs first inside each group, stable", async () => {
    const { pinOrder } = await import("./tabs.ts");
    expect(pinOrder(["a", "b", "c", "d"], new Set(["c", "d"]), cwd)).toEqual(["c", "a", "d", "b"]);
    expect(pinOrder(["a", "b", "c", "d"], new Set(), cwd)).toEqual(["a", "c", "b", "d"]);
  });
  it("setPinned: pin goes to the end of the group's pinned block, unpin right after it", async () => {
    const { setPinned } = await import("./tabs.ts");
    let r = setPinned(["a", "c", "e"], [], "e", true, cwd);
    expect(r).toEqual({ tabs: ["e", "a", "c"], pinned: ["e"] });
    r = setPinned(r.tabs, r.pinned, "c", true, cwd);
    expect(r).toEqual({ tabs: ["e", "c", "a"], pinned: ["e", "c"] });
    r = setPinned(r.tabs, r.pinned, "e", false, cwd);
    expect(r).toEqual({ tabs: ["c", "e", "a"], pinned: ["c"] });
    r = setPinned(r.tabs, r.pinned, "c", false, cwd);
    expect(r).toEqual({ tabs: ["c", "e", "a"], pinned: [] });
  });
  it("setPinned keeps other groups where they are", async () => {
    const { setPinned } = await import("./tabs.ts");
    expect(setPinned(["a", "c", "b", "d"], [], "d", true, cwd).tabs).toEqual(["a", "c", "d", "b"]);
  });
  it("moveTabIn refuses a move across the pin boundary", () => {
    const pin = new Set(["a"]);
    expect(moveTabIn(["a", "c", "e"], cwd, "c", "a", pin)).toEqual(["a", "c", "e"]);
    expect(moveTabIn(["a", "c", "e"], cwd, "e", "c", pin)).toEqual(["a", "e", "c"]);
    expect(moveTabIn(["a", "c", "e"], cwd, "c", "a")).toEqual(["c", "a", "e"]);
  });
});

describe("GH-395 pane tabs", () => {
  const U = "0f8e7d6c-1234-4abc-8def-0123456789ab";
  const V = "1a2b3c4d-1234-4abc-8def-0123456789ab";
  const ref = `plan:${U}`;
  it("staleTabs keeps a plan, files or graph tab while its owner is known and drops it with its owner", () => {
    expect(staleTabs([U, ref], new Set([U]))).toEqual([]);
    expect(staleTabs([ref], new Set([U]))).toEqual([]);
    expect(staleTabs([ref, NEW_TAB], new Set([V]))).toEqual([ref]);
    expect(staleTabs([`files:${U}`, `graph:${U}`], new Set([U]))).toEqual([]);
    expect(staleTabs([`files:${U}`], new Set(["x"]))).toEqual([`files:${U}`]);
  });
  it("tabFromHash reads #plan, #files and #graph %3A<uuid> and #plan:<uuid>; tabHash round-trips", () => {
    expect(tabHash(ref)).toBe(`#plan%3A${U}`);
    for (const k of ["plan", "files", "graph"]) {
      expect(tabFromHash(`#${k}%3A${U}`)).toBe(`${k}:${U}`);
      expect(tabFromHash(tabHash(`${k}:${U}`))).toBe(`${k}:${U}`);
    }
    expect(tabFromHash(`#plan:${U}`)).toBe(ref);
    expect(tabFromHash("#plan%3Anope")).toBeUndefined();
    expect(tabFromHash("#%E0%A4%A")).toBeUndefined();
    expect(tabFromHash(`#${U}`)).toBe(U);
  });
  it("insertPaneTab puts the tab right of its owner, else at the end of the owner's group, else at the end; unchanged when open", () => {
    const cwd = (id: string) => ({ [U]: "/a", [V]: "/b", x: "/a", y: "/b", [ref]: "/a" })[id];
    expect(insertPaneTab(["x", U, "y"], ref, cwd)).toEqual(["x", U, ref, "y"]);
    expect(insertPaneTab(["x", "y", V], ref, cwd)).toEqual(["x", ref, "y", V]);
    expect(insertPaneTab(["y", V], ref, cwd)).toEqual(["y", V, ref]);
    const open = ["x", U, ref];
    expect(insertPaneTab(open, ref, cwd)).toBe(open);
  });
});

describe("GH-396 files and graph tabs", () => {
  it("GH-399 a file ref round-trips through the hash; a file ref of an unknown owner is stale", () => {
    const o = "0b5e6f1c-1111-4222-8333-444455556666";
    for (const id of [`file:${o}:/p/a b#c.ts`, `file:${o}:C:\\p\\a.ts`]) expect(tabFromHash(tabHash(id))).toBe(id);
    expect(staleTabs([`file:${o}:/p/a.ts`, o], new Set([o]))).toEqual([]);
    expect(staleTabs([`file:${o}:/p/a.ts`], new Set())).toEqual([`file:${o}:/p/a.ts`]);
  });
});
