// @module-tag user-visible
// Ported from packages/web/src/tab-switch.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// Tab switch (GH-51): a tab shown again acts on the latest App state. (The render-count cases are React-only: dropped.)
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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

const A = "11111111-2222-3333-4444-555555555555";
const B = "66666666-7777-8888-9999-000000000000";
const item = (id: string, cwd: string): SessionListItem => ({ id, cwd, state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], title: id === A ? "Alpha" : "Beta", lastActivity: 0, archived: false, transcript: true });
const sessions = [item(A, "/p/a"), item(B, "/p/b")];
const sent: { type: string; sessionId?: string; cwd?: string }[] = [];
let emit: (e: unknown) => void = () => {};
vi.mock("@web/client.ts", async (orig) => ({
  ...(await orig<typeof import("@web/client.ts")>()),
  connect: (opts: { onEvents: (es: unknown[]) => void; onOpen?: () => void; onStatus?: (s: string) => void }) => {
    emit = (e) => opts.onEvents([e]);
    queueMicrotask(() => (opts.onStatus?.("connected"), opts.onOpen?.()));
    const reply = (m: { type: string; sessionId?: string }) =>
      m.type === "session.list"
        ? { sessions, projects: ["/p/a", "/p/b"] }
        : m.type === "session.subscribe"
          ? { logEpoch: "e1", session: sessions.find((s) => s.id === m.sessionId) }
          : m.type === "models.list"
            ? { models: [] }
            : m.type === "mcp.list"
              ? { servers: [] }
              : m.type === "fs.list"
                ? { entries: [] }
                : {};
    return { request: async (m: { type: string }) => (sent.push(m), reply(m)), onFsChanged: () => () => {}, onTerminal: () => () => {}, close() {} };
  },
}));
const { default: App } = await import("./app-root.svelte");

let el: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  localStorage.setItem("claude-ui.tabs", JSON.stringify([A, B]));
  location.hash = `#${A}`;
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  root.render(App, {}); await settle();
  await act(async () => {});
  // Visit B once, then back to A: both tabs mounted.
  await select(B);
  await select(A);
  sent.length = 0;
});
afterEach(() => (act(() => root.unmount()), el.remove(), localStorage.clear()));

const select = (id: string) => act(async () => el.querySelector<HTMLElement>(`[data-tab-id="${id}"] [role="tab"]`)!.click());
const shownPrompt = () => [...el.querySelectorAll<HTMLTextAreaElement>('textarea[aria-label="Prompt"]')].find((t) => !t.closest("[hidden], [style*='display: none']"))!;

it("a tab shown again without a re-render sends to its own session and opens dialogs on its own project", async () => {
  await select(B);
  const prompt = shownPrompt();
  const type = (text: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(prompt, text);
      prompt.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const enter = () => act(async () => void prompt.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
  await type("hello");
  await enter();
  expect(sent).toContainEqual(expect.objectContaining({ type: "session.prompt", sessionId: B, text: "hello" }));
  await type("/mcp");
  await enter();
  // The MCP dialog is a lazy chunk (GH-775): it asks for its list once loaded.
  await vi.waitFor(() => expect(sent).toContainEqual(expect.objectContaining({ type: "mcp.list", cwd: "/p/b" })), { timeout: 10_000 });
});

