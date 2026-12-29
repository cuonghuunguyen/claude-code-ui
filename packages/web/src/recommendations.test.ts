// @module-tag user-visible
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GAP_MS, offerAfterTurn, tipRunInTerminal, KEY, PER_DAY, RULES, gate, localDay, markShown, nextStreak, offer, parseRec, promptBusy, resetPageForTests, scrolledFar, seen, setRecommendationHost, setRecommendationsOn, streak, count, promptUse, type RecState } from "./recommendations.ts";

const fresh = (): RecState => ({ v: 1, shown: [], dayCount: 0, counts: {} });
const shown = vi.fn();
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? "{}") as RecState;
const ctx = { pageShown: false, blocked: false, toast: false, skipToast: false };
const T0 = new Date(2026, 5, 1, 10, 0, 0).getTime();
const toast = (id = "toast") => {
  const r = document.createElement("div");
  r.setAttribute("data-testid", "toast-region");
  r.innerHTML = `<div data-testid="${id}"></div>`;
  document.body.append(r);
  return r;
};
const ok = (now = T0) => offer("compactTabs", { compact: false, overflow: true, projects: 3 }, () => {}, now);

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = "";
  resetPageForTests();
  shown.mockReset();
  setRecommendationHost({ blocked: () => false, show: shown });
});
afterEach(() => {
  setRecommendationHost(undefined);
  vi.restoreAllMocks();
});

const pushOk = { needed: true, pushOn: false, supported: true, secure: true, permission: "default" as NotificationPermission, local: true, desktopOn: false };
const ROWS: { id: keyof typeof RULES; yes: object; no: object[] }[] = [
  { id: "jira", yes: { ready: false }, no: [{ ready: true }] },
  { id: "compactTabs", yes: { compact: false, overflow: true, projects: 3 }, no: [{ compact: true, overflow: true, projects: 3 }, { compact: false, overflow: false, projects: 3 }, { compact: false, overflow: true, projects: 2 }] },
  { id: "cleanupTabs", yes: { count: 15 }, no: [{ count: 14 }] },
  { id: "autoClose", yes: { autoClose: "off", n: 2 }, no: [{ autoClose: "1d", n: 2 }, { autoClose: "1h", n: 2 }, { autoClose: "off", n: 1 }] },
  { id: "diffMode", yes: { mode: "branch", def: "session", streak: 3 }, no: [{ mode: "branch", def: "branch", streak: 3 }, { mode: "branch", def: "session", streak: 2 }] },
  { id: "searchSessions", yes: { far: true, empty: true }, no: [{ far: false, empty: true }, { far: true, empty: false }] },
  { id: "artifactsPane", yes: { artifacts: 3, paneSeen: false }, no: [{ artifacts: 2, paneSeen: false }, { artifacts: 3, paneSeen: true }] },
  { id: "contextBreakdown", yes: { visible: true, percent: 51 }, no: [{ visible: false, percent: 80 }, { visible: true, percent: 50 }] },
  { id: "quickCompact", yes: { visible: true, percent: 71, supported: true, running: false, row: true }, no: [{ visible: false, percent: 90, supported: true, running: false, row: true }, { visible: true, percent: 70, supported: true, running: false, row: true }, { visible: true, percent: 90, supported: false, running: false, row: true }, { visible: true, percent: 90, supported: true, running: true, row: true }, { visible: true, percent: 90, supported: true, running: false, row: false }] },
  { id: "runInTerminal", yes: { canRun: true, n: 2 }, no: [{ canRun: false, n: 5 }, { canRun: true, n: 1 }] },
  { id: "push", yes: pushOk, no: [{ ...pushOk, needed: false }, { ...pushOk, pushOn: true }, { ...pushOk, supported: false }, { ...pushOk, secure: false }, { ...pushOk, permission: "denied" }, { ...pushOk, desktopOn: true }] },
  { id: "keepAwake", yes: { slept: true, supported: true, on: false }, no: [{ slept: false, supported: true, on: false }, { slept: true, supported: false, on: false }, { slept: true, supported: true, on: true }] },
  { id: "middleClick", yes: { fine: true, n: 2 }, no: [{ fine: false, n: 2 }, { fine: true, n: 1 }] },
  { id: "phoneSwipe", yes: { phone: true, n: 3 }, no: [{ phone: false, n: 3 }, { phone: true, n: 2 }] },
  { id: "commitInChanges", yes: { n: 2, dirty: true }, no: [{ n: 1, dirty: true }, { n: 2, dirty: false }] },
  { id: "sendSelection", yes: { n: 3 }, no: [{ n: 2 }] },
  { id: "findInFiles", yes: { n: 3 }, no: [{ n: 2 }] },
  { id: "defaultMode", yes: { mode: "plan", def: "default", streak: 3 }, no: [{ mode: "plan", def: "plan", streak: 3 }, { mode: "plan", def: "default", streak: 2 }] },
  { id: "switchAccount", yes: { accounts: 2 }, no: [{ accounts: 1 }, { accounts: 0 }] },
  { id: "openInFileManager", yes: { n: 3 }, no: [{ n: 2 }] },
  { id: "expandChip", yes: { n: 3 }, no: [{ n: 2 }] },
  { id: "filePaste", yes: { n: 3 }, no: [{ n: 2 }] },
  { id: "scheduledTasks", yes: { n: 4, days: 1, available: true, tasks: 0 }, no: [{ n: 3, days: 2, available: true, tasks: 0 }, { n: 4, days: 1, available: false, tasks: 0 }, { n: 4, days: 1, available: true, tasks: 1 }] },
  { id: "workspaces", yes: { projects: 8, workspaces: 0, ready: true }, no: [{ projects: 7, workspaces: 0, ready: true }, { projects: 8, workspaces: 1, ready: true }, { projects: 8, workspaces: 0, ready: false }] },
  { id: "discuss", yes: { n: 3, used: false }, no: [{ n: 2, used: false }, { n: 3, used: true }] },
  { id: "popupWindow", yes: { n: 6, wide: true, used: false }, no: [{ n: 5, wide: true, used: false }, { n: 6, wide: false, used: false }, { n: 6, wide: true, used: true }] },
  { id: "openCodeAuto", yes: { n: 4, available: true, used: false }, no: [{ n: 3, available: true, used: false }, { n: 4, available: false, used: false }, { n: 4, available: true, used: true }] },
  { id: "searchFilters", yes: { n: 5, used: false, narrow: false }, no: [{ n: 4, used: false, narrow: false }, { n: 5, used: true, narrow: false }, { n: 5, used: false, narrow: true }] },
];

