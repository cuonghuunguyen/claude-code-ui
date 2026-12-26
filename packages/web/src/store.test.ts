// @module-tag user-visible
import { describe, expect, it } from "vitest";
import { partHash, type Event, type Part } from "@claude-ui/protocol";
import { applyEvent, emptySession, hitKey, quickCompactGate, partOf, shownState, tabState, wholeParts, withoutResultText, lastTextOf, stepCountOf, withArtifacts, withEdits, withPage, withSubscribe, withHeads, knownOf, MISSING_REFS, type SessionView } from "./store.ts";
import type { SessionInfo, Snapshot } from "@claude-ui/protocol";

const ev = (seq: number, part: Part): Event => ({ type: "event", sessionId: "s", seq, part });
const text = (id: string, t: string, streaming = true): Part => ({ type: "assistant_text", id, text: t, streaming });

describe("applyEvent", () => {
  it("GH-1169: copies no parts for a streamed update of a long session", { tags: ["regression"] }, () => {
    let s = emptySession();
    for (let i = 0; i < 5000; i++) s = applyEvent(s, ev(i + 1, text(`t${i}`, "x")));
    // `new Map(iterable)` calls `set` per entry, so this counts copies.
    const set = Map.prototype.set;
    let n = 0;
    Map.prototype.set = function (this: Map<unknown, unknown>, k: unknown, v: unknown) { n++; return set.call(this, k, v); };
    try {
      for (let i = 0; i < 1000; i++) s = applyEvent(s, ev(6000 + i, text("live", `a${i}`)));
    } finally {
      Map.prototype.set = set;
    }
    expect(n / 1000).toBeLessThan(50);
    expect(s.parts.get("live")).toMatchObject({ text: "a999" });
  });

  it("an earlier view keeps its parts and their order after later updates, also when two views go on from it", () => {
    let seq = 0;
    const feed = (s: SessionView, id: string, t: string) => applyEvent(s, ev(++seq, text(id, t)));
    const base = feed(feed(emptySession(), "a", "1"), "b", "1");
    const x = feed(feed(base, "a", "2"), "c", "1");
    const y = feed(base, "d", "1");
    const show = (s: SessionView) => [...s.parts.values()].map((p) => `${p.id}${(p as { text: string }).text}`).join(" ");
    expect(show(y)).toBe("a1 b1 d1");
    expect(show(base)).toBe("a1 b1");
    expect(show(x)).toBe("a2 b1 c1");
    expect(base.parts.size).toBe(2);
    let z = x;
    for (let i = 0; i < 600; i++) z = feed(z, "a", `n${i}`);
    expect(show(x)).toBe("a2 b1 c1");
    expect(show(z)).toBe("an599 b1 c1");
  });

  it("lastTodos keeps the last todo list past idle and error; the next todo_update replaces it; a rewind clears it", () => {
    const todo = (id: string, content: string): Part => ({ type: "todo_update", id: "t:todos", items: [{ content, status: "completed" }] });
    let s = applyEvent(emptySession(), ev(1, { type: "session_state", id: "st", state: "running" }));
    s = applyEvent(s, ev(2, todo("t", "one")));
    s = applyEvent(s, ev(3, { type: "session_state", id: "st", state: "idle" }));
    expect(s.todos).toEqual([]);
    expect(s.lastTodos.map((t) => t.content)).toEqual(["one"]);
    s = applyEvent(s, ev(4, { type: "session_state", id: "st", state: "error" }));
    expect(s.lastTodos).toHaveLength(1);
    s = applyEvent(s, ev(5, todo("t", "two")));
    expect(s.lastTodos.map((t) => t.content)).toEqual(["two"]);
    s = applyEvent(s, ev(6, { type: "rewind", id: "r", userMessageId: "nope" }));
    expect(s.lastTodos).toEqual([]);
  });

  it("a rewind part drops the rewound user message and every part after it, and is not rendered", () => {
    let s = emptySession();
    s = applyEvent(s, ev(1, { type: "user_text", id: "u1", text: "one", images: [] }));
    s = applyEvent(s, ev(2, text("a", "x", false)));
    s = applyEvent(s, ev(3, { type: "user_text", id: "u2", text: "two", images: [] }));
    s = applyEvent(s, ev(4, text("b", "y", false)));
    s = applyEvent(s, ev(5, { type: "rewind", id: "r", userMessageId: "u2" }));
    expect(s.order).toEqual(["u1", "a"]);
    expect([...s.parts.keys()]).toEqual(["u1", "a"]);
    expect(s.lastSeq).toBe(5);
  });

  it("a retract part removes the named parts (refusal fallback) and is not rendered", () => {
    let s = emptySession();
    s = applyEvent(s, ev(1, { type: "user_text", id: "u1", text: "one", images: [] }));
    s = applyEvent(s, ev(2, text("a", "refused", false)));
    s = applyEvent(s, ev(3, { type: "retract", id: "f:retract", partIds: ["a", "unknown"] }));
    s = applyEvent(s, ev(4, text("b", "answer", false)));
    expect(s.order).toEqual(["u1", "b"]);
    expect([...s.parts.keys()]).toEqual(["u1", "b"]);
  });

  it("limit_stop sets and clears limitStop and adds no timeline item (GH-305)", { tags: ["regression"] }, () => {
    const s = applyEvent(emptySession(), ev(1, { type: "limit_stop", id: "limit_stop", stopped: true, resetsAt: 5000 }));
    expect(s.limitStop).toEqual({ resetsAt: 5000 });
    expect(s.order).toEqual([]);
    expect(applyEvent(s, ev(2, { type: "limit_stop", id: "limit_stop", stopped: true })).limitStop).toEqual({});
    expect(applyEvent(s, ev(2, { type: "limit_stop", id: "limit_stop", stopped: false })).limitStop).toBeUndefined();
  });

  it("tabState shows needs_input for an idle session with an open detached question; shownState stays idle", () => {
    const q: Part = { type: "question", id: "q", requestId: "q", toolUseId: "t", questions: [], settled: false, detached: true };
    let s = applyEvent(emptySession(), ev(1, { type: "session_state", id: "st", state: "idle" }));
    s = applyEvent(s, ev(2, q));
    expect(shownState(s)).toBe("idle");
    expect(tabState(s)).toBe("needs_input");
    expect(tabState(applyEvent(s, ev(3, { ...q, settled: true } as Part)))).toBe("idle");
  });

  it("model_retry sets and clears the view's retry and adds nothing to the order (GH-683)", () => {
    const retry = { attempt: 2, message: "Rate limit reached", next: 9000 };
    const s = applyEvent(emptySession(), ev(1, { type: "model_retry", id: "model_retry", retry }));
    expect(s.retry).toEqual(retry);
    expect(s.order).toEqual([]);
    expect(applyEvent(s, ev(2, { type: "model_retry", id: "model_retry", retry: { attempt: 3, message: "x" } })).retry).toEqual({ attempt: 3, message: "x" });
    expect(applyEvent(s, ev(2, { type: "model_retry", id: "model_retry", retry: null })).retry).toBeUndefined();
  });

  it("prompt_suggestion sets and clears the suggestion and adds no timeline item (GH-305)", { tags: ["regression"] }, () => {
    const s = applyEvent(emptySession(), ev(1, { type: "prompt_suggestion", id: "prompt_suggestion", text: "run the tests" }));
    expect(s.suggestion).toBe("run the tests");
    expect(s.order).toEqual([]);
    expect(applyEvent(s, ev(2, { type: "prompt_suggestion", id: "prompt_suggestion", text: null })).suggestion).toBeUndefined();
  });

  it("auto_continue sets and clears continueAt and adds no timeline item", () => {
    const s = applyEvent(emptySession(), ev(1, { type: "auto_continue", id: "auto_continue", at: 5000 }));
    expect(s.continueAt).toBe(5000);
    expect(s.order).toEqual([]);
    expect(applyEvent(s, ev(2, { type: "auto_continue", id: "auto_continue", at: null })).continueAt).toBeUndefined();
  });

  it("prompt_queue sets and clears queue and adds no timeline item", () => {
    const items = [{ id: "i1", text: "second", imageCount: 1 }];
    const s = applyEvent(emptySession(), ev(1, { type: "prompt_queue", id: "prompt_queue", items, held: { reason: "usage_limit", until: 9 } }));
    expect(s.queue).toEqual({ items, held: { reason: "usage_limit", until: 9 } });
    expect(s.order).toEqual([]);
    expect(applyEvent(s, ev(2, { type: "prompt_queue", id: "prompt_queue", items: [] })).queue).toBeUndefined();
  });

  it("an external_turn part sets whether a terminal CLI turn runs; tabs, sidebar and header show an idle session running while it runs", () => {
    const s = applyEvent(emptySession(), ev(1, { type: "external_turn", id: "external_turn", running: true }));
    expect(s.externalTurn).toBe(true);
    expect(s.order).toEqual([]);
    expect(applyEvent(s, ev(2, { type: "external_turn", id: "external_turn", running: false })).externalTurn).toBe(false);
    expect(shownState(s)).toBe("running");
    expect(shownState({ ...s, state: "error" })).toBe("error");
    expect(shownState(applyEvent(s, ev(2, { type: "external_turn", id: "external_turn", running: false })))).toBe("idle");
    expect(shownState(undefined)).toBeUndefined();
  });

  it("a quick_compact part (from any tab's compact) marks the session compacting: the prompt box queues until it ends", () => {
    const s = applyEvent(emptySession(), ev(1, { type: "quick_compact", id: "quick_compact", running: true }));
    expect(s.compacting).toBe(true);
    expect(s.order).toEqual([]);
    expect(applyEvent(s, ev(2, { type: "quick_compact", id: "quick_compact", running: false })).compacting).toBe(false);
  });

  it("quick compact gate with a background task: disabled where the in-place compact ends it, allowed where it keeps running, confirmed for a new session, absent on an Engine without it", () => {
    const working = { ...emptySession(), state: "idle" as const, working: true };
    expect(quickCompactGate(working, undefined, true, false)).toBe("task");
    expect(quickCompactGate(working, undefined, true, true)).toBeUndefined();
    expect(quickCompactGate(working, undefined, false, false)).toBe("background");
    expect(quickCompactGate({ ...working, state: "running" }, undefined, true, true)).toBe("turn");
    expect(quickCompactGate(working, undefined, false, false, false)).toBe("unsupported");
  });

  it("a session_cleared part adds no timeline item", () => {
    const s = applyEvent(emptySession(), ev(1, { type: "session_cleared", id: "c1", sessionId: "next" }));
    expect([s.order, s.lastSeq]).toEqual([[], 1]);
  });

  it("replaces a part with the same id instead of appending", () => {
    let s = emptySession();
    s = applyEvent(s, ev(1, text("a", "Hel")));
    s = applyEvent(s, ev(2, text("a", "Hello")));
    s = applyEvent(s, ev(3, text("a", "Hello world", false)));
    expect(s.order).toEqual(["a"]);
    expect(s.parts.get("a")).toEqual(text("a", "Hello world", false));
  });

  it("keeps first-appearance order across parts", () => {
    let s = emptySession();
    s = applyEvent(s, ev(1, text("a", "x")));
    s = applyEvent(s, ev(2, text("b", "y")));
    s = applyEvent(s, ev(3, text("a", "xx")));
    expect(s.order).toEqual(["a", "b"]);
  });

  it("drops events with seq <= last applied", () => {
    let s = emptySession();
    s = applyEvent(s, ev(1, text("a", "new")));
    const same = applyEvent(s, ev(1, text("a", "stale")));
    expect(same).toBe(s);
    expect(s.lastSeq).toBe(1);
  });

  it("applies an overlapping replay after reconnect without duplicates", () => {
    const log = [ev(1, text("a", "He")), ev(2, text("a", "Hello", false)), ev(3, text("b", "x")), ev(4, text("b", "xy", false))];
    let s = log.slice(0, 3).reduce(applyEvent, emptySession());
    s = log.slice(1).reduce(applyEvent, s); // replay from an older sinceSeq
    expect(s.order).toEqual(["a", "b"]);
    expect(s.parts.get("b")).toEqual(text("b", "xy", false));
    expect(s.lastSeq).toBe(4);
  });

  it("restores the state badge from replayed session_state events alone", () => {
    const state = (seq: number, st: "running" | "idle"): Event => ev(seq, { type: "session_state", id: "session_state", state: st });
    const s = [state(1, "running"), ev(2, text("a", "x")), state(3, "idle"), state(4, "running")].reduce(applyEvent, emptySession());
    expect(s.state).toBe("running");
    expect(s.order).toEqual(["a"]);
  });

  it("tracks the current model from session_model parts without adding them to the timeline", () => {
    const s = applyEvent(emptySession(), ev(1, { type: "session_model", id: "session_model", model: "haiku" }));
    expect(s.model).toBe("haiku");
    expect(s.order).toEqual([]);
  });

  it("tracks permission mode and effort without adding them to the timeline", () => {
    const s = [
      ev(1, { type: "session_permission_mode", id: "session_permission_mode", mode: "plan" }),
      ev(2, { type: "session_effort", id: "session_effort", effort: "high" }),
    ].reduce(applyEvent, emptySession());
    expect(s).toMatchObject({ permissionMode: "plan", effort: "high", order: [] });
  });
});

