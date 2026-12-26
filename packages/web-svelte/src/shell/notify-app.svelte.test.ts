// @module-tag user-visible
// Ported from packages/web/src/notify-app.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// In-app notifications in App (GH-158): live events of sessions this page does not show make cards; the gate, the settle, the hand-offs.
import { act, createRoot, settle as settleDom } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Part, SessionListItem } from "@claude-ui/protocol";

Element.prototype.scrollIntoView ??= () => {};
let width = 1440;
window.matchMedia = ((query: string) => ({
  matches: /min-width: (\d+)px/.test(query) ? width >= +/min-width: (\d+)px/.exec(query)![1]! : false,
  media: query,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
})) as never;

const A = "11111111-2222-3333-4444-555555555555";
const B = "22222222-2222-3333-4444-555555555555";
const mk = (id: string, title: string): SessionListItem => ({ id, cwd: "/p/demo", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], title, lastActivity: 0, archived: false, transcript: true });
const sessions = [mk(A, "Shown one"), mk(B, "Fix login redirect")];
let subscribeSeq = 0;
const replies: Record<string, unknown> = {
  "session.list": { sessions, projects: ["/p/demo"] },
  "models.list": { models: [] },
  "fs.list": { entries: [] },
  "fs.search": { paths: [] },
  "terminal.list": { terminals: [] },
};
vi.mock("@xterm/xterm", () => ({ Terminal: class { options = {}; cols = 80; rows = 24; loadAddon() {} open() {} focus() {} write() {} reset() {} onData() {} onResize() {} onSelectionChange() {} onScroll() {} attachCustomKeyEventHandler() {} dispose() {} } }));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { fit() {} } }));
let emit: (e: unknown) => void = () => {};
let changed: () => void = () => {};
const sent: { type: string; [k: string]: unknown }[] = [];
vi.mock("@web/client.ts", async (orig) => ({
  ...(await orig<typeof import("@web/client.ts")>()),
  connect: (opts: { onEvents: (es: unknown[]) => void; onSettingsChanged?: (m: unknown) => void; onSessionsChanged?: (m: object) => void; onOpen?: () => void; onStatus?: (s: string) => void }) => {
    emit = (e) => opts.onEvents([e]);
    changed = () => opts.onSessionsChanged!({});
    queueMicrotask(() => (opts.onStatus?.("connected"), opts.onOpen?.()));
    return {
      request: async (m: { type: string; sessionId?: string }) => {
        sent.push(m);
        if (m.type === "session.subscribe") return { logEpoch: "e1", seq: subscribeSeq, session: sessions.find((s) => s.id === m.sessionId) };
        return replies[m.type] ?? {};
      },
      onFsChanged: () => () => {},
      onTerminal: () => () => {},
      close() {},
    };
  },
}));
const { default: App } = await import("./app-root.svelte");

let el: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let seq = 100;
const live = (sessionId: string, part: Part) => act(async () => emit({ type: "event", sessionId, seq: ++seq, part }));
const perm = (id: string, over: Record<string, unknown> = {}): Part => ({ type: "permission_request", id, requestId: id, toolUseId: `tu-${id}`, tool: "Read", input: { file_path: "/p/demo/src/a.ts" }, suggestions: [], settled: false, at: Date.now(), ...over }) as Part;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const cards = () => [...el.querySelectorAll<HTMLElement>('[data-testid="notification"]')];
const status = () => el.querySelector('[data-testid="attention-status"]')!.textContent;

async function mount(hash: string, setup?: () => void) {
  location.hash = hash;
  setup?.();
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  root.render(App, {}); await settleDom();
  await act(async () => {});
  await settle();
}
beforeEach(() => {
  width = 1440;
  seq = 100;
  subscribeSeq = 0;
  sent.length = 0;
  localStorage.clear();
  document.hasFocus = () => true;
});
afterEach(() => (act(() => root.unmount()), el.remove()));

it("a live request of a session this page does not show makes a card, announced once in the status region with the count; answering it sends permission.respond", async () => {
  await mount(`#${A}`);
  await live(B, perm("r1", { tier: "low" }));
  await settle();
  expect(cards()).toHaveLength(1);
  expect(cards()[0]!.textContent).toContain("Fix login redirect");
  expect(cards()[0]!.textContent).toContain("Needs permission");
  expect(status()).toContain("Fix login redirect needs permission: Read");
  expect(status()).toContain("1 session needs input");
  [...cards()[0]!.querySelectorAll("button")].find((b) => b.textContent === "Allow once")!.click(); await settleDom();
  expect(sent.find((m) => m.type === "permission.respond")).toMatchObject({ requestId: "r1", decision: "allow" });
  // The settled event removes the card.
  await live(B, perm("r1", { settled: true, decision: "allow" }));
  expect(cards()).toHaveLength(0);
});