describe("rules", () => {
  it.each(ROWS)("each rule: $id when() is true only for its condition", ({ id, yes, no }) => {
    const r = RULES[id] as { when: (f: object) => boolean; text: (f: object) => string };
    expect(r.when(yes)).toBe(true);
    for (const f of no) expect(r.when(f)).toBe(false);
    expect(r.text({ ...yes, count: 15, mode: "branch" })).not.toMatch(/^rec\./);
  });

  it("a setting rule at its recommended value never shows", () => {
    expect(offer("compactTabs", { compact: true, overflow: true, projects: 5 })).toBe(false);
    expect(offer("autoClose", { autoClose: "1d", n: 9 })).toBe(false);
    expect(offer("diffMode", { mode: "branch", def: "branch", streak: 9 })).toBe(false);
    expect(offer("push", { ...pushOk, pushOn: true })).toBe(false);
    expect(offer("keepAwake", { slept: true, supported: true, on: true })).toBe(false);
    expect(shown).not.toHaveBeenCalled();
  });
});

describe("GH-1015 rules", () => {
  const q = { visible: true, percent: 81, supported: true, running: false, row: true };
  it("quickCompact wins over contextBreakdown on the same turn; the breakdown shows at a later turn", () => {
    const quick = vi.fn(), breakdown = vi.fn();
    expect(offerAfterTurn(q, quick, breakdown, T0)).toBe(true);
    expect(shown).toHaveBeenCalledTimes(1);
    expect(stored().shown).toEqual(["quickCompact"]);
    resetPageForTests();
    expect(offerAfterTurn(q, quick, breakdown, T0 + GAP_MS)).toBe(true);
    expect(stored().shown).toEqual(["quickCompact", "contextBreakdown"]);
    shown.mock.calls[1]![1].run();
    expect(breakdown).toHaveBeenCalledOnce();
    expect(quick).not.toHaveBeenCalled();
  });

  it("an Engine without Quick compact gets the breakdown", () => {
    expect(offerAfterTurn({ ...q, supported: false }, () => {}, () => {}, T0)).toBe(true);
    expect(stored().shown).toEqual(["contextBreakdown"]);
  });

  it("without a sidebar row nothing is offered for quickCompact and it stays unmarked; it shows at a later turn", () => {
    expect(offerAfterTurn({ ...q, row: false }, () => {}, () => {}, T0)).toBe(true);
    expect(stored().shown).toEqual(["contextBreakdown"]);
    resetPageForTests();
    expect(offerAfterTurn(q, () => {}, () => {}, T0 + GAP_MS)).toBe(true);
    expect(stored().shown).toEqual(["contextBreakdown", "quickCompact"]);
  });

  it("runInTerminal counts every copy, shows from the second, once", () => {
    expect(tipRunInTerminal(true, () => {})).toBe(false);
    expect(seen("shellCopy")).toBe(1);
    expect(tipRunInTerminal(true, () => {})).toBe(true);
    expect(stored().shown).toEqual(["runInTerminal"]);
    resetPageForTests();
    expect(tipRunInTerminal(true, () => {})).toBe(false);
  });
});