describe("OpenCode agents (GH-684)", () => {
  it("session_agent and agents parts set the view's agent and list; a session_agent older than the settings read is ignored", () => {
    const list = [{ name: "build" }, { name: "plan", description: "Plans" }];
    let s = [ev(1, { type: "agents", id: "agents", agents: list }), ev(2, { type: "session_agent", id: "session_agent", agent: "plan" })].reduce(applyEvent, emptySession());
    expect(s).toMatchObject({ agent: "plan", agents: list, order: [] });
    s = withSubscribe(s, { logEpoch: "e", seq: 5, session: { id: "s", cwd: "/", state: "idle", model: "m", permissionMode: "default", effort: "default", agent: "build", permissionModes: [] } });
    expect(s.agent).toBe("build");
    // A replayed change older than the reply's values must not win.
    s = applyEvent(s, ev(3, { type: "session_agent", id: "session_agent", agent: "plan" }));
    expect(s.agent).toBe("build");
    s = applyEvent(s, ev(6, { type: "session_agent", id: "session_agent", agent: "plan" }));
    expect(s.agent).toBe("plan");
  });

  it("GH-684: a paged subscribe snapshot with an agents head gives the view its agent list (and a failed one its flag)", () => {
    const list = [{ name: "build" }, { name: "plan" }, { name: "review" }];
    const info = { id: "s", cwd: "/", state: "idle" as const, model: "m", permissionMode: "default" as const, effort: "default" as const, agent: "plan", permissionModes: [] };
    const snap = (part: Part) => ({ heads: [{ type: "event" as const, sessionId: "s", seq: 2, part }], attentionSeq: 0, page: { parts: [] }, aux: [] });
    const ok = withSubscribe(emptySession(), { logEpoch: "e", seq: 2, session: info, snapshot: snap({ type: "agents", id: "agents", agents: list }) } as never);
    expect(ok).toMatchObject({ agent: "plan", agents: list, agentsFailed: false });
    const failed = withSubscribe(emptySession(), { logEpoch: "e", seq: 2, session: info, snapshot: snap({ type: "agents", id: "agents", agents: [], failed: true }) } as never);
    expect(failed).toMatchObject({ agents: [], agentsFailed: true });
  });

  it("a failed agents part keeps the agent and sets agentsFailed; the next list clears it", () => {
    let s = [ev(1, { type: "session_agent", id: "session_agent", agent: "plan" }), ev(2, { type: "agents", id: "agents", agents: [], failed: true })].reduce(applyEvent, emptySession());
    expect(s).toMatchObject({ agent: "plan", agents: [], agentsFailed: true });
    s = applyEvent(s, ev(3, { type: "agents", id: "agents", agents: [{ name: "build" }] }));
    expect(s).toMatchObject({ agents: [{ name: "build" }], agentsFailed: false });
  });
});