it("the shown session makes no card", async () => {
  await mount(`#${A}`);
  await live(A, perm("r1"));
  await settle();
  expect(cards()).toHaveLength(0);
});

it("on the Focus page there is no card: the queue shows the request", async () => {
  await mount("#focus");
  await live(B, perm("r1"));
  await settle();
  expect(cards()).toHaveLength(0);
});

it("in-app notifications off: no card", async () => {
  await mount(`#${A}`, () => localStorage.setItem("claude-ui.inAppNotifications", "off"));
  await live(B, perm("r1"));
  await settle();
  expect(cards()).toHaveLength(0);
});

it("a replayed request (seq up to the subscribe reply) makes no card", async () => {
  subscribeSeq = 500;
  await mount(`#${A}`);
  await emit({ type: "event", sessionId: B, seq: 3, part: perm("r1") }); await settleDom();
  await settle();
  expect(cards()).toHaveLength(0);
});

it("a page that is not focused makes no card", async () => {
  await mount(`#${A}`, () => (document.hasFocus = () => false));
  await live(B, perm("r1"));
  await settle();
  expect(cards()).toHaveLength(0);
});

it("Open in Focus opens the Focus page with the request selected and clears every card; Open session opens the session", async () => {
  await mount(`#${A}`);
  await live(B, perm("r1")); // no tier yet: Open in Focus and Open session
  await settle();
  [...cards()[0]!.querySelectorAll("button")].find((b) => b.textContent === "Open in Focus")!.click(); await settleDom();
  expect(location.hash).toBe("#focus");
  expect(cards()).toHaveLength(0);
});

it("Open session opens that session and removes its card", async () => {
  await mount(`#${A}`);
  await live(B, perm("r1"));
  await settle();
  [...cards()[0]!.querySelectorAll("button")].find((b) => b.textContent === "Open session")!.click(); await settleDom();
  expect(location.hash).toBe(`#${B}`);
  expect(cards()).toHaveLength(0);
});

it("a finished turn of another session shows a Finished card after 1.5 s with the last line; running again in between shows nothing", async () => {
  await mount(`#${A}`);
  const state = (s: string): Part => ({ type: "session_state", id: "st", state: s }) as Part;
  await live(B, state("running"));
  await live(B, { type: "assistant_text", id: "m", text: "Hello\nAll done here.", streaming: false });
  await live(B, state("idle"));
  await settle();
  expect(cards()).toHaveLength(0);
  await ((await new Promise((r) => setTimeout(r, 1600)))); await settleDom();
  expect(cards()).toHaveLength(1);
  expect(cards()[0]!.textContent).toContain("Finished");
  expect(cards()[0]!.textContent).toContain("All done here.");
});

it("Ctrl+Alt+N moves focus to the newest card", async () => {
  await mount(`#${A}`);
  await live(B, perm("r1"));
  await settle();
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "n", ctrlKey: true, altKey: true, bubbles: true, cancelable: true })); await settleDom();
  expect(cards()[0]!.contains(document.activeElement)).toBe(true);
});

it("Esc on a focused card dismisses it and does not stop the shown session's turn", async () => {
  await mount(`#${A}`);
  await live(A, { type: "session_state", id: "st", state: "running" } as Part);
  await live(B, perm("r1"));
  await settle();
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "n", ctrlKey: true, altKey: true, bubbles: true, cancelable: true })); await settleDom();
  sent.length = 0;
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); await settleDom();
  expect(cards()).toHaveLength(0);
  expect(sent.some((m) => m.type === "session.interrupt")).toBe(false);
});

it("push.focus carries the covered sessions while the page is focused and in-app is on, so push and desktop stay quiet for them (GH-158)", async () => {
  await mount(`#${A}`);
  const last = () => [...sent].reverse().find((m) => m.type === "push.focus");
  expect(last()).toMatchObject({ sessionId: A, covered: [A, B].sort() });
});

it("push.focus has no covered with in-app off or an unfocused page", async () => {
  await mount(`#${A}`, () => localStorage.setItem("claude-ui.inAppNotifications", "off"));
  expect([...sent].reverse().find((m) => m.type === "push.focus")).toEqual(expect.not.objectContaining({ covered: expect.anything() }));
  root.unmount(); await settleDom();
  el.remove();
  sent.length = 0;
  localStorage.clear();
  await mount(`#${A}`, () => (document.hasFocus = () => false));
  const m = sent.filter((x) => x.type === "push.focus").at(-1);
  expect(m).toBeDefined();
  expect(m).not.toHaveProperty("covered");
});