describe("GH-1477 rules", () => {
  it.each([
    ["scheduledTasks", { n: 3, days: 3, available: true, tasks: 0 }, "Show me"],
    ["workspaces", { projects: 9, workspaces: 0, ready: true }, "Show me"],
    ["discuss", { n: 3, used: false }, "Show me"],
    ["popupWindow", { n: 6, wide: true, used: false }, "Show me"],
    ["openCodeAuto", { n: 4, available: true, used: false }, "Turn on"],
    ["searchFilters", { n: 5, used: false, narrow: false }, "Show me"],
  ] as const)("%s: shown once ever, with its button", (id, facts, label) => {
    const run = vi.fn();
    expect(offer(id, facts as never, run, T0)).toBe(true);
    expect(shown).toHaveBeenCalledWith(expect.not.stringMatching(/^rec\./), { label, run });
    resetPageForTests();
    expect(offer(id, facts as never, run, T0 + 24 * 3600_000)).toBe(false);
  });

  it("promptUse counts sends and days and stores no text", () => {
    const day = 24 * 3600_000;
    expect(promptUse("abc", T0)).toEqual({ n: 1, days: 1 });
    expect(promptUse("abc", T0 + 1000)).toEqual({ n: 2, days: 1 });
    expect(promptUse("abc", T0 + day)).toEqual({ n: 3, days: 2 });
    expect(promptUse("abc", T0 + 2 * day)).toEqual({ n: 4, days: 3 });
    for (let i = 0; i < 60; i++) promptUse(`p${i}`, T0 + 2 * day);
    expect(stored().prompts).toHaveLength(50);
    expect(offer("scheduledTasks", { n: 4, days: 3, available: true, tasks: 0 }, () => {}, T0)).toBe(true);
    expect(stored().prompts).toBeUndefined();
    expect(promptUse("abc", T0)).toEqual({ n: 0, days: 0 });
    expect(stored().prompts).toBeUndefined();
  });
});