describe("withSubscribe", () => {
  const filled = (): SessionView => ({ ...[ev(1, text("a", "x")), ev(2, text("b", "y"))].reduce(applyEvent, emptySession()), logEpoch: "e1" });
  const info: SessionInfo = { id: "s", cwd: "/", state: "idle", model: "sonnet", permissionMode: "acceptEdits", effort: "high", permissionModes: [] };

  it("keeps the session's plan folders from the reply, also across a reply without them", () => {
    const snap = { heads: [], attentionSeq: 0, page: { parts: [] }, aux: [] };
    const v = withSubscribe(filled(), { logEpoch: "e1", seq: 3, session: info, snapshot: snap, planDirs: ["/cfg/plans"] });
    expect(v.planDirs).toEqual(["/cfg/plans"]);
    expect(withSubscribe(v, { logEpoch: "e1", seq: 4, session: info }).planDirs).toEqual(["/cfg/plans"]);
  });

  it("keeps the timeline for the same epoch", () => {
    const s = filled();
    expect(withSubscribe(s, { logEpoch: "e1", seq: 2, session: info })).toMatchObject({ order: s.order, lastSeq: 2 });
  });

  it("clears the view on a new epoch so the full replay from seq 1 applies", () => {
    let s = withSubscribe(filled(), { logEpoch: "e2", seq: 0, session: info });
    expect(s).toMatchObject({ logEpoch: "e2", lastSeq: 0, order: [] });
    s = applyEvent(s, ev(1, text("h", "history")));
    expect(s.order).toEqual(["h"]);
  });

  it("the reply's model, mode and effort win over older changes the replay brings; later changes apply", () => {
    let s = withSubscribe(emptySession(), { logEpoch: "e1", seq: 3, session: info });
    s = applyEvent(s, ev(1, { type: "session_permission_mode", id: "session_permission_mode", mode: "plan" }));
    s = applyEvent(s, ev(2, { type: "session_model", id: "session_model", model: "haiku" }));
    s = applyEvent(s, ev(3, { type: "session_effort", id: "session_effort", effort: "low" }));
    expect(s).toMatchObject({ model: "sonnet", permissionMode: "acceptEdits", effort: "high", lastSeq: 3 });
    s = applyEvent(s, ev(4, { type: "session_permission_mode", id: "session_permission_mode", mode: "default" }));
    expect(s.permissionMode).toBe("default");
  });
});

