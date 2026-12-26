// @module-tag user-visible
import { describe, expect, it, vi } from "vitest";
import { NEW_TAB } from "./tabs.ts";
import type { SavedTabs } from "./workspace-tabs.ts";
import { type WorkspaceEffect, type WorkspaceHost, type WorkspaceIntent, type WorkspaceState, step } from "./workspace-layout.ts";

// Session ids are uuids: the docked map and the split only take those.
const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const D = "dddddddd-dddd-dddd-dddd-dddddddddddd";

const host = (live: string[] = []): WorkspaceHost => {
  let n = 0;
  return { splitFits: () => true, groupOf: () => "", exists: () => true, live: (o) => live.includes(o), grouped: () => true, newKey: () => `k${++n}`, perform: vi.fn() };
};
const ws = (p: Partial<WorkspaceState> = {}): WorkspaceState => ({ tabs: [], pinned: [], active: undefined, run: undefined, split: undefined, docked: {}, dockSel: {}, dockRun: {}, tabKeys: {}, heirOf: {}, closed: [], wide: true, ...p });
const run = (s: WorkspaceState, i: WorkspaceIntent, h = host()) => step(s, i, h);
const has = (effects: WorkspaceEffect[], e: WorkspaceEffect) => expect(effects).toContainEqual(e);

it("/clear on a pinned tab in the active split keeps its pin, place, split slot and key", () => {
  const split = { dir: "row" as const, ids: [A, B], at: 0, ratio: 0.5 };
  const r = run(ws({ tabs: [A, B, C], pinned: [A], active: A, split }), { type: "heir", from: A, to: D });
  expect(r.state.tabs).toEqual([D, B, C]);
  expect(r.state.pinned).toEqual([D]);
  expect(r.state.split).toMatchObject({ ids: [D, B], at: 0 });
  expect(r.state.active).toBe(D);
  expect(r.state.tabKeys).toEqual({ [D]: A, [A]: "k1" });
  expect(r.state.heirOf).toEqual({ [D]: A });
  has(r.effects, { type: "url", hash: `#${D}` });
  has(r.effects, { type: "show", id: D, explicit: true });
});

it("/clear on a docked, pinned tab keeps it docked and selected while the split and the active tab stay", () => {
  const split = { dir: "row" as const, ids: [B, C], at: 0, ratio: 0.5 };
  const r = run(ws({ tabs: [A, B, C], pinned: [A], active: B, split, docked: { [A]: "side" }, dockSel: { side: A }, dockRun: { [A]: "run1" } }), { type: "heir", from: A, to: D });
  expect(r.state.docked).toEqual({ [D]: "side" });
  expect(r.state.dockSel).toEqual({ side: D });
  expect(r.state.dockRun).toEqual({ [D]: "run1" });
  expect(r.state.pinned).toEqual([D]);
  expect(r.state.tabs).toEqual([D, B, C]);
  expect(r.state.split).toMatchObject({ ids: [B, C] });
  expect(r.state.active).toBe(B);
  expect(r.effects.some((e) => e.type === "url")).toBe(false);
});

it.each([
  ["a live session goes on in the background", [B], { type: "background", id: B }],
  ["a session that is not live is dropped", [], { type: "drop", id: B }],
] as [string, string[], WorkspaceEffect][])("Undo of a background tab close puts it back in place without showing it: %s", (_, live, release) => {
  const closed = run(ws({ tabs: [A, B, C], active: A }), { type: "close", id: B }, host(live));
  expect(closed.state).toMatchObject({ tabs: [A, C], active: A, closed: [{ id: B, at: 1 }] });
  expect(closed.effects).toEqual([release]);
  const back = run(closed.state, { type: "restore", id: B, show: false });
  expect(back.state).toMatchObject({ tabs: [A, B, C], active: A, closed: [] });
  expect(back.effects).toEqual([{ type: "show", id: B }]);
});

it("Close group closes the group's tabs onto the stack in strip order and activates the first tab after it", () => {
  const closed = run(ws({ tabs: [A, B, C, D], active: B, docked: { [D]: "bottom" } }), { type: "closeMany", ids: [A, B] }, host([A]));
  expect(closed.state).toMatchObject({ tabs: [C, D], active: C, closed: [{ id: A, at: 0 }, { id: B, at: 1 }], docked: { [D]: "bottom" } });
  expect(closed.effects.filter((e) => e.type === "background" || e.type === "drop")).toEqual([{ type: "background", id: A }, { type: "drop", id: B }]);
  has(closed.effects, { type: "show", id: C, explicit: true });
  has(closed.effects, { type: "url", hash: `#${C}` });
  expect(closed.result.closed).toEqual([{ id: A, at: 0 }, { id: B, at: 1 }]);

  // Undo: the tabs come back in order, the one that was shown is shown again, the other is held.
  const back = run(closed.state, { type: "undoClose", parts: [{ entries: closed.result.closed!, wasActive: B }] });
  expect(back.state).toMatchObject({ tabs: [A, B, C, D], active: B, closed: [] });
  expect(back.result.restored).toEqual([A, B]);
  has(back.effects, { type: "show", id: A });
  expect(back.effects).not.toContainEqual({ type: "show", id: B });
  has(back.effects, { type: "url", hash: `#${B}` });
});

it("Close group of every strip tab with a docked session left shows the New session tab", () => {
  const r = run(ws({ tabs: [A, B, C], active: A, docked: { [C]: "side" } }), { type: "closeMany", ids: [A, B] });
  expect(r.state.active).toBe(NEW_TAB);
  expect(r.state.tabs).toEqual([C, NEW_TAB]);
});