describe("offer", () => {
  it("marks shown when it appears and never shows again", () => {
    expect(ok()).toBe(true);
    expect(shown).toHaveBeenCalledWith(expect.any(String), { label: "Turn on", run: expect.any(Function) });
    expect(stored().shown).toEqual(["compactTabs"]);
    resetPageForTests();
    expect(ok(T0 + 3 * 24 * 3600_000)).toBe(false);
  });

  it("not marked when the condition is false or a gate blocks", () => {
    expect(offer("compactTabs", { compact: true, overflow: true, projects: 3 })).toBe(false);
    expect(stored().shown ?? []).toEqual([]);
    setRecommendationHost({ blocked: () => true, show: shown });
    expect(ok()).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it.each(["toast", "update-toast", "stale-toast"])("skips while another toast shows (%s) and shows at the next trigger", (id) => {
    const r = toast(id);
    expect(ok()).toBe(false);
    r.remove();
    expect(ok()).toBe(true);
  });

  it("autoClose stacks next to a toast", () => {
    toast();
    expect(offer("autoClose", { autoClose: "off", n: 2 })).toBe(true);
    expect(shown).toHaveBeenCalledOnce();
  });

  it("inline rule ignores toasts and needs no host", () => {
    toast();
    setRecommendationHost(undefined);
    expect(offer("jira", { ready: false })).toBe(true);
    expect(shown).not.toHaveBeenCalled();
  });

  it("a toast rule needs a host", () => {
    setRecommendationHost(undefined);
    expect(ok()).toBe(false);
  });

  it("one per page load", () => {
    expect(ok()).toBe(true);
    expect(offer("cleanupTabs", { count: 20 }, () => {}, T0 + 3600_000)).toBe(false);
    resetPageForTests();
    expect(offer("cleanupTabs", { count: 20 }, () => {}, T0 + 3600_000)).toBe(true);
  });

  it("five per local day, the sixth waits for the next day", () => {
    const ids = ["compactTabs", "cleanupTabs", "autoClose", "artifactsPane", "contextBreakdown", "keepAwake"] as const;
    let s = fresh();
    for (let i = 0; i < PER_DAY; i++) s = markShown(s, ids[i]!, T0 + i * GAP_MS);
    expect(gate(s, ids[5], T0 + 6 * GAP_MS, ctx)).toBe("day");
    expect(gate(s, ids[5], T0 + 24 * 3600_000, ctx)).toBeUndefined();
  });

  it("30 minutes between two", () => {
    const s = markShown(fresh(), "cleanupTabs", T0);
    expect(gate(s, "autoClose", T0 + GAP_MS - 1, ctx)).toBe("gap");
    expect(gate(s, "autoClose", T0 + GAP_MS, ctx)).toBeUndefined();
  });

  it("promptBusy: focused prompt textarea with text", () => {
    document.body.innerHTML = `<div data-testid="prompt-box"><textarea id="p"></textarea></div><textarea id="o"></textarea>`;
    const p = document.getElementById("p") as HTMLTextAreaElement;
    p.focus();
    expect(promptBusy()).toBe(false);
    p.value = "hi";
    expect(promptBusy()).toBe(true);
    const o = document.getElementById("o") as HTMLTextAreaElement;
    o.value = "x";
    o.focus();
    expect(promptBusy()).toBe(false);
  });

  it("master switch off: nothing shows; counters still count", () => {
    setRecommendationsOn(false);
    expect(ok()).toBe(false);
    expect(count("openInTab")).toBe(1);
    expect(stored().off).toBe(true);
    setRecommendationsOn(true);
    expect(stored().off).toBeUndefined();
    expect(count("openInTab")).toBe(2);
    expect(ok()).toBe(true);
  });

  it("blocked storage: once per page load", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(ok()).toBe(true);
    expect(ok(T0 + 3 * 24 * 3600_000)).toBe(false);
    expect(count("x")).toBeGreaterThan(0);
  });
});

describe("storage", () => {
  it("blocked write only (getItem works): counters keep counting in memory", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    expect(count("x")).toBe(1);
    expect(count("x")).toBe(2);
    expect(seen("x")).toBe(2);
  });
});