describe("applyEvent commands", () => {
  it("keeps the latest commands list outside the timeline", () => {
    const cmd = { name: "review", description: "d", argumentHint: "" };
    let s = applyEvent(emptySession(), ev(1, { type: "commands", id: "commands", commands: [cmd] }));
    s = applyEvent(s, ev(2, { type: "commands", id: "commands", commands: [] }));
    expect(s.commands).toEqual([]);
    expect(s.order).toEqual([]);
  });
});

describe("applyEvent todo_update", () => {
  it("keeps the latest todo list outside the timeline", () => {
    const todo = (id: string, status: "pending" | "completed"): Event =>
      ev(Number(id), { type: "todo_update", id: `${id}:todos`, items: [{ content: "Fix", status }] });
    const s = [todo("1", "pending"), todo("2", "completed")].reduce(applyEvent, emptySession());
    expect(s.todos).toEqual([{ content: "Fix", status: "completed" }]);
    expect(s.order).toEqual([]);
  });

  it("clears the list when the session stops being live or rewinds, so a later turn without TodoWrite shows no stale list", () => {
    const items = [{ content: "Fix", status: "in_progress" as const }];
    const open = [ev(1, { type: "session_state", id: "st", state: "running" }), ev(2, { type: "todo_update", id: "t:todos", items })];
    for (const state of ["idle", "error"] as const) {
      const s = [...open, ev(3, { type: "session_state", id: "st", state }), ev(4, { type: "session_state", id: "st", state: "running" })].reduce(applyEvent, emptySession());
      expect(s.todos).toEqual([]);
    }
    // needs_input keeps the list (still live).
    expect([...open, ev(3, { type: "session_state", id: "st", state: "needs_input" })].reduce(applyEvent, emptySession()).todos).toEqual(items);
    const user = ev(3, { type: "user_message", id: "u1", text: "hi" } as never);
    expect([...open, user, ev(4, { type: "rewind", id: "rw", userMessageId: "u1" } as never)].reduce(applyEvent, emptySession()).todos).toEqual([]);
  });
});

