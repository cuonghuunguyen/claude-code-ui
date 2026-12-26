// @module-tag user-visible
// @vitest-environment jsdom
// The tabs of each Workspace in this browser: one never overwrites another, and All keeps the keys the user's tabs are under.
import { beforeEach, describe, expect, it } from "vitest";
import { forgetOwners, keepSaved, placeSession, renameTab, unlink } from "./workspace-edit.ts";
import { type SavedTabs, loadSaved, persistFor, saveSaved, savedIds, savedLayouts, seed } from "./workspace-tabs.ts";
import { loadWorkspace } from "./workspace-layout.ts";

const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const saved = (p: Partial<SavedTabs> = {}): SavedTabs => ({ tabs: [], pinned: [], closed: [], split: undefined, active: undefined, ...p });
const full = saved({ tabs: [A, B], pinned: [A], split: { dir: "row", ids: [A, B], at: 0, ratio: 0.5 }, closed: [{ id: C, at: 0 }], active: B });

beforeEach(() => localStorage.clear());

describe("saved tabs", () => {
  it("round trip per workspace; All is the existing keys", () => {
    saveSaved("be", full);
    expect(loadSaved("be")).toEqual(full);
    expect(localStorage.getItem("claude-ui.tabs")).toBeNull();
    saveSaved("all", saved({ tabs: [C], active: C }));
    expect(localStorage.getItem("claude-ui.tabs")).toBe(JSON.stringify([C]));
    expect(loadSaved("be")).toEqual(full);
    expect(savedIds()).toEqual(["be"]);
  });

  it("the tabs of an older version are the tabs of All", () => {
    localStorage.setItem("claude-ui.tabs", JSON.stringify([A, B]));
    localStorage.setItem("claude-ui.pinned-tabs", JSON.stringify([A]));
    expect(loadSaved("all")).toMatchObject({ tabs: [A, B], pinned: [A] });
  });

  it("a workspace never shown reads as nothing; broken values read as empty", () => {
    expect(loadSaved("be")).toBeUndefined();
    localStorage.setItem("claude-ui.tabs:be", "{");
    expect(loadSaved("be")).toEqual(saved());
  });

  it("a layout is written only under the workspace the layout holds", () => {
    saveSaved("all", saved({ tabs: [C] }));
    let id = "be";
    const persist = persistFor(() => id);
    const prev = loadWorkspace("", true, saved());
    persist(prev, { ...prev, tabs: [A], active: A });
    expect(loadSaved("be")).toMatchObject({ tabs: [A], active: A });
    expect(loadSaved("all")!.tabs).toEqual([C]);
    id = "all";
    persist(prev, { ...prev, tabs: [B], active: B });
    expect(loadSaved("all")).toMatchObject({ tabs: [B], active: B });
    expect(loadSaved("be")!.tabs).toEqual([A]);
  });

  it("the first switch takes the tabs of All that belong to the workspace", () => {
    const member = (t: string) => t !== B;
    expect(seed(saved({ tabs: [A, B, C], pinned: [A, B], split: full.split, closed: full.closed, active: C }), member)).toEqual(saved({ tabs: [A, C], pinned: [A], active: C }));
    expect(seed(saved({ tabs: [A, B], split: full.split, active: B }), () => true)).toMatchObject({ split: full.split, active: B });
    expect(seed(saved({ tabs: [A, B], active: B }), member).active).toBe(A);
  });

  it("a removed or followed session changes every workspace", () => {
    saveSaved("all", full);
    saveSaved("be", full);
    forgetOwners(new Set([B]));
    for (const id of ["all", "be"]) expect(loadSaved(id)).toEqual(saved({ tabs: [A], pinned: [A], closed: full.closed, active: A }));
    renameTab(A, C);
    expect(loadSaved("be")).toMatchObject({ tabs: [C], pinned: [C], active: C });
    expect(savedLayouts().map((s) => s.tabs)).toEqual([[C], [C]]);
    placeSession("be", B);
    expect(loadSaved("be")).toMatchObject({ tabs: [C, B], active: B });
    unlink("be", B);
    expect(loadSaved("be")).toMatchObject({ tabs: [C], active: C });
    keepSaved([]);
    expect(savedIds()).toEqual([]);
    expect(loadSaved("all")!.tabs).toEqual([C]);
  });
});