describe("helpers", () => {
  it("parseRec drops garbage", () => {
    expect(parseRec(null)).toEqual(fresh());
    expect(parseRec("{bad")).toEqual(fresh());
    expect(parseRec('{"v":2}')).toEqual(fresh());
    const s = parseRec('{"v":1,"shown":["jira","nope",3],"dayCount":2,"day":"2026-6-1","lastAt":5,"counts":{"a":2,"b":1.5,"c":"x"},"streak":{"mode":"branch","n":2}}');
    expect(s.shown).toEqual(["jira"]);
    expect(s.counts).toEqual({ a: 2 });
    expect(s.streaks).toEqual({ diffMode: { mode: "branch", n: 2 } });
    expect(s.dayCount).toBe(2);
    const p = (h: unknown, n: unknown, days: unknown, day: unknown) => ({ h, n, days, day });
    const q = parseRec(JSON.stringify({ v: 1, prompts: [p("ab1", 2, 1, "2026-6-1"), p("AB", 1, 1, "x"), p("c", 0, 1, "x"), p("d", 1, 100, "x"), p("e", 1, 1, 5), null] }));
    expect(q.prompts).toEqual([p("ab1", 2, 1, "2026-6-1")]);
    expect(parseRec('{"v":1,"prompts":[]}').prompts).toBeUndefined();
  });
  it("localDay uses local time", () => expect(localDay(new Date(2026, 0, 5, 23, 59).getTime())).toBe("2026-1-5"));
  it("streak resets on another mode", () => {
    expect(nextStreak(fresh(), "branch").streaks?.diffMode).toEqual({ mode: "branch", n: 1 });
    expect(nextStreak(nextStreak(fresh(), "branch"), "branch").streaks?.diffMode?.n).toBe(2);
    expect(nextStreak(nextStreak(fresh(), "branch"), "session").streaks?.diffMode).toEqual({ mode: "session", n: 1 });
    expect([streak("branch"), streak("branch"), streak("session"), streak("branch")]).toEqual([1, 2, 1, 1]);
  });
  it("GH-722: streaks are kept per rule", () => {
    expect([streak("plan", "defaultMode"), streak("plan", "defaultMode"), streak("branch"), streak("plan", "defaultMode")]).toEqual([1, 2, 1, 3]);
  });
  it("scrolledFar", () => {
    const s = [{ t: 0, top: 0 }, { t: 1000, top: 400 }, { t: 2000, top: 0 }, { t: 3000, top: 400 }];
    expect(scrolledFar(s, 3000, 400)).toBe(true);
    expect(scrolledFar(s, 3000, 500)).toBe(false);
    expect(scrolledFar(s, 20_000, 400)).toBe(false);
    expect(scrolledFar(s, 3000, 0)).toBe(false);
  });
});

describe("GH-722 rules", () => {
  const CASES: { id: keyof typeof RULES; facts: object; button?: string }[] = [
    { id: "commitInChanges", facts: { n: 2, dirty: true }, button: "Show me" },
    { id: "sendSelection", facts: { n: 3 }, button: "Show me" },
    { id: "findInFiles", facts: { n: 3 }, button: "Show me" },
    { id: "defaultMode", facts: { mode: "plan", def: "default", streak: 3 }, button: "Turn on" },
    { id: "switchAccount", facts: { accounts: 2 }, button: "Show me" },
    { id: "openInFileManager", facts: { n: 3 }, button: "Show me" },
    { id: "expandChip", facts: { n: 3 } },
    { id: "filePaste", facts: { n: 3 } },
  ];
  const go = (id: keyof typeof RULES, facts: object, now = T0) => (offer as (id: string, f: object, run?: () => void, now?: number) => boolean)(id, facts, () => {}, now);
  it.each(CASES)("$id: shown once ever, with its button", ({ id, facts, button }) => {
    expect(go(id, facts)).toBe(true);
    expect(shown).toHaveBeenCalledWith(expect.stringMatching(/./), button ? { label: button, run: expect.any(Function) } : undefined);
    expect(stored().shown).toEqual([id]);
    resetPageForTests();
    expect(go(id, facts, T0 + 24 * 3600_000)).toBe(false);
  });
  it("localHistory: inline, shown once ever, ignores a toast and needs no host", () => {
    toast();
    setRecommendationHost(undefined);
    expect(go("localHistory", {})).toBe(true);
    expect(shown).not.toHaveBeenCalled();
    resetPageForTests();
    expect(go("localHistory", {}, T0 + 24 * 3600_000)).toBe(false);
  });
  it("defaultMode text names the mode", () => {
    go("defaultMode", { mode: "plan", def: "default", streak: 3 });
    expect(shown.mock.calls[0]![0]).toBe("Make plan the default for new sessions?");
  });
  it("an old single streak parses into streaks.diffMode", () => {
    expect(parseRec('{"v":1,"shown":[],"dayCount":0,"counts":{},"streak":{"mode":"tree","n":2}}').streaks).toEqual({ diffMode: { mode: "tree", n: 2 } });
  });
});
