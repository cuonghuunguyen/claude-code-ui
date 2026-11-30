// @module-tag user-visible
// @vitest-environment jsdom
// Optimistic prompts (GH-133): the bubble, Thinking and skeletons show on Enter, before the daemon replies; the echo replaces them.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";

Element.prototype.scrollIntoView ??= () => {};
window.matchMedia = ((query: string) => ({
  matches: /min-width: (\d+)px/.test(query) ? 1440 >= +/min-width: (\d+)px/.exec(query)![1]! : false,
  media: query,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
})) as never;

const NEW = "aaaaaaaa-2222-3333-4444-555555555555";
const OLD = "11111111-2222-3333-4444-555555555555";
const info = { id: NEW, cwd: "/p/demo", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"] };
const item = (id: string, title: string, transcript: boolean): SessionListItem => ({ ...info, id, title, lastActivity: 0, archived: false, transcript }) as SessionListItem;
const defer = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
};
const replies: Record<string, unknown> = {};
vi.mock("@xterm/xterm", () => ({ Terminal: class { options = {}; cols = 80; rows = 24; loadAddon() {} open() {} focus() {} write() {} reset() {} onData() {} onResize() {} onSelectionChange() {} onScroll() {} attachCustomKeyEventHandler() {} dispose() {} } }));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { fit() {} } }));
let emit: (e: unknown) => void = () => {};
const sent: { type: string; draft?: string; once?: string; marks?: Record<string, number> }[] = [];
const probed: number[] = [];
vi.mock("./client.ts", async (orig) => ({
  ...(await orig<typeof import("./client.ts")>()),
  connect: (opts: { onEvents: (es: unknown[]) => void; onOpen?: () => void; onStatus?: (s: string) => void }) => {
    emit = (e) => opts.onEvents([e]);
    queueMicrotask(() => (opts.onStatus?.("connected"), opts.onOpen?.()));
    return {
      request: async (m: { type: string; draft?: string; once?: string; marks?: Record<string, number> }, o?: { onSent?: () => void }) => (sent.push(m), o?.onSent?.(), typeof replies[m.type] === "function" ? (replies[m.type] as (m: unknown) => unknown)(m) : (replies[m.type] ?? {})),
      probe: () => void probed.push(1),
      onFsChanged: () => () => {},
      onTerminal: () => () => {},
      close() {},
    };
  },
}));
const { App } = await import("./App.tsx");