describe("hitKey", () => {
  const part = (p: Part): { kind: "part"; part: Part } => ({ kind: "part", part: p });
  const items = [
    part({ type: "user_text", id: "U1", text: "hello", images: [] }),
    part({ type: "assistant_text", id: "M1:0", text: "first", streaming: false }),
    part({ type: "assistant_text", id: "M1:2", text: "has the Needle", streaming: false }),
  ];
  it("a prompt by its uuid, an answer by its message id (the block with the query), undefined until loaded", () => {
    expect(hitKey(items, { messageId: "U1", role: "user", snippet: "" }, "hello")).toBe("U1");
    expect(hitKey(items, { messageId: "M1", role: "assistant", snippet: "" }, "needle")).toBe("M1:2");
    expect(hitKey(items, { messageId: "M1", role: "assistant", snippet: "" }, "zzz")).toBe("M1:0");
    expect(hitKey(items, { messageId: "M9", role: "assistant", snippet: "" }, "x")).toBeUndefined();
    expect(hitKey([], { messageId: "U1", role: "user", snippet: "" }, "x")).toBeUndefined();
  });
});

describe("applyEvent background work (session_state working)", () => {
  const st = (seq: number, state: "idle" | "running", working = false): Event =>
    ev(seq, { type: "session_state", id: "session_state", state, ...(working ? { working: true as const } : {}) });

  it("tabs, sidebar and header show an idle session running while its background work runs; the prompt box state stays idle", () => {
    let s = applyEvent(emptySession(), st(1, "idle", true));
    expect(shownState(s)).toBe("running");
    expect(s.state).toBe("idle");
    s = applyEvent(s, st(2, "idle"));
    expect(shownState(s)).toBe("idle");
  });

  it("a turn that ends while background work runs marks no finish until the work ended", () => {
    let s = applyEvent(emptySession(), st(1, "running"));
    s = applyEvent(s, st(2, "idle", true));
    expect(s.attentionSeq).toBe(0);
    s = applyEvent(s, st(3, "running"));
    s = applyEvent(s, st(4, "idle"));
    expect(s.attentionSeq).toBe(4);
  });
});

it("the end of a keep-warm tick turn does not mark the session unread; a real turn does", () => {
  const st = (seq: number, state: "idle" | "running"): Event => ({ type: "event", sessionId: "s", seq, part: { type: "session_state", id: "session_state", state } });
  const user = (seq: number, id: string, text: string): Event => ({ type: "event", sessionId: "s", seq, part: { type: "user_text", id, text, images: [] } });
  let s = applyEvent(emptySession(), user(1, "k", "[claude-ui keep-warm] Nothing to do."));
  s = applyEvent(s, st(2, "running"));
  s = applyEvent(s, { ...st(3, "idle"), part: { type: "session_state", id: "session_state", state: "idle", keepWarm: true } });
  expect(s.attentionSeq).toBe(0);
  s = applyEvent(s, user(4, "u", "hello"));
  s = applyEvent(s, st(5, "running"));
  s = applyEvent(s, st(6, "idle"));
  expect(s.attentionSeq).toBe(6);
});