it("switching in-app off in Settings tells the daemon at once: push.focus without covered", async () => {
  await mount(`#${A}`);
  sent.length = 0;
  window.dispatchEvent(new CustomEvent("claude-ui:in-app", { detail: false })); await settleDom();
  const m = sent.filter((x) => x.type === "push.focus").at(-1);
  expect(m).toBeDefined();
  expect(m).not.toHaveProperty("covered");
});

it("a card that moves on to its session's next request puts focus on Open in Focus, not an answer button, and the status says the new request", async () => {
  await mount(`#${A}`);
  await live(B, perm("alpha", { tier: "low", input: { file_path: "/p/demo/src/alpha.ts" } }));
  await live(B, perm("beta", { tier: "low", input: { file_path: "/p/demo/src/beta.ts" } }));
  await settle();
  expect(cards()).toHaveLength(1);
  expect(cards()[0]!.getAttribute("data-request")).toBe("beta");
  expect(status()).toContain("beta.ts");
  [...cards()[0]!.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === "Allow once")!.focus(); await settleDom();
  // Another tab denies beta: the card shows alpha now.
  await live(B, perm("beta", { tier: "low", input: { file_path: "/p/demo/src/beta.ts" }, settled: true, decision: "deny" }));
  await settle();
  expect(cards()[0]!.getAttribute("data-request")).toBe("alpha");
  expect(document.activeElement?.textContent).toBe("Open in Focus");
  expect(cards()[0]!.contains(document.activeElement)).toBe(true);
  expect(status()).toContain("alpha.ts");
  expect(status()).not.toContain("beta.ts");
  sent.length = 0;
  (document.activeElement as HTMLElement).click(); await settleDom();
  expect(sent.some((m) => m.type === "permission.respond")).toBe(false);
});

it("GH-356 a session shown in the other split makes no card", async () => {
  localStorage.setItem("claude-ui.tabs", JSON.stringify([A, B]));
  localStorage.setItem("claude-ui.split", JSON.stringify({ dir: "row", ids: [A, B], at: 0, ratio: 0.5 }));
  await mount(`#${A}`);
  expect(el.querySelectorAll('[data-testid="split"]')).toHaveLength(2);
  await live(B, perm("r1"));
  await settle();
  expect(cards()).toHaveLength(0);
});

// GH-387: Settings › Orchestration › Notifications from workers.
const W = "33333333-2222-3333-4444-555555555555";
const orch = (workerNotifications: boolean) => ({ orchestration: { enabled: true, workerCap: 4, workerMode: "coordinator", workerNotifications, closeFinished: true } });
const withWorker = async (workerNotifications: boolean, run: () => Promise<void>) => {
  sessions.push({ ...mk(W, "Worker one"), coordinatorId: A } as SessionListItem);
  replies["settings.get"] = { settings: orch(workerNotifications) };
  try {
    await run();
  } finally {
    sessions.pop();
    delete replies["settings.get"];
  }
};
const idleTurn = async (id: string) => {
  const state = (st: string): Part => ({ type: "session_state", id: "st", state: st }) as Part;
  await live(id, state("running"));
  await live(id, { type: "assistant_text", id: "m", text: "All done here.", streaming: false });
  await live(id, state("idle"));
  await ((await new Promise((r) => setTimeout(r, 1600)))); await settleDom();
};

it("a session that leaves the list after its turn ended (deleted, or its engine turned off) is not announced as Untitled", { tags: ["regression"] }, async () => {
  await mount(`#${A}`);
  await idleTurn(B);
  expect(status()).toContain("Fix login redirect finished");
  replies["session.list"] = { sessions: [sessions[0]], projects: ["/p/demo"] };
  await act(() => changed());
  await settle();
  expect(cards()).toHaveLength(0);
  expect(status()).not.toContain("finished");
  replies["session.list"] = { sessions, projects: ["/p/demo"] };
});

it("Notifications from workers off: a worker's finished turn makes no card; its request (escalated) does (GH-387, GH-835)", async () => {
  await withWorker(false, async () => {
    await mount(`#${A}`);
    await idleTurn(W);
    expect(cards()).toHaveLength(0);
    await live(W, perm("r1"));
    await ((await new Promise((r) => setTimeout(r, 3300)))); await settleDom();
    expect(cards()).toHaveLength(0);
    await live(W, perm("r2", { escalated: true }));
    await settle();
    expect(cards()).toHaveLength(1);
    expect(cards()[0]!.textContent).toContain("Worker one");
    // A plain session still gets its card.
    await idleTurn(B);
    expect(cards().some((c) => c.textContent?.includes("Fix login redirect"))).toBe(true);
  });
}, 15000);
