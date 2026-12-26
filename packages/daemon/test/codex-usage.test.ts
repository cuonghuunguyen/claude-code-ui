// @module-tag user-visible
// The Codex limits of the plan meter (docs/spec.md "Codex engine", "Plan usage"), from the schema of Codex 0.179.0: never checked with a real account.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CodexAccount, PlanUsage } from "@claude-ui/protocol";
import { createCodexUsage, merge, toPlanUsage } from "../src/codex-usage.ts";
import { boot, script, until } from "./codex-boot.ts";

const NOW = Date.UTC(2026, 0, 5, 12);
const s = (ms: number) => ms / 1000;
const H = 3_600_000;
const five = (usedPercent: number, at = NOW + H) => ({ usedPercent, windowDurationMins: 300, resetsAt: s(at) });
const week = (usedPercent: number, at = NOW + 72 * H) => ({ usedPercent, windowDurationMins: 10_080, resetsAt: s(at) });
const row = (kind: string, label: string, percent: number, resetsAt: number | null, active = false) => ({ kind, label, percent, resetsAt, severity: "normal", active });

describe("the windows of the meter", () => {
  it.each<[string, object, unknown[]]>([
    ["5 hours and a week", { primary: five(12.4), secondary: week(40) }, [row("session", "Current session", 12, NOW + H, true), row("weekly_all", "Current week", 40, NOW + 72 * H)]],
    ["a week only", { primary: week(7), secondary: null }, [row("weekly_all", "Current week", 7, NOW + 72 * H, true)]],
    ["30 days", { primary: { usedPercent: 3, windowDurationMins: 43_200, resetsAt: null } }, [row("codex_primary", "30-day limit", 3, null, true)]],
    ["no duration", { primary: { usedPercent: 3, windowDurationMins: null, resetsAt: null } }, [row("codex_primary", "Usage limit", 3, null, true)]],
    ["two of one kind stay two rows", { primary: five(1), secondary: { ...five(2), windowDurationMins: 1440 } }, [row("session", "Current session", 1, NOW + H, true), row("codex_secondary", "24-hour limit", 2, NOW + H)]],
    ["a passed reset reads 0", { primary: five(90, NOW - 1000), secondary: week(40) }, [row("session", "Current session", 0, null, true), row("weekly_all", "Current week", 40, NOW + 72 * H)]],
  ])("%s", (_name, limits, windows) => {
    expect(toPlanUsage({ planType: "plus", ...limits }, NOW)).toEqual({ plan: "plus", windows, status: "allowed" });
  });

  it("without a window there is nothing to show", () => {
    expect(toPlanUsage({ planType: "plus", primary: null, secondary: null }, NOW)).toBeNull();
  });

  it.each<[string, object, Partial<PlanUsage>]>([
    ["a full window", { primary: five(20), secondary: week(100) }, { status: "rejected", statusLimit: "Current week", statusResetsAt: NOW + 72 * H }],
    ["two full windows: the later reset counts", { primary: five(100), secondary: week(101) }, { status: "rejected", statusLimit: "Current week", statusResetsAt: NOW + 72 * H }],
    ["reached without a full window", { primary: five(20), rateLimitReachedType: "workspace_member_credits_depleted" }, { status: "rejected" }],
    ["reached, and the window passed its reset", { primary: five(100, NOW - 1), rateLimitReachedType: "rate_limit_reached" }, { status: "allowed" }],
  ])("limit: %s", (_name, limits, want) => {
    const { plan: _, windows: __, ...status } = toPlanUsage(limits, NOW)!;
    expect(status).toEqual(want);
  });

  it("a sparse update keeps what it does not name", () => {
    const old = { limitId: "codex", planType: "plus", primary: five(10), secondary: week(40) };
    expect(merge(old, { limitId: "codex", planType: null, primary: { usedPercent: 25, windowDurationMins: null, resetsAt: null }, secondary: null })).toEqual({ ...old, primary: five(25) });
  });
});