describe("paging", () => {
  const info: SessionInfo = { id: "s", cwd: "/", state: "idle", model: "sonnet", permissionMode: "acceptEdits", effort: "high", permissionModes: [] };
  const user = (id: string): Part => ({ type: "user_text", id, text: id, images: [] });
  const snap = (over: Partial<Snapshot> = {}): Snapshot => ({
    heads: [],
    attentionSeq: 0,
    page: { parts: [user("u9"), text("a9", "x", false)], older: { before: "u9", pos: 90 } },
    aux: [],
    ...over,
  });
  const loaded = (over: Partial<Snapshot> = {}) => withSubscribe(emptySession(), { logEpoch: "e1", seq: 100, session: info, snapshot: snap(over) });

  it("a snapshot replaces the view: heads fold into state, todos, commands, context usage; parts and order from the page; attentionSeq from the daemon", () => {
    const heads: Event[] = [
      ev(20, { type: "commands", id: "commands", commands: [{ name: "x", description: "", argumentHint: "" }] }),
      ev(30, { type: "todo_update", id: "t:todos", items: [{ content: "do", status: "pending" }] }),
      ev(40, { type: "context_usage", id: "context_usage", usage: { totalTokens: 1, maxTokens: 2, percentage: 50, categories: [] } }),
      ev(95, { type: "session_state", id: "session_state", state: "running" }),
    ];
    const s = loaded({ heads, attentionSeq: 77 });
    expect(s).toMatchObject({ logEpoch: "e1", lastSeq: 100, settingsSeq: 100, state: "running", attentionSeq: 77, model: "sonnet", order: ["u9", "a9"], older: { before: "u9", pos: 90 } });
    expect(s.todos).toHaveLength(1);
    expect(s.lastTodos).toHaveLength(1);
    expect(s.commands).toHaveLength(1);
    expect(s.contextUsage?.percentage).toBe(50);
    // Always a full replace, also for the same epoch.
    expect(withSubscribe({ ...s, order: ["zzz"] }, { logEpoch: "e1", seq: 100, session: info, snapshot: snap() }).order).toEqual(["u9", "a9"]);
  });

  it("withPage prepends an older page, sets the next cursor and drops aux parts it now holds; a reply for another cursor is ignored", () => {
    const run: Part = { type: "subagent", id: "r1", toolUseId: "r1", description: "d", status: "done", startedAt: 1 };
    const run0: Part = { ...run, id: "r0", toolUseId: "r0" };
    const s = loaded({ aux: [{ part: run0, pos: 5 }, { part: run, pos: 60 }] });
    const page = { parts: [user("u5"), run, user("u8")], older: { before: "u5", pos: 40 } };
    expect(withPage(s, "other", page)).toBe(s);
    const next = withPage(s, "u9", page);
    expect(next.order).toEqual(["u5", "r1", "u8", "u9", "a9"]);
    expect(next.older).toEqual({ before: "u5", pos: 40 });
    expect(next.aux.map((a) => a.part.id)).toEqual(["r0"]);
    expect(withPage(next, "u5", { parts: [user("u1")] }).older).toBeUndefined();
    expect(withPage(next, "u5", { parts: [user("u1")] }).aux).toEqual([]);
    // A second reply for the same cursor changes nothing.
    expect(withPage(next, "u9", page)).toBe(next);
  });

  it("an update of a part in the unloaded region adds nothing to the timeline and updates its aux entry", () => {
    const run: Part = { type: "subagent", id: "r1", toolUseId: "r1", description: "d", status: "running", startedAt: 1 };
    let s = loaded({ aux: [{ part: run, pos: 20 }] });
    s = applyEvent(s, { ...ev(101, { ...run, status: "done" } as Part), pos: 20 });
    expect(s.order).toEqual(["u9", "a9"]);
    expect(s.aux[0]!.part).toMatchObject({ status: "done" });
    s = applyEvent(s, { ...ev(102, text("old", "y")), pos: 30 });
    expect(s.order).toEqual(["u9", "a9"]);
    expect(s.lastSeq).toBe(102);
    // An update of a loaded part, and a new part, still apply.
    expect(applyEvent(s, { ...ev(103, text("a9", "more")), pos: 91 }).parts.get("a9")).toMatchObject({ text: "more" });
    expect(applyEvent(s, ev(104, text("new", "z"))).order).toEqual(["u9", "a9", "new"]);
  });

  it("live events applied between the page request and its reply stay (newest part kept, page prepended before it)", () => {
    let s = loaded();
    s = applyEvent(s, ev(101, text("live", "now")));
    s = withPage(s, "u9", { parts: [user("u5")] });
    expect(s.order).toEqual(["u5", "u9", "a9", "live"]);
  });

  it("a rewind of a message the view does not hold empties the view and marks it stale", () => {
    const s = applyEvent(loaded(), ev(101, { type: "rewind", id: "rw", userMessageId: "u3" }));
    expect(s).toMatchObject({ order: [], stale: true, lastSeq: 101 });
    expect(withSubscribe(s, { logEpoch: "e1", seq: 110, session: info, snapshot: snap() }).stale).toBe(false);
    // Not paged: an unknown rewind stays a no-op.
    expect(applyEvent(emptySession(), ev(1, { type: "rewind", id: "rw", userMessageId: "u3" })).stale).toBeUndefined();
  });

  it("withEdits merges edits by pos into aux, once per boundary", () => {
    const edit: Part = { type: "tool_call", id: "e1", toolUseId: "e1", tool: "Edit", input: {}, status: "done" };
    const s = loaded();
    const next = withEdits(s, "u9", [{ part: edit, pos: 12 }]);
    expect(next.auxEdits).toBe(true);
    expect(next.aux.map((a) => a.part.id)).toEqual(["e1"]);
    expect(withEdits(next, "u9", [{ part: edit, pos: 12 }]).aux).toHaveLength(1);
    expect(withEdits(s, "old", [{ part: edit, pos: 12 }])).toBe(s);
    expect(partOf(next, "e1")).toBe(edit);
    expect(wholeParts(next).map((p) => p.id)).toEqual(["e1", "u9", "a9"]);
  });
});

