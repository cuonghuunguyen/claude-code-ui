// @module-tag user-visible
// Ported from packages/web/src/opencode-app.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// OpenCode in App: model lists per folder side, refetch after a provider change, no Claude-only plan meter (GH-665).
import { act, createRoot, settle as settleDom } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CODEX_CAPABILITIES } from "../../../daemon/src/codex-engine.ts";
import { OPENCODE_CAPABILITIES } from "../../../daemon/src/opencode-engine.ts";
import { tabHash, NEW_TAB } from "@web/tabs.ts";
import { ALL_CAPABILITIES, type SessionListItem } from "@claude-ui/protocol";

Element.prototype.scrollIntoView ??= () => {};
window.matchMedia = ((query: string) => ({ matches: /min-width: (\d+)px/.test(query) ? 1440 >= +/min-width: (\d+)px/.exec(query)![1]! : false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as never;

const CLAUDE = "11111111-2222-3333-4444-555555555555";
const OC = "ses_0123456789abcdefghijklmnop";
const item = (id: string, engine: "claude" | "opencode"): SessionListItem => ({ id, cwd: "/p/demo", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], title: engine === "opencode" ? "OpenCode chat" : "Claude chat", lastActivity: 0, archived: false, transcript: true, engine, capabilities: engine === "opencode" ? OPENCODE_CAPABILITIES : ALL_CAPABILITIES });
const oc = (modes: string[]) => ({ engine: "opencode", capabilities: OPENCODE_CAPABILITIES, permissionModes: modes });
const claude = { engine: "claude", capabilities: ALL_CAPABILITIES, permissionModes: ["default"] };
let list: Record<string, unknown> = {};
let settings: Record<string, unknown> = {};
let opts: { onProvidersChanged?: (engine: "opencode") => void; onSettingsChanged?: (m: unknown) => void; onPlanUsage?: (u: unknown) => void; onCodexAccount?: (r: unknown) => void } = {};
/** Error messages the next `models.list` replies of an Engine other than Claude reject with, in order. */
const modelFailures: string[] = [];
const sent: { type: string; [k: string]: unknown }[] = [];
vi.mock("@xterm/xterm", () => ({ Terminal: class { options = {}; cols = 80; rows = 24; loadAddon() {} open() {} focus() {} write() {} reset() {} onData() {} onResize() {} onSelectionChange() {} onScroll() {} attachCustomKeyEventHandler() {} dispose() {} } }));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { fit() {} } }));
vi.mock("@web/client.ts", async (orig) => ({
  ...(await orig<typeof import("@web/client.ts")>()),
  connect: (o: typeof opts & { onOpen?: () => void; onStatus?: (s: string) => void }) => {
    opts = o;
    queueMicrotask(() => (o.onStatus?.("connected"), o.onOpen?.()));
    return {
      request: async (m: { type: string; sessionId?: string }) => {
        sent.push(m);
        if (m.type === "session.list") return list;
        if (m.type === "settings.get") return { settings };
        if (m.type === "fs.search") return { paths: [] };
        if (m.type === "mcp.list") return { servers: [] };
        if (m.type === "session.agents") return { agents: [] };
        if (m.type === "session.subscribe") return { logEpoch: "e1", seq: 0, session: (list.sessions as SessionListItem[]).find((s) => s.id === m.sessionId) };
        if (m.type === "models.list") {
          const failure = (m as { engine?: string }).engine ? modelFailures.shift() : undefined;
          if (failure) throw new Error(failure);
          return { models: [{ value: "default", displayName: "Default", description: "" }, ...((m as { engine?: string }).engine === "opencode" ? [{ value: "opencode/big-pickle", displayName: "Big Pickle", description: "", group: "OpenCode" }] : [])] };
        }
        return {};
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
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
async function mount(hash: string) {
  location.hash = hash;
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  root.render(App, {}); await settleDom();
  await act(async () => {});
  await settle();
}
const open = (title: string) => act(async () => (document.querySelector<HTMLElement>(`[title="${title}"]`) ?? [...el.querySelectorAll<HTMLElement>("*")].find((e) => e.children.length === 0 && e.textContent === title))!.click());
const modelRequests = () => sent.filter((m) => m.type === "models.list" && m.engine === "opencode");
beforeEach(() => {
  sent.length = 0;
  modelFailures.length = 0;
  localStorage.clear();
  document.hasFocus = () => true;
  settings = { orchestration: {}, labels: { projects: {}, sides: {} }, sessions: { engine: "claude" } };
  list = { sessions: [item(CLAUDE, "claude"), item(OC, "opencode")], projects: ["/p/demo"], engines: [claude, oc(["default"])] };
});
afterEach(() => (act(() => root.unmount()), el.remove()));

it("a new-session draft in a side folder asks that side for the OpenCode models, a local one asks the hub", async () => {
  settings = { ...settings, sessions: { engine: "opencode" } };
  list = { sessions: [], projects: ["/p/side"], engines: [claude, oc(["default"])], sideEngines: { "wsl:Ubuntu": [claude, oc(["default", "bypassPermissions"])] }, cwdSides: { "/p/side": "wsl:Ubuntu" }, sides: [{ id: "local", label: "Local", state: "ready" }, { id: "wsl:Ubuntu", label: "Ubuntu", state: "ready" }] };
  await mount(tabHash(NEW_TAB));
  expect(modelRequests()).toContainEqual({ type: "models.list", engine: "opencode", cwd: "/p/side" });

  // The provider set changed: every OpenCode list is asked again, also the side's.
  const before = modelRequests().length;
  await opts.onProvidersChanged!("opencode"); await settleDom();
  await settle();
  expect(modelRequests().length).toBe(before + 1);
});

it("an OpenCode session asks for its models once and again after a provider change; it has no plan meter, a Claude session has", async () => {
  await mount("");
  await open("OpenCode chat");
  await settle();
  expect(modelRequests()).toEqual([{ type: "models.list", engine: "opencode", cwd: "/p/demo" }]);
  await opts.onPlanUsage!({ plan: "pro", windows: [{ kind: "session", label: "Session", percent: 10, active: true }], status: "allowed" }); await settleDom();
  expect(el.querySelector('[data-testid="plan-meter"]')).toBeNull();
  await opts.onProvidersChanged!("opencode"); await settleDom();
  await settle();
  expect(modelRequests()).toHaveLength(2);
  root.unmount(); await settleDom();
  el.remove();
  await mount("");
  await open("Claude chat");
  await settle();
  await opts.onPlanUsage!({ plan: "pro", windows: [{ kind: "session", label: "Session", percent: 10, active: true }], status: "allowed" }); await settleDom();
  expect(el.querySelector('[data-testid="plan-meter"]')).not.toBeNull();
});

// A click on the trigger toggles the popup: it opens it only when it is closed.
const pickerOpen = async () => {
  // The picker of the shown session: a visited tab stays mounted, hidden.
  const trigger = [...document.querySelectorAll<HTMLElement>('[data-testid="session-model"]')].find((e) => !e.closest(".hidden, [hidden], [style*='display: none']"))!;
  if (trigger.getAttribute("aria-expanded") !== "true") trigger.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await settleDom();
  await settle();
};

it("a failed OpenCode model list shows the error and Retry in the model picker; Retry asks again and shows the list (GH-679)", async () => {
  modelFailures.push("models_failed: OpenCode GET /config/providers answered 499");
  await mount("");
  await open("OpenCode chat");
  await settle();
  await pickerOpen();
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("Models could not be loaded");
  expect(modelRequests()).toHaveLength(1);
  document.querySelector<HTMLElement>('[data-testid="models-retry"]')!.click(); await settleDom();
  await settle();
  expect(modelRequests()).toHaveLength(2);
  await pickerOpen();
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(document.body.textContent).toContain("Big Pickle");
  expect(document.body.textContent).toContain("OpenCode");
});

it("a failed Codex model list shows the error and Retry, without Connect; another codex.path and another login ask again", async () => {
  const codex = "00000000-0000-7000-8000-000000000001";
  const at = (path: string) => ({ ...settings, codex: { path } });
  settings = at("/bad/codex");
  list = { sessions: [{ ...item(CLAUDE, "claude"), id: codex, engine: "codex", title: "Codex chat", capabilities: CODEX_CAPABILITIES }], projects: ["/p/demo"], engines: [claude, { engine: "codex", capabilities: CODEX_CAPABILITIES, permissionModes: ["default"] }] };
  modelFailures.push("codex_missing: no codex", "codex_missing: still none");
  const requests = () => sent.filter((m) => m.type === "models.list" && m.engine === "codex");
  await mount("");
  await open("Codex chat");
  await settle();
  await pickerOpen();
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("no codex");
  expect(document.querySelector('[data-testid="models-connect"]')).toBeNull();
  document.querySelector<HTMLElement>('[data-testid="models-retry"]')!.click(); await settleDom();
  await settle();
  expect(requests()).toHaveLength(2);
  await act(() => opts.onSettingsChanged!({ settings: at("/bad/codex") }));
  await settle();
  expect(requests()).toHaveLength(2);
  await act(() => opts.onSettingsChanged!({ settings: at("/good/codex") }));
  await settle();
  expect(requests()).toHaveLength(3);
  expect(document.querySelector('[data-testid="models-retry"]')).toBeNull();
  // Another login can have other models; a stopped Codex and a repeated state say nothing about it.
  for (const [state, n] of [["signedOut", 4], ["signedOut", 4], ["stopped", 4], ["chatgpt", 5]] as const) {
    await act(() => opts.onCodexAccount!({ account: { state } }));
    await settle();
    expect(requests(), state).toHaveLength(n);
  }
});

it("the palette of a Codex session has MCP servers and no Plugins, and a search there starts no MCP server", async () => {
  const codex = "00000000-0000-7000-8000-000000000001";
  list = { ...list, sessions: [item(CLAUDE, "claude"), { ...item(CLAUDE, "claude"), id: codex, engine: "codex", title: "Codex chat", capabilities: CODEX_CAPABILITIES }] };
  const rows = async (query: string) => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "k", code: "KeyK", ctrlKey: true, bubbles: true })); await settleDom();
    const input = document.querySelector<HTMLInputElement>('[data-testid="palette"] input')!;
    input.value = query;
    input.dispatchEvent(new Event("input", { bubbles: true })); await settleDom();
    await settle();
    const text = document.querySelector('[data-testid="palette"]')!.textContent!;
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settleDom();
    return text;
  };
  await mount("");
  await open("Codex chat");
  await settle();
  expect(await rows("MCP servers")).toContain("MCP servers");
  expect(await rows("plugins")).not.toContain("Manage plugins");
  expect(sent.filter((m) => m.type === "mcp.list")).toEqual([]);
  await open("Claude chat");
  await settle();
  expect(await rows("plugins")).toContain("Manage plugins");
  expect(sent.filter((m) => m.type === "mcp.list")).not.toEqual([]);
});

it("the OpenCode model picker links to Settings › OpenCode; a Claude session's picker has no link (GH-679)", async () => {
  await mount("");
  await open("OpenCode chat");
  await settle();
  await pickerOpen();
  const connect = document.querySelector<HTMLElement>('[data-testid="models-connect"]')!;
  expect(connect.textContent).toContain("Connect a provider");
  connect.click(); await settleDom();
  // Settings is a lazy chunk (GH-775).
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull(), { timeout: 10_000 });
  expect(document.querySelector('[data-testid="session-model"]')!.getAttribute("aria-expanded")).toBe("false");
  root.unmount(); await settleDom();
  el.remove();
  document.body.innerHTML = "";
  await mount("");
  await open("Claude chat");
  await settle();
  await pickerOpen();
  expect(document.querySelector('[data-testid="models-connect"]')).toBeNull();
});

const slash = async (text: string) => {
  const box = el.querySelector<HTMLTextAreaElement>('textarea[aria-label="Prompt"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, text);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
};
const rows = () => [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent ?? "");
it("/fork in a Codex session lists its prompts and forks before the picked one, without the other OpenCode rows", async () => {
  const CX = "01a2ae61-37c6-7953-82d1-000000000001";
  list = { ...list, sessions: [{ ...item(CX, "opencode"), engine: "codex", capabilities: CODEX_CAPABILITIES, title: "Codex chat" }, item(CLAUDE, "claude")] };
  await mount(tabHash(CX));
  await act(async () => (opts as { onEvents?: (es: unknown[]) => void }).onEvents!([{ type: "event", sessionId: CX, seq: 1, part: { type: "user_text", id: "u1", text: "make it blue", images: [] } }]));
  await settle();
  await slash("/");
  expect(rows().filter((r) => /^\/(fork|models|undo|share|timeline)/.test(r))).toEqual([expect.stringMatching(/^\/fork/)]);
  await slash("/fork");
  await act(async () => void el.querySelector('textarea[aria-label="Prompt"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  await settle();
  await act(async () => [...document.querySelectorAll<HTMLElement>('[data-testid="palette"] [role="option"]')].find((o) => o.textContent?.includes("make it blue"))!.click());
  expect(sent.find((m) => m.type === "session.fork")).toEqual({ type: "session.fork", sessionId: CX, messageId: "u1" });
});

it("a Claude session has no /fork", async () => {
  await mount(tabHash(CLAUDE));
  await slash("/");
  expect(rows().some((r) => r.startsWith("/mcp"))).toBe(true);
  expect(rows().some((r) => r.startsWith("/fork"))).toBe(false);
});