describe("whose limits", () => {
  const ALICE: CodexAccount = { state: "chatgpt", email: "alice@example.com", plan: "plus" };
  const BOB: CodexAccount = { state: "chatgpt", email: "bob@example.com", plan: "pro" };
  /** A Codex whose requests are answered by the test. */
  function make(first: CodexAccount = ALICE) {
    const on = new Map<string, (p: object) => void>();
    const state = { running: true, account: first };
    const reads: { resolve: (rateLimits: object) => void; reject: (e: Error) => void }[] = [];
    let start = () => {};
    let end = () => {};
    const server = {
      running: () => state.running,
      onGlobal: (method: string, f: (p: object) => void) => void on.set(method, f),
      onUp: (f: () => void) => void (start = f),
      onEnd: (f: () => void) => void (end = f),
      request: (method: string) => {
        expect(method).toBe("account/rateLimits/read");
        return new Promise((resolve, reject) => reads.push({ resolve: (rateLimits) => resolve({ rateLimits }), reject }));
      },
    };
    const told: (PlanUsage | null)[] = [];
    const usage = createCodexUsage(server as never, async () => state.account, (u) => told.push(u));
    const settle = () => vi.advanceTimersByTimeAsync(0);
    const push = (method: string, params: object = {}) => on.get(method)!(params);
    const change = (account: CodexAccount) => ((state.account = account), push("account/updated"));
    const answer = async (limits: object) => (await settle(), reads.at(-1)!.resolve(limits), await settle());
    const percent = () => usage.current()?.windows[0]?.percent;
    return { usage, state, reads, told, settle, push, change, answer, percent, start: () => start(), stop: () => ((state.running = false), end()) };
  }
  beforeEach(() => void vi.useFakeTimers({ now: NOW }));
  afterEach(() => void vi.useRealTimers());

  it("the numbers go at once with a change of the login, and a late answer or update of the old one does not come back", async () => {
    const t = make();
    t.start();
    await t.answer({ primary: five(80) });
    expect(t.percent()).toBe(80);
    await vi.advanceTimersByTimeAsync(60_000);
    t.push("turn/started", { threadId: "t1" });
    t.push("turn/completed", { threadId: "t1" });
    await t.settle();
    const old = t.reads.at(-1)!;
    t.push("turn/started", { threadId: "t2" });
    t.change(BOB);
    expect(t.told.at(-1)).toBeNull();
    old.resolve({ primary: five(81) });
    await t.settle();
    expect(t.usage.current()).toBeNull();
    await t.answer({ primary: five(5) });
    // The turn of before the change still runs with the old login.
    t.push("account/rateLimits/updated", { rateLimits: { primary: five(82) } });
    expect(t.percent()).toBe(5);
    t.push("turn/completed", { threadId: "t2" });
    t.push("account/rateLimits/updated", { rateLimits: { primary: five(6) } });
    expect(t.percent()).toBe(6);
  });

  it("the end of a sign-in and an account told without `account/updated` drop them too", async () => {
    const t = make();
    t.start();
    await t.answer({ primary: five(80) });
    t.push("account/login/completed", { success: false });
    expect(t.percent()).toBe(80);
    t.push("account/login/completed", { success: true });
    expect(t.usage.current()).toBeNull();
    t.usage.account(ALICE);
    await t.answer({ primary: five(70) });
    t.state.account = BOB;
    t.usage.account(BOB);
    expect(t.told.at(-1)).toBeNull();
    await t.answer({ primary: five(4) });
    expect(t.percent()).toBe(4);
  });

  it.each<CodexAccount>([{ state: "signedOut" }, { state: "apiKey" }, { state: "provider" }, { state: "other" }])("no meter and no read for $state", async (account) => {
    const t = make();
    t.start();
    await t.answer({ primary: five(80) });
    t.change(account);
    await t.settle();
    expect(t.told).toEqual([expect.objectContaining({ status: "allowed" }), null]);
    expect(t.reads).toHaveLength(1);
  });

  it("the end of Codex drops them; the next start reads again", async () => {
    const t = make();
    t.start();
    await t.answer({ primary: five(80) });
    t.stop();
    expect(t.told.at(-1)).toBeNull();
    t.usage.current();
    t.usage.refresh();
    await t.settle();
    expect(t.reads).toHaveLength(1);
    t.state.running = true;
    t.start();
    await t.answer({ primary: five(81) });
    expect(t.percent()).toBe(81);
  });

  it("five turn ends in one minute, also of subagents, read once; a failed read keeps the last value", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = make();
    t.start();
    await t.answer({ primary: five(10) });
    await vi.advanceTimersByTimeAsync(60_000);
    for (let i = 0; i < 5; i++) (t.push("turn/completed", { threadId: `subagent-${i}` }), await vi.advanceTimersByTimeAsync(10_000));
    expect(t.reads).toHaveLength(2);
    t.reads[1]!.reject(new Error("no network"));
    await t.settle();
    expect(t.percent()).toBe(10);
    await vi.advanceTimersByTimeAsync(60_000);
    t.push("turn/completed", { threadId: "t1" });
    await t.answer({ primary: five(12) });
    expect(t.percent()).toBe(12);
    error.mockRestore();
  });

  it.each<[string, string, object]>([
    ["interrupted", "thread/status/changed", { status: { type: "idle" } }],
    ["unloaded", "thread/status/changed", { status: { type: "notLoaded" } }],
    ["closed", "thread/closed", {}],
    ["deleted", "thread/deleted", {}],
  ])("a subagent of before the login change that ended without `turn/completed` (%s) holds no update back", async (_name, method, params) => {
    const t = make();
    t.start();
    await t.answer({ primary: five(10) });
    t.push("turn/started", { threadId: "child" });
    t.push("thread/status/changed", { threadId: "child", status: { type: "active" } });
    t.change(BOB);
    await t.answer({ primary: five(5) });
    t.push("account/rateLimits/updated", { rateLimits: { primary: five(82) } });
    expect(t.percent()).toBe(5);
    t.push(method, { threadId: "child", ...params });
    t.push("account/rateLimits/updated", { rateLimits: { primary: five(6) } });
    expect(t.percent()).toBe(6);
  });

  it("an old turn whose end is never told: an update asks Codex instead, once a minute", async () => {
    const t = make();
    t.start();
    await t.answer({ primary: five(10) });
    t.push("turn/started", { threadId: "child" });
    t.change(BOB);
    await t.answer({ primary: five(5) });
    await vi.advanceTimersByTimeAsync(60_000);
    for (let i = 0; i < 3; i++) (t.push("account/rateLimits/updated", { rateLimits: { primary: five(82) } }), await t.settle());
    expect(t.reads).toHaveLength(3);
    await t.answer({ primary: five(7) });
    expect(t.percent()).toBe(7);
  });

  it("an update of another limit is not mixed in", async () => {
    const t = make();
    t.start();
    await t.answer({ limitId: "codex", primary: five(10) });
    t.push("account/rateLimits/updated", { rateLimits: { limitId: "codex_other", primary: five(99) } });
    expect(t.percent()).toBe(10);
  });

  it("a limit ends at its reset while nothing runs, also one later than the longest timer", async () => {
    const t = make();
    const far = NOW + 30 * 24 * H;
    t.start();
    await t.answer({ primary: five(100), secondary: { usedPercent: 50, windowDurationMins: 43_200, resetsAt: s(far) } });
    expect(t.usage.current()).toMatchObject({ status: "rejected", statusLimit: "Current session" });
    await vi.advanceTimersByTimeAsync(H + 10_000);
    expect(t.told.at(-1)).toMatchObject({ status: "allowed", windows: [{ percent: 0, resetsAt: null }, { percent: 50 }] });
    expect(t.reads).toHaveLength(2);
    t.reads[1]!.resolve({ primary: five(1, NOW + 6 * H), secondary: { usedPercent: 50, windowDurationMins: 43_200, resetsAt: s(far) } });
    await vi.advanceTimersByTimeAsync(30 * 24 * H);
    expect(t.told.at(-1)).toMatchObject({ windows: [{ percent: 0 }, { percent: 0 }] });
  });
});