describe("withArtifacts (GH-176)", () => {
  it("merges publishes by pos into aux once per boundary and sets its own flag", () => {
    const pub: Part = { type: "tool_call", id: "p1", toolUseId: "p1", tool: "Artifact", input: {}, status: "done" };
    const s: SessionView = { ...emptySession(), older: { before: "u9", pos: 90 } };
    const next = withArtifacts(s, "u9", [{ part: pub, pos: 12 }]);
    expect(next).toMatchObject({ auxArtifacts: true });
    expect(next.auxEdits).toBeUndefined();
    expect(withArtifacts(next, "u9", [{ part: pub, pos: 12 }]).aux).toHaveLength(1);
    expect(withArtifacts(s, "old", [{ part: pub, pos: 12 }])).toBe(s);
  });
});

describe("paging, review fixes", () => {
  const run: Part = { type: "subagent", id: "r1", toolUseId: "r1", description: "d", status: "done", startedAt: 1 };
  const paged = (): SessionView => ({ ...emptySession(), lastSeq: 10, older: { before: "u9", pos: 90 }, aux: [{ part: run, pos: 5 }], todos: [{ content: "x", status: "pending" }] });

  it("a retract removes the ids from aux too, as PartIndex does", () => {
    const s = applyEvent(paged(), ev(11, { type: "retract", id: "n:retract", partIds: ["r1"] }));
    expect(s.aux).toEqual([]);
  });

  it("a rewind of an unknown message clears the todo list in an unpaged view too", () => {
    const s = applyEvent({ ...emptySession(), todos: [{ content: "x", status: "pending" }] }, ev(1, { type: "rewind", id: "rw", userMessageId: "nope" }));
    expect(s.todos).toEqual([]);
  });
});

describe("withoutResultText", () => {
  const part = (p: Part) => ({ kind: "part" as const, part: p });
  const call = { type: "tool_call", id: "c", toolUseId: "c", tool: "Grep", input: {}, status: "done" } as Part;
  it("drops the last assistant text step equal to the result, keeps intermediate texts", () => {
    const items = [part(text("a", "looking", false)), part(call), part(text("b", "The answer\n", false))];
    expect(withoutResultText(items, "The answer").map((i) => (i.kind === "part" ? i.part.id : i.id))).toEqual(["a", "c"]);
  });
  it("keeps a last text that differs from the result; keeps the step of a truncated result (only its tail is the result)", () => {
    const items = [part(text("b", "tail of it", false))];
    expect(withoutResultText(items, "other")).toBe(items);
    expect(withoutResultText(items, "other")).toHaveLength(1);
    expect(withoutResultText([part(text("b", "head tail", false))], "tail", true)).toHaveLength(1);
    expect(withoutResultText([part(text("b", "tail", false))], "tail", true)).toHaveLength(1);
    expect(withoutResultText(items, "")).toBe(items);
  });
});

describe("run card helpers (GH-718)", () => {
  const part = (p: Part) => ({ kind: "part" as const, part: p });
  const call = (id: string) => ({ type: "tool_call", id, toolUseId: id, tool: "Grep", input: {}, status: "done" }) as Part;
  it("lastTextOf: the last finished assistant text step of the run, empty while it streams or when there is none", () => {
    expect(lastTextOf([part(text("a", "first", false)), part(call("c")), part(text("b", "The answer", false))])).toBe("The answer");
    expect(lastTextOf([part(text("a", "so far", true))])).toBe("");
    expect(lastTextOf([part(call("c"))])).toBe("");
    expect(lastTextOf([])).toBe("");
  });
  it("stepCountOf: tool calls, also those inside a context group; texts do not count", () => {
    const group = { kind: "context" as const, id: "g", calls: [call("x"), call("y")] as never };
    expect(stepCountOf([part(call("c")), group, part(text("b", "t", false))])).toBe(3);
    expect(stepCountOf([])).toBe(0);
  });
});