it.each([
  ["wide: it shows in its dock, the main tab stays", ws({ tabs: [A, B], active: B, docked: { [A]: "side" } }), { type: "open", id: A } as WorkspaceIntent, { active: B, dockSel: { side: A } }, [{ type: "revealDock", area: "side" }]],
  ["a window widened over a docked active tab: the dock shows it, the strip neighbour takes over", ws({ tabs: [A, B], active: A, docked: { [A]: "side" }, wide: false }), { type: "wide", on: true } as WorkspaceIntent, { active: B, dockSel: { side: A } }, [{ type: "revealDock", area: "side" }, { type: "url", hash: `#${B}` }]],
  ["narrow: the map is ignored", ws({ tabs: [A, B], active: B, docked: { [A]: "side" }, wide: false }), { type: "open", id: A } as WorkspaceIntent, { active: A, dockSel: {} }, [{ type: "url", hash: `#${A}` }]],
] as [string, WorkspaceState, WorkspaceIntent, Partial<WorkspaceState>, WorkspaceEffect[]][])("a Docked session never becomes the current tab: %s", (_, s, i, state, effects) => {
  const r = run(s, i);
  expect(r.state).toMatchObject(state);
  for (const e of effects) has(r.effects, e);
});

it("docking a split tab ends the split and the main area shows its strip neighbour", () => {
  const r = run(ws({ tabs: [A, B, C], active: B, split: { dir: "row", ids: [A, B], at: 1, ratio: 0.5 } }), { type: "dock", id: B, area: "side" });
  expect(r.state).toMatchObject({ split: undefined, active: C, docked: { [B]: "side" }, dockSel: { side: B } });
  has(r.effects, { type: "revealDock", area: "side" });
});

it("docking the active split tab next to the other split tab keeps that tab's subagent view and ends the split", () => {
  const split = { dir: "row" as const, ids: [A, B], at: 1, ratio: 0.5, runs: { [A]: "r1" } };
  const r = run(ws({ tabs: [A, B], active: B, split }), { type: "dock", id: B, area: "side" });
  expect(r.state).toMatchObject({ split: undefined, active: A, run: "r1", docked: { [B]: "side" } });
  has(r.effects, { type: "url", hash: `#${A}/agent/r1` });
});

describe("Quick compact beside a source with a background task", { tags: ["regression"] }, () => {
  // N: the new session; S: the source.
  const N = D;
  const S = B;
  const beside = (s: WorkspaceState) => run(s, { type: "openBeside", id: N, source: S });
  const row = (ids: string[], at = 0) => ({ dir: "row" as const, ids, at, ratio: 0.5 });
  it.each([
    ["the only tab", ws({ tabs: [S], active: S })],
    ["tabs around the source", ws({ tabs: [A, S, C], active: S })],
    ["a split [A, source]", ws({ tabs: [A, S, C], active: S, split: row([A, S], 1) })],
    ["the source in the other slot of a split", ws({ tabs: [S, A, C], active: A, split: row([S, A], 1) })],
    ["a split without the source", ws({ tabs: [A, C, S], active: A, split: row([A, C]) })],
  ])("from %s: the split shows the new session and the source, the new session active", (_, s) => {
    const r = beside(s);
    expect(r.result.applied).toBe(true);
    expect(r.state.split?.ids).toEqual([N, S]);
    expect(r.state.active).toBe(N);
    has(r.effects, { type: "url", hash: `#${N}` });
  });
  it("a docked source: no split, the dock shows the source beside the new session", () => {
    const r = beside(ws({ tabs: [A, S], active: A, docked: { [S]: "side" } }));
    expect(r.result.applied).toBeUndefined();
    expect(r.state.split).toBeUndefined();
    expect(r.state.active).toBe(N);
    expect(r.state.dockSel).toEqual({ side: S });
    has(r.effects, { type: "revealDock", area: "side" });
  });
});

describe("a switch of Workspace", () => {
  const to = (saved: Partial<SavedTabs>, open?: string): WorkspaceIntent => ({ type: "workspace", saved: { tabs: [], pinned: [], closed: [], split: undefined, active: undefined, ...saved }, open });

  it("replaces tabs, pins, split, closed stack and active tab; left sessions go to the background, new ones are held", () => {
    const split = { dir: "row" as const, ids: [C, D], at: 0, ratio: 0.5 };
    const r = run(ws({ tabs: [A, `plan:${B}`], pinned: [A], active: A, docked: { [A]: "side" } }), to({ tabs: [C, D], pinned: [D], split, closed: [{ id: B, at: 0 }], active: C }));
    expect(r.state).toMatchObject({ tabs: [C, D], pinned: [D], split, closed: [{ id: B, at: 0 }], active: C });
    // A docked session of the left workspace stays docked.
    expect(r.state.docked).toEqual({ [A]: "side" });
    expect(r.effects).toEqual([{ type: "background", id: A }, { type: "background", id: B }, { type: "show", id: C }, { type: "show", id: D }, { type: "url", hash: `#${C}` }]);
  });

  it("an opened docked session shows in its dock; the workspace keeps its own active tab", { tags: ["regression"] }, () => {
    const r = run(ws({ tabs: [A], active: A, docked: { [D]: "side" } }), to({ tabs: [B, C, D], active: C }, D));
    expect(r.state.active).toBe(C);
  });

  it("opens the given tab; a missing active tab is the first; an empty layout is the New session tab", () => {
    expect(run(ws(), to({ tabs: [A], active: A }, B)).state).toMatchObject({ tabs: [A, B], active: B });
    expect(run(ws(), to({ tabs: [A, B], active: C })).state.active).toBe(A);
    expect(run(ws({ tabs: [A], active: A }), to({})).state).toMatchObject({ tabs: [NEW_TAB], active: NEW_TAB });
  });
});