describe("through the daemon", () => {
  const CHATGPT = JSON.stringify({ account: { type: "chatgpt", email: "alice@example.com", planType: "plus" }, requiresOpenaiAuth: true });
  const soon = () => Math.round(Date.now() / 1000) + 3600;
  const limits = (usedPercent: number) => ({ limitId: "codex", planType: "plus", primary: { usedPercent, windowDurationMins: 300, resetsAt: soon() }, secondary: null });
  const pushes = (inbox: unknown[]) => (inbox as any[]).filter((m) => m.type === "engine_usage");
  const shown = (inbox: unknown[]) => pushes(inbox).at(-1)?.usage?.windows[0]?.percent;

  it("off: the numbers go from every page at once, a new page gets none, and nothing is read until Codex runs again", async () => {
    const d = await boot({ codex: "switch", settings: { codex: { enabled: true } }, env: { FAKE_CODEX_ACCOUNT: CHATGPT, FAKE_CODEX_LIMITS: JSON.stringify([limits(30)]) } });
    const flip = (enabled: boolean) => d.request({ type: "settings.set", patch: { codex: { enabled } } });
    await d.session();
    await until(() => shown(d.inbox) === 30);
    expect(await flip(false)).toMatchObject({ type: "reply" });
    await until(() => pushes(d.inbox).at(-1).usage === null);
    const calls = d.log().length;
    const later = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 120_000);
    const other = await d.connect();
    await until(() => pushes(other.got).length > 0);
    later.mockRestore();
    await new Promise((r) => setTimeout(r, 200));
    expect(pushes(other.got).map((m) => m.usage)).toEqual([null]);
    expect(d.log()).toHaveLength(calls);
    await flip(true);
    await d.session();
    await until(() => shown(d.inbox) === 30);
  });

  it("every page gets the limits of the login, a new page at its connect; a sign-out takes them away, a sign-in brings its own", async () => {
    const turn = script([{ notify: true, method: "account/rateLimits/updated", params: { rateLimits: { primary: { usedPercent: 33, windowDurationMins: null, resetsAt: null } } } }]);
    const d = await boot({ script: turn, env: { FAKE_CODEX_ACCOUNT: CHATGPT, FAKE_CODEX_LIMITS: JSON.stringify([limits(30), limits(46), limits(57)]), FAKE_CODEX_LOGINS: JSON.stringify([{ quiet: true }]) } });
    await d.list();
    expect(pushes(d.inbox)).toEqual([{ type: "engine_usage", engine: "codex", usage: null }]);
    expect(d.log()).toEqual([]);
    const id = await d.session();
    await until(() => shown(d.inbox) === 30);
    await d.prompt(id);
    await d.idle(id);
    await until(() => shown(d.inbox) === 33);
    const other = await d.connect();
    await until(() => shown(other.got) === 33);
    expect(d.sent("account/rateLimits/read")).toEqual([{ excludeResetCreditDetails: true }]);
    const later = Date.now() + 61_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => later);
    await d.connect();
    clock.mockRestore();
    // The usage of the same login elsewhere: Codex tells it only when asked.
    await until(() => shown(d.inbox) === 46);
    expect(await d.request({ type: "codex.logout" })).toMatchObject({ type: "reply" });
    await until(() => [d.inbox, other.got].every((got) => pushes(got).at(-1).usage === null));
    // Codex tells the end of the sign-in only.
    await d.request({ type: "codex.login", method: "device" });
    await until(() => [d.inbox, other.got].every((got) => shown(got) === 57));
    // Not Claude's: no page takes them for a Claude account.
    expect((d.inbox as any[]).some((m) => ["plan_usage", "account_usage"].includes(m.type) && m.usage?.windows?.some((w: any) => [30, 33, 46, 57].includes(w.percent)))).toBe(false);
  });
});