describe("withSubscribe with refs (GH-771)", () => {
  const info: SessionInfo = { id: "s", cwd: "/", state: "idle", model: "sonnet", permissionMode: "acceptEdits", effort: "high", permissionModes: [] };
  const user = (id: string): Part => ({ type: "user_text", id, text: id, images: [] });
  const asst = (id: string): Part => ({ type: "assistant_text", id, text: id, streaming: false });
  const img = "A".repeat(20_000);
  /** A cached view: u1, a1 (holds a full image), u2; aux a0 older than the cursor. */
  const cached = (): SessionView => {
    const parts: Part[] = [user("u1"), { type: "user_text", id: "u2", text: "u2", images: [`data:image/png;base64,${img}`] }, asst("a1")];
    const aux = { part: asst("a0"), pos: 3 };
    return { ...emptySession(), logEpoch: "old", lastSeq: 50, order: parts.map((p) => p.id), parts: new Map(parts.map((p) => [p.id, p])), older: { before: "u1", pos: 10 }, aux: [aux] };
  };
  const reply = (page: (Part | { ref: string })[], over: object = {}) => ({
    logEpoch: "new",
    seq: 60,
    session: info,
    snapshot: { refs: true as const, heads: [], attentionSeq: 0, page: { parts: page, older: { before: "u2", pos: 7 } }, aux: [{ part: { ref: "a0" }, pos: 4 }], ...over },
  });

  it("refs resolve to the cached objects (full media kept); new parts follow in reply order; dropped parts are gone; older and aux pos come from the reply", () => {
    const c = cached();
    const fresh = asst("a2");
    const v = withSubscribe(c, reply([{ ref: "u2" }, { ref: "a1" }, fresh])) as SessionView;
    expect(v).not.toBe(MISSING_REFS);
    expect(v.order).toEqual(["u2", "a1", "a2"]);
    expect(v.parts.get("u2")).toBe(c.parts.get("u2"));
    expect(v.parts.get("a1")).toBe(c.parts.get("a1"));
    expect(JSON.stringify(v.parts.get("u2"))).toContain(img);
    expect(v.parts.get("a2")).toBe(fresh);
    expect(v.parts.has("u1")).toBe(false);
    expect(v.older).toEqual({ before: "u2", pos: 7 });
    expect(v.aux).toEqual([{ part: c.aux[0]!.part, pos: 4 }]);
    expect(v.aux[0]!.part).toBe(c.aux[0]!.part);
    expect(v).toMatchObject({ logEpoch: "new", lastSeq: 60 });
    // The store never holds a RefPart.
    expect([...v.parts.values()].some((p) => "ref" in p)).toBe(false);
  });

  it("a ref may point at a cached aux part that the new page now holds", () => {
    const c = cached();
    const v = withSubscribe(c, reply([{ ref: "a0" }, { ref: "u1" }], { aux: [] })) as SessionView;
    expect(v.parts.get("a0")).toBe(c.aux[0]!.part);
    expect(v.order).toEqual(["a0", "u1"]);
  });

  it("a ref the view does not hold returns MISSING_REFS, in the page or in aux", () => {
    expect(withSubscribe(cached(), reply([{ ref: "zzz" }]))).toBe(MISSING_REFS);
    expect(withSubscribe(cached(), reply([{ ref: "u1" }], { aux: [{ part: { ref: "nope" }, pos: 1 }] }))).toBe(MISSING_REFS);
    expect(withSubscribe(emptySession(), reply([{ ref: "u1" }]))).toBe(MISSING_REFS);
  });
});

describe("knownOf (GH-771)", () => {
  const asst = (id: string, t = id): Part => ({ type: "assistant_text", id, text: t, streaming: false });
  const viewOf = (ids: string[], aux: string[] = []): SessionView => ({
    ...emptySession(),
    order: ids,
    parts: new Map(ids.map((id) => [id, asst(id)])),
    aux: aux.map((id, i) => ({ part: asst(id), pos: i })),
  });

  it("lists the loaded parts newest first, then the aux newest first, as [id, partHash of the stored part]", () => {
    const v = viewOf(["a", "b", "c"], ["x", "y"]);
    expect(knownOf(v)).toEqual([
      ["c", partHash(v.parts.get("c")!)],
      ["b", partHash(v.parts.get("b")!)],
      ["a", partHash(v.parts.get("a")!)],
      ["y", partHash(v.aux[1]!.part)],
      ["x", partHash(v.aux[0]!.part)],
    ]);
  });

  it("the hash ignores media: a part with a full image hashes like its omitted form", () => {
    const full: Part = { type: "user_text", id: "u", text: "t", images: [`data:image/png;base64,${"A".repeat(20_000)}`] };
    const v = { ...emptySession(), order: ["u"], parts: new Map([["u", full]]) };
    expect(knownOf(v)[0]).toEqual(["u", partHash(full)]);
  });

  it("keeps at most 5000 entries, the newest", () => {
    const ids = Array.from({ length: 5200 }, (_, i) => `p${i}`);
    const k = knownOf(viewOf(ids, ["old"]));
    expect(k).toHaveLength(5000);
    expect(k[0]![0]).toBe("p5199");
    expect(k[4999]![0]).toBe("p200");
  });

  it("an empty view gives no entries; an aux part also loaded is listed once", () => {
    expect(knownOf(emptySession())).toEqual([]);
    expect(knownOf(viewOf(["a"], ["a"]))).toHaveLength(1);
  });
});

describe("withHeads (GH-1192)", () => {
  const todos: Part = { type: "todo_update", id: "todo_update", items: [{ content: "one", status: "pending" }] };
  it("applies the heads without moving lastSeq, so the replay after it still applies; a replayed rewind does not drop the todos the heads set again", () => {
    let s = { ...emptySession(), lastSeq: 5 };
    const heads = [ev(18, todos), ev(19, { type: "session_state", id: "st", state: "running" })];
    s = withHeads(s, heads, 3);
    expect([s.state, s.lastSeq, s.attentionSeq, s.todos.length]).toEqual(["running", 5, 3, 1]);
    s = applyEvent(s, ev(6, text("a", "x", false)));
    s = applyEvent(s, ev(7, { type: "rewind", id: "r", userMessageId: "nope" }));
    expect(s.todos).toEqual([]);
    s = withHeads(s, heads, 3);
    expect(s.todos).toHaveLength(1);
    expect(s.lastSeq).toBe(7);
    expect(s.order).toEqual(["a"]);
  });
});