let el: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const hiddenTab = "[hidden], [style*='display: none']";
const visible = <T extends Element = HTMLElement>(sel: string) => [...document.querySelectorAll<T>(sel)].filter((n) => !n.closest(hiddenTab));
const one = <T extends Element = HTMLElement>(sel: string) => visible<T>(sel)[0];
const box = () => one<HTMLTextAreaElement>('textarea[aria-label="Prompt"], textarea[aria-label="First prompt"]')!;
async function type(text: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  await act(async () => {
    setValue.call(box(), text);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const enter = () => act(async () => void box().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" })));
const mount = async (hash: string) => {
  location.hash = hash;
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  await act(async () => root.render(<App />));
  await act(async () => {});
};

beforeEach(() => {
  sent.length = 0;
  probed.length = 0;
  localStorage.clear();
  for (const k of Object.keys(replies)) delete replies[k];
  Object.assign(replies, {
    "session.list": { sessions: [], projects: ["/p/demo"] },
    "models.list": { models: [] },
    "session.defaultMode": { mode: "default" },
    "fs.list": { entries: [] },
    "fs.search": { paths: [] },
  });
});
afterEach(() => (act(() => root.unmount()), el.remove()));

describe("first prompt", () => {
  it("the bubble, Thinking and skeletons show on Enter, before session.create replies", async () => {
    const create = defer<unknown>();
    replies["session.create"] = () => create.promise;
    await mount("#new");
    await type("hello");
    await enter();
    const card = one('[data-testid="starting-session"]')!;
    expect(card).toBeTruthy();
    expect(card.querySelector('[data-testid="user-message"][data-pending]')?.textContent).toContain("hello");
    expect(card.querySelector('[data-testid="thinking"]')).not.toBeNull();
    expect(card.querySelector('[data-testid="prompt-skeleton"]')).not.toBeNull();
    expect(one('[data-testid="titlebar"] [data-testid="title-skeleton"]')).toBeTruthy();
    expect(visible('[data-testid="new-session-tab"]')).toHaveLength(0);
  });

  it("AC1: while the first prompt starts, the side panel shows once (no placeholder footprint) and stays mounted into the session", async () => {
    const create = defer<unknown>();
    replies["session.create"] = () => create.promise;
    replies["session.prompt"] = {};
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: info, title: "New session" };
    await mount("#new");
    const panel = one('[data-testid="side-panel"]')!;
    expect(panel).toBeTruthy();
    await type("hello");
    await enter();
    expect(visible('[data-testid="starting-session"]')).toHaveLength(1);
    // The panel itself is the only one; the old empty, aria-hidden footprint card is gone.
    expect(document.querySelectorAll('[data-testid="side-panel"]')).toHaveLength(1);
    expect(document.querySelectorAll("main > [aria-hidden]:not(.h-7)")).toHaveLength(0);
    expect(one('[data-testid="side-panel"]')).toBe(panel);
    replies["session.list"] = { sessions: [item(NEW, "New session", false)], projects: ["/p/demo"] };
    await act(async () => create.resolve({ session: info }));
    await act(async () => {});
    expect(location.hash).toBe(`#${NEW}`);
    expect(document.querySelector('[data-testid="side-panel"]')).toBe(panel);
  });

  it("a pending prompt renders markdown like a sent one", async () => {
    replies["session.create"] = () => defer<unknown>().promise;
    await mount("#new");
    await type("**hi**");
    await enter();
    expect(one('[data-testid="user-message"][data-pending] [data-streamdown="strong"]')?.textContent).toBe("hi");
  });

  it("after the echo the session tab shows the prompt once, not pending, with no blank card in between", async () => {
    const create = defer<unknown>();
    const prompt = defer<unknown>();
    const subscribe = defer<unknown>();
    replies["session.create"] = () => create.promise;
    replies["session.prompt"] = () => prompt.promise;
    replies["session.subscribe"] = () => subscribe.promise;
    await mount("#new");
    await type("hello");
    await enter();
    // Created: listed (so subscribed) before the prompt is taken.
    replies["session.list"] = { sessions: [item(NEW, "New session", false)], projects: ["/p/demo"] };
    await act(async () => create.resolve({ session: info }));
    await act(async () => {});
    expect(one(`[data-session-id="${NEW}"] [data-testid="title-skeleton"]`)).toBeTruthy();
    await act(async () => prompt.resolve({}));
    await act(async () => {});
    // The tab switched; the subscribe reply is still outstanding.
    expect(visible('[data-testid="starting-session"]')).toHaveLength(0);
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(1);
    // Not inside the "No session shown" hidden card (the tab strip card is `hidden` until a session is shown).
    expect(one('[data-testid="user-message"][data-pending]')!.closest(".hidden")).toBeNull();
    await act(async () => subscribe.resolve({ logEpoch: "e1", seq: 0, session: info, title: "New session" }));
    await act(async () => emit({ type: "event", sessionId: NEW, seq: 1, part: { type: "user_text", id: "u1", text: "hello", images: [] } }));
    await act(async () => emit({ type: "event", sessionId: NEW, seq: 2, part: { type: "session_state", id: "st", state: "running" } }));
    expect(visible('[data-testid="user-message"]')).toHaveLength(1);
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(0);
  });

  it("rejected: the new-session card comes back with the text and the error", async () => {
    replies["session.create"] = { session: info };
    replies["session.prompt"] = () => Promise.reject(new Error("boom"));
    await mount("#new");
    await type("hello");
    await enter();
    await act(async () => {});
    expect(visible('[data-testid="starting-session"]')).toHaveLength(0);
    expect(box().value).toBe("hello");
    expect(one('[data-testid="prompt-error"]')?.textContent).toContain("boom");
    expect(visible('[data-testid="user-message"]')).toHaveLength(0);
  });

  it("timeout: the error says the daemon did not answer, the text is back, the socket is checked, the retry makes no second Session", async () => {
    let calls = 0;
    // The first create never gets its reply; the daemon dedupes the repeat by its draft token and returns the same session.
    replies["session.create"] = () => (++calls === 1 ? Promise.reject(new Error("timed out")) : Promise.resolve({ session: info }));
    replies["session.prompt"] = {};
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: info, title: "New session" };
    await mount("#new");
    await type("hello");
    await enter();
    await act(async () => {});
    expect(one('[data-testid="prompt-error"]')?.textContent).toContain("The daemon did not answer");
    expect(box().value).toBe("hello");
    expect(probed).toHaveLength(1);
    replies["session.list"] = { sessions: [item(NEW, "New session", false)], projects: ["/p/demo"] };
    await enter();
    await act(async () => {});
    const creates = sent.filter((m) => m.type === "session.create");
    expect(creates).toHaveLength(2);
    expect(creates[1]!.draft).toBeTruthy();
    expect(creates[1]!.draft).toBe(creates[0]!.draft);
    expect(sent.filter((m) => m.type === "session.prompt")).toHaveLength(1);
    expect(location.hash).toBe(`#${NEW}`);
  });

  it("a first send the daemon took but whose reply was lost opens its session after reconnect, without a resend", async () => {
    replies["session.create"] = { session: info };
    replies["session.prompt"] = () => Promise.reject(new Error("disconnected"));
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: info, title: "New session" };
    replies["session.list"] = { sessions: [item(NEW, "New session", false)], projects: ["/p/demo"] };
    await mount("#new");
    await type("hello");
    await enter();
    await act(async () => {});
    expect(box().value).toBe("hello");
    // After the reconnect the follow loop resubscribes the session: its snapshot holds the message.
    await act(async () => emit({ type: "event", sessionId: NEW, seq: 1, part: { type: "user_text", id: "u1", text: "hello", images: [] } }));
    await act(async () => {});
    expect(location.hash).toBe(`#${NEW}`);
    expect(visible('[data-testid="new-session-tab"]')).toHaveLength(0);
    expect(localStorage.getItem("claude-ui.draft.new") ?? "").toBe("");
    expect(sent.filter((m) => m.type === "session.prompt")).toHaveLength(1);
  });

  it("a first send reports its marks to the perf monitor while it is on", async () => {
    replies["session.create"] = { session: info };
    replies["session.prompt"] = {};
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: info, title: "New session" };
    replies["settings.get"] = { settings: { orchestration: {}, performance: { monitor: true } } };
    await mount("#new");
    await type("hello");
    await enter();
    await act(async () => {});
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
    const reports = sent.filter((m) => m.type === "perf.client");
    expect(reports).toHaveLength(1);
    const marks = reports[0]!.marks!;
    const order = ["firstSend.sent", "firstSend.info", "firstSend.taken", "firstSend.tab"].map((k) => marks[k]);
    expect(order.every((v) => typeof v === "number")).toBe(true);
    expect([...order].sort((a, b) => a! - b!)).toEqual(order);
  });

  it("a first send reports nothing while the perf monitor is off", async () => {
    replies["session.create"] = { session: info };
    replies["session.prompt"] = {};
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: info, title: "New session" };
    replies["settings.get"] = { settings: { orchestration: {}, performance: { monitor: false } } };
    await mount("#new");
    await type("hello");
    await enter();
    await act(async () => {});
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
    expect(sent.filter((m) => m.type === "perf.client")).toHaveLength(0);
  });
});

