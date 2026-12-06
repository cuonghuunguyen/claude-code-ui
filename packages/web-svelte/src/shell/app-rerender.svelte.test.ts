// @module-tag regression
// Ported from packages/web/src/app-rerender.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// GH-1131: a streamed event of one session must not re-render the session list or the file tree.
import { act, createRoot, h as hx, settle as settleDom } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";
import { setLocalePref } from "@web/i18n.ts";

Element.prototype.scrollIntoView ??= () => {};
window.matchMedia = ((query: string) => ({
  get matches() {
    const min = /min-width: (\d+)px/.exec(query);
    return min ? 1440 >= +min[1]! : false;
  },
  media: query,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
})) as never;

const counts = vi.hoisted(() => ({ sessionList: 0, fileTree: 0 }));
vi.mock("@/chrome/sidebar.svelte", async (orig) => {
  const m = await orig<typeof import("@/chrome/sidebar.svelte")>();
  return { ...m, SessionList: (p: Parameters<typeof m.SessionList>[0]) => (counts.sessionList++, hx(m.SessionList /* TODO(codemod): React component */, { ...p })) };
});
vi.mock("@/files/file-tree.svelte", async (orig) => {
  const m = await orig<typeof import("@/files/file-tree.svelte")>();
  return { ...m, FileTree: (p: Parameters<typeof m.FileTree>[0]) => (counts.fileTree++, hx(m.FileTree /* TODO(codemod): React component */, { ...p })) };
});
vi.mock("@xterm/xterm", () => ({ Terminal: class { options = {}; cols = 80; rows = 24; loadAddon() {} open() {} focus() {} write() {} reset() {} onData() {} onResize() {} onSelectionChange() {} onScroll() {} attachCustomKeyEventHandler() {} dispose() {} } }));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { fit() {} } }));

const ID = "11111111-2222-3333-4444-555555555555";
const mk = (i: number, project: number): SessionListItem => ({
  id: i === 0 ? ID : `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  cwd: `/p/proj${project}`,
  state: i === 0 ? "running" : "idle",
  model: "default",
  permissionMode: "default",
  effort: "default",
  permissionModes: ["default"],
  title: `Session ${i}`,
  lastActivity: 1_000 - i,
  archived: false,
  transcript: true,
});
const sessions = Array.from({ length: 50 }, (_, i) => mk(i, i % 3));
const replies: Record<string, unknown> = {
  "session.list": { sessions, projects: ["/p/proj0", "/p/proj1", "/p/proj2"] },
  "session.subscribe": { logEpoch: "e1", session: sessions[0] },
  "models.list": { models: [] },
  "fs.list": { entries: [] },
  "fs.search": { paths: [] },
};
let emit: (e: unknown) => void = () => {};
vi.mock("@web/client.ts", async (orig) => ({
  ...(await orig<typeof import("@web/client.ts")>()),
  connect: (opts: { onEvents: (es: unknown[]) => void; onOpen?: () => void; onStatus?: (s: string) => void }) => {
    emit = (e) => opts.onEvents([e]);
    queueMicrotask(() => (opts.onStatus?.("connected"), opts.onOpen?.()));
    return { request: async (m: { type: string }) => replies[m.type] ?? {}, search: async () => ({}), onFsChanged: () => () => {}, onTerminal: () => () => {}, close() {} };
  },
}));
const { default: App } = await import("./app-root.svelte");

// The Files panel is a lazy chunk: load it first, so the tree is mounted (and counted) in every run.
beforeAll(() => import("@/files/files-panel.svelte"), 60_000);

let el: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const settle = (ms = 80) => act(async () => new Promise((r) => setTimeout(r, ms)));
beforeEach(async () => {
  location.hash = `#${ID}`;
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  root.render(App, {}); await settleDom();
  await settle(300);
});
afterEach(() => (setLocalePref("system"), act(() => root.unmount()), el.remove(), window.dispatchEvent(new Event("pagehide")), localStorage.clear(), sessionStorage.clear()));

it("a streamed event of one session re-renders neither the session list nor the file tree", async () => {
  expect(el.querySelectorAll('[data-testid="session-item"]').length).toBeGreaterThan(10);
  expect(counts.fileTree).toBeGreaterThan(0); // mounted
  counts.sessionList = counts.fileTree = 0;
  for (let i = 1; i <= 20; i++) { await emit({ type: "event", sessionId: ID, seq: i, part: { type: "assistant_text", id: "a1", text: `streamed ${i}`, streaming: false } }); await settleDom(); }
  expect(el.textContent).toContain("streamed 20");
  expect(counts).toEqual({ sessionList: 0, fileTree: 0 });
});

it("a state change of one session re-renders the session list once", async () => {
  const row = () => el.querySelector(`[data-session-id="${ID}"]`)!;
  await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "session_state", id: "s1", state: "running" } }); await settleDom();
  expect(row().getAttribute("data-state")).toBe("running");
  counts.sessionList = 0;
  await emit({ type: "event", sessionId: ID, seq: 2, part: { type: "session_state", id: "s2", state: "idle" } }); await settleDom();
  expect(row().getAttribute("data-state")).toBe("idle");
  expect(counts.sessionList).toBe(1);
});

// The sidebar and the file tree are compiled (opt-in, react-compiler.ts): their texts come from helpers that read the module language, so a language change must still reach them.
it("a language change reaches the compiled session list and file tree", async () => {
  const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const dayHeaders = () => [...el.querySelectorAll('[data-testid="day-header"]')].map((h) => h.textContent);
  const sessionDays = dayHeaders();
  expect(q("session-search")).toBeInstanceOf(HTMLInputElement);
  expect((q("session-search") as HTMLInputElement).placeholder).toBe("Search sessions");
  expect((q("tree-filter") as HTMLInputElement).placeholder).toBe("Filter files");
  await setLocalePref("vi"); await settleDom();
  await settle(100);
  expect((q("session-search") as HTMLInputElement).placeholder).toBe("Tìm phiên");
  expect((q("tree-filter") as HTMLInputElement).placeholder).not.toBe("Filter files");
  if (sessionDays.length) expect(dayHeaders()).not.toEqual(sessionDays);
});