describe("later prompts", () => {
  const open = async () => {
    replies["session.list"] = { sessions: [item(OLD, "Demo", true)], projects: ["/p/demo"] };
    replies["session.subscribe"] = { logEpoch: "e1", seq: 0, session: info && { ...info, id: OLD }, title: "Demo" };
    await mount(`#${OLD}`);
    await act(async () => {});
  };

  it("the bubble shows on Enter with the Thinking row, and once after the echo", async () => {
    const prompt = defer<unknown>();
    replies["session.prompt"] = () => prompt.promise;
    await open();
    await type("again");
    await enter();
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(1);
    expect(one('[data-testid="thinking"]')).toBeTruthy();
    await act(async () => emit({ type: "event", sessionId: OLD, seq: 1, part: { type: "user_text", id: "u1", text: "again", images: [] } }));
    expect(visible('[data-testid="user-message"]')).toHaveLength(1);
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(0);
    await act(async () => prompt.resolve({}));
    expect(visible('[data-testid="user-message"]')).toHaveLength(1);
  });

  it("a running session with a retry shows the retry line instead of Thinking; when it clears Thinking is back (GH-683)", async () => {
    await open();
    const part = (seq: number, p: object) => act(async () => emit({ type: "event", sessionId: OLD, seq, part: p }));
    await part(1, { type: "session_state", id: "session_state", state: "running" });
    expect(one('[data-testid="thinking"]')).toBeTruthy();
    expect(one('[data-testid="retry-status"]')).toBeFalsy();
    await part(2, { type: "model_retry", id: "model_retry", retry: { attempt: 2, message: "Rate limit reached for m1", next: Date.now() + 30_000 } });
    expect(one('[data-testid="retry-status"]')?.textContent).toContain("Rate limit reached for m1");
    expect(one('[data-testid="retry-countdown"]')?.textContent).toMatch(/^Retrying in \d+s · attempt 2$/);
    expect(one('[data-testid="thinking"]')).toBeFalsy();
    await part(3, { type: "model_retry", id: "model_retry", retry: null });
    expect(one('[data-testid="retry-status"]')).toBeFalsy();
    expect(one('[data-testid="thinking"]')).toBeTruthy();
  });

  it("a prompt the Engine ran as its own command (reply local) leaves no bubble: nothing echoes it and no turn ends", async () => {
    const prompt = defer<unknown>();
    replies["session.prompt"] = () => prompt.promise;
    await open();
    await type("/undo");
    await enter();
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(1);
    await act(async () => prompt.resolve({ local: true }));
    expect(visible('[data-testid="user-message"]')).toHaveLength(0);
  });

  it("/undo: the reply's draft (the undone prompt) goes back into the prompt box, as the rewind button does", async () => {
    const prompt = defer<unknown>();
    replies["session.prompt"] = () => prompt.promise;
    await open();
    await type("/undo");
    await enter();
    expect(box().value).toBe("");
    await act(async () => prompt.resolve({ local: true, draft: { text: "the undone prompt", images: [] } }));
    expect(visible('[data-testid="user-message"]')).toHaveLength(0);
    expect(box().value).toBe("the undone prompt");
  });

  it("a dialog command (/mcp) sends nothing and shows no bubble", async () => {
    replies["mcp.list"] = { servers: [] };
    await open();
    await type("/mcp");
    await enter();
    expect(sent.some((m) => m.type === "session.prompt")).toBe(false);
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(0);
  });

  it("a slash command whose turn ends without an echo leaves no pending bubble", async () => {
    replies["session.prompt"] = () => new Promise(() => {});
    await open();
    await type("/cost");
    await enter();
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(1);
    await act(async () => emit({ type: "event", sessionId: OLD, seq: 1, part: { type: "session_state", id: "st", state: "running" } }));
    await act(async () => emit({ type: "event", sessionId: OLD, seq: 2, part: { type: "assistant_text", id: "a1", text: "Total cost: $0", streaming: false } }));
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(1);
    await act(async () => emit({ type: "event", sessionId: OLD, seq: 3, part: { type: "turn_result", id: "r1", durationMs: 1, usage: {}, isError: false } }));
    await act(async () => emit({ type: "event", sessionId: OLD, seq: 4, part: { type: "session_state", id: "st", state: "idle" } }));
    expect(visible('[data-testid="user-message"]')).toHaveLength(0);
  });

  it("rejected: the bubble goes and the text is back in the box", async () => {
    replies["session.prompt"] = () => Promise.reject(new Error("nope"));
    await open();
    await type("again");
    await enter();
    await act(async () => {});
    expect(visible('[data-testid="user-message"]')).toHaveLength(0);
    expect(box().value).toBe("again");
  });

  it("the same text sent twice shows two bubbles until both echoes arrive", async () => {
    replies["session.prompt"] = () => new Promise(() => {});
    await open();
    await type("same");
    await enter();
    await type("same");
    await enter();
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(2);
    await act(async () => emit({ type: "event", sessionId: OLD, seq: 1, part: { type: "user_text", id: "u1", text: "same", images: [] } }));
    expect(visible('[data-testid="user-message"]')).toHaveLength(2);
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(1);
    await act(async () => emit({ type: "event", sessionId: OLD, seq: 2, part: { type: "user_text", id: "u2", text: "same", images: [] } }));
    expect(visible('[data-testid="user-message"]')).toHaveLength(2);
    expect(visible('[data-testid="user-message"][data-pending]')).toHaveLength(0);
  });
});
