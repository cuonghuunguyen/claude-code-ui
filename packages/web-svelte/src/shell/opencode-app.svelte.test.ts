// @module-tag user-visible
// Ported from packages/web/src/opencode-app.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// OpenCode in App: model lists per folder side, refetch after a provider change, no Claude-only plan meter (GH-665).
import { act, createRoot, settle as settleDom } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CODEX_CAPABILITIES } from "../../../daemon/src/codex-engine.ts";
import { OPENCODE_CAPABILITIES } from "../../../daemon/src/opencode-engine.ts";
import { CLAUDE_APP_COMMANDS } from "../../../daemon/src/app-command-tables.ts";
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
let opts: { onProvidersChanged?: (engine: "opencode") => void; onSettingsChanged?: (m: unknown) => void; onPlanUsage?: (u: unknown) => void; onCodexAccount?: (r: unknown) => void; onSessionsChanged?: (m: object) => void } = {};
/** The daemon refuses to open a session with this error. */
let closed: Error | undefined;
/** Request types the daemon refuses with this error. */
let refuses: { types: string[]; error: Error } | undefined;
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
        if (refuses?.types.includes(m.type)) throw refuses.error;
        if (m.type === "session.list") return list;
        if (m.type === "settings.get") return { settings };
        if (m.type === "fs.search") return { paths: [] };
        if (m.type === "mcp.list") return { servers: [] };
        if (m.type === "session.agents") return { agents: [] };
        if (m.type === "engineConfig.get") return { keys: [] };
        if (m.type === "memory.list") return { files: [{ path: "/home/u/.claude/CLAUDE.md", scope: "user" }] };
        if (m.type === "session.fork") return { session: { ...(list.sessions as SessionListItem[])[0], id: "99999999-2222-3333-4444-555555555555" } };
        if (m.type === "session.subscribe" && closed) throw closed;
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
  closed = refuses = undefined;
  localStorage.clear();
  document.hasFocus = () => true;
  settings = { orchestration: {}, claude: {}, labels: { projects: {}, sides: {} }, sessions: { engine: "claude" } };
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

it("the tab of a Codex session stays over a page load while Codex is off; one of a deleted session goes", async () => {
  const codex = "00000000-0000-7000-8000-000000000001";
  const tabs = () => [...el.querySelectorAll<HTMLElement>('[data-testid="tab"]')].map((t) => t.dataset.tabId);
  const stored = JSON.stringify([CLAUDE, codex, "99999999-2222-3333-4444-555555555555"]);
  localStorage.setItem("claude-ui.tabs", stored);
  await mount(tabHash(CLAUDE));
  expect(tabs()).toEqual([CLAUDE, codex]);
  root.unmount(); await settleDom();
  el.remove();
  // With Codex on, the list says all: this session is gone.
  list = { ...list, engines: [claude, oc(["default"]), { engine: "codex", capabilities: CODEX_CAPABILITIES, permissionModes: ["default"] }] };
  localStorage.setItem("claude-ui.tabs", stored);
  await mount(tabHash(CLAUDE));
  expect(tabs()).toEqual([CLAUDE]);
});

it("a Codex session opened while Codex is off says so in its place, keeps its title, and opens by itself when Codex is on", async () => {
  const codex = "00000000-0000-7000-8000-000000000001";
  const on = { sessions: [{ ...item(CLAUDE, "claude"), id: codex, engine: "codex", title: "Codex chat", capabilities: CODEX_CAPABILITIES }], projects: ["/p/demo"], engines: [claude, { engine: "codex", capabilities: CODEX_CAPABILITIES, permissionModes: ["default"] }] };
  const off = { ...on, sessions: [], engines: [claude] };
  const turn = async (next: object) => {
    list = next as typeof list;
    await act(() => opts.onSessionsChanged!({}));
    await settle();
  };
  const empty = () => el.querySelector('[data-testid="main-empty"]')?.textContent;
  const title = () => el.querySelector(`[data-tab-id="${codex}"]`)?.textContent;
  localStorage.setItem("claude-ui.tabs", JSON.stringify([codex]));
  closed = Object.assign(new Error("Codex is turned off in Settings › Engines."), { code: "engine_off" });
  list = off;
  await mount(tabHash(codex));
  expect(empty()).toContain("Codex is off");
  closed = undefined;
  await turn(on);
  expect(empty()).toBeUndefined();
  expect(el.querySelector('[data-testid="prompt-box"]')).not.toBeNull();
  expect(el.textContent).not.toContain("Codex is turned off");
  await turn(off);
  expect(title()).toContain("Codex chat");
});

it("a loaded tab of a Codex session stays while Codex is off, also in a worktree; it says so, sends nothing and keeps the text, and goes on when Codex is on", async () => {
  const [codex, inTree] = ["00000000-0000-7000-8000-000000000001", "00000000-0000-7000-8000-000000000002"];
  const row = (id: string, title: string, cwd = "/p/demo") => ({ ...item(CLAUDE, "claude"), id, cwd, engine: "codex", title, capabilities: CODEX_CAPABILITIES });
  const engine = { engine: "codex", capabilities: CODEX_CAPABILITIES, permissionModes: ["default"] };
  const on = { sessions: [row(codex, "Codex chat"), row(inTree, "In a worktree", "/p/demo/.claude/worktrees/feat"), item(CLAUDE, "claude")], projects: ["/p/demo"], engines: [claude, engine] };
  const turn = async (next: object) => {
    list = next as typeof list;
    await act(() => opts.onSessionsChanged!({}));
    await settle();
  };
  const tabs = () => [...el.querySelectorAll<HTMLElement>('[data-testid="tab"]')].map((t) => t.dataset.tabId);
  const box = () => el.querySelector<HTMLTextAreaElement>(`[data-session-id="${codex}"] textarea`)!;
  const type = async (text: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box(), text);
      box().dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle();
  };
  const enter = async () => (await act(async () => void box().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))), await settle());
  const prompts = () => sent.filter((m) => /^session\.(prompt|enqueue|bash)$|^aside/.test(m.type));
  localStorage.setItem("claude-ui.tabs", JSON.stringify([codex, inTree]));
  list = on;
  await mount(tabHash(codex));
  await type("not lost");

  await turn({ ...on, sessions: [item(CLAUDE, "claude")], engines: [claude] });
  expect(tabs()).toEqual([codex, inTree]);
  expect(el.textContent).toContain("Codex is off. Turn it on in Settings › Engines");
  await enter();
  expect(box().value).toBe("not lost");
  const key = (k: string) => act(async () => void box().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));
  await type("/btw why?");
  await enter();
  expect(box().value).toBe("/btw why?");
  // Bash mode: `!` in an empty box, Backspace leaves it.
  await type("");
  await key("!");
  await type("ls");
  await enter();
  expect(box().value).toBe("ls");
  expect(prompts()).toEqual([]);
  await type("");
  await key("Backspace");
  await type("not lost");

  await turn(on);
  expect(el.textContent).not.toContain("Codex is off.");
  expect(box().value).toBe("not lost");
  await enter();
  expect(prompts()).toMatchObject([{ type: "session.prompt", sessionId: codex, text: "not lost" }]);
});

it("a Codex session of another computer with Codex on is not called off while Codex is off here", async () => {
  const codex = "00000000-0000-7000-8000-000000000001";
  const engine = { engine: "codex", capabilities: CODEX_CAPABILITIES, permissionModes: ["default"] };
  localStorage.setItem("claude-ui.tabs", JSON.stringify([codex]));
  list = { sessions: [{ ...item(CLAUDE, "claude"), id: codex, cwd: "/p/side", engine: "codex", title: "Codex chat", capabilities: CODEX_CAPABILITIES }], projects: ["/p/side"], engines: [claude], sideEngines: { "ssh:box": [claude, engine] }, cwdSides: { "/p/side": "ssh:box" }, sides: [{ id: "local", label: "Local", state: "ready" }, { id: "ssh:box", label: "Box", state: "ready" }] };
  await mount(tabHash(codex));
  expect(el.querySelector('textarea[aria-label="Prompt"]')).not.toBeNull();
  expect(el.textContent).not.toContain("Codex is off");
  root.unmount(); await settleDom();
  el.remove();
  // It cannot be opened: the reason is shown, not hidden behind another one.
  closed = Object.assign(new Error("Box is not ready"), { code: "side_not_ready" });
  await mount(tabHash(codex));
  expect(document.body.textContent).toContain("Box is not ready");
  expect(el.textContent).not.toContain("Codex is off");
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
  // Turned on in Settings.
  modelFailures.push("models_failed: off");
  await act(() => opts.onSettingsChanged!({ settings: { ...settings, codex: { path: "/good/codex", enabled: false } } }));
  await settle();
  await act(() => opts.onSettingsChanged!({ settings: { ...settings, codex: { path: "/good/codex", enabled: true } } }));
  await settle();
  expect(requests()).toHaveLength(5);
  // Another login can have other models; a stopped Codex and a repeated state say nothing about it.
  for (const [state, n] of [["signedOut", 6], ["signedOut", 6], ["stopped", 6], ["chatgpt", 7]] as const) {
    await act(() => opts.onCodexAccount!({ account: { state } }));
    await settle();
    expect(requests(), state).toHaveLength(n);
  }
});

it("the palette of a Codex session has MCP servers and Plugins, and a search there starts no MCP server", async () => {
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
  expect(await rows("plugins")).toContain("Manage plugins");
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
  expect(rows().filter((r) => /^\/(fork|models|undo|share)/.test(r))).toEqual([expect.stringMatching(/^\/fork/)]);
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

it("while Codex is off the settings of its session cannot be changed; the reason of a refused delete, with the name of the session, goes when Codex is on again", async () => {
  const codex = "00000000-0000-7000-8000-000000000001";
  const row = { ...item(CLAUDE, "claude"), id: codex, engine: "codex", title: "Codex chat", permissionModes: ["default", "plan"], capabilities: CODEX_CAPABILITIES };
  const on = { sessions: [row, item(CLAUDE, "claude")], projects: ["/p/demo"], engines: [claude, { engine: "codex", capabilities: CODEX_CAPABILITIES, permissionModes: ["default", "plan"] }] };
  const turn = async (next: object) => {
    list = next as typeof list;
    await act(() => opts.onSessionsChanged!({}));
    await settle();
  };
  const settings = () => ["mode-select", "session-model"].map((id) => el.querySelector<HTMLButtonElement>(`[data-session-id="${codex}"] [data-testid="${id}"]`)!.disabled);
  const button = (label: string, role = "button") => [...document.querySelectorAll<HTMLElement>(role)].filter((b) => b.textContent?.trim() === label).at(-1)!;
  const OFF = "Codex is turned off in Settings › Engines.";
  localStorage.setItem("claude-ui.tabs", JSON.stringify([codex]));
  list = on;
  await mount(tabHash(codex));
  expect(settings()).toEqual([false, false]);
  await turn({ ...on, sessions: [item(CLAUDE, "claude")], engines: [claude] });
  expect(settings()).toEqual([true, true]);
  await act(async () => void el.querySelector(`[data-session-id="${codex}"] textarea`)!.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true })));
  expect(sent.filter((m) => m.type.startsWith("session.set"))).toEqual([]);

  refuses = { types: ["session.delete"], error: Object.assign(new Error(OFF), { code: "engine_off" }) };
  await act(async () => void el.querySelector(`[data-tab-id="${codex}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })));
  await settle();
  await act(async () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.startsWith("Delete"))!.click());
  await settle();
  expect(document.querySelector('[role="alertdialog"]')!.textContent).toContain("Codex chat");
  await act(async () => button("Delete").click());
  await settle();
  expect(el.textContent).toContain(OFF);
  await turn(on);
  expect(el.textContent).not.toContain(OFF);
  expect(settings()).toEqual([false, false]);
});

it("the message that a computer is not running goes when it is ready again, not when another one is", async () => {
  const text = "SSH: devbox is not running. Open it in the project picker to start it.";
  const at = (state: string) => ({ ...list, cwdSides: { "/p/demo": "ssh:devbox" }, sides: [{ id: "local", label: "Local", state: "ready" }, { id: "ssh:other", label: "SSH: other", state: "ready" }, { id: "ssh:devbox", label: "SSH: devbox", state }] });
  const turn = async (state: string) => {
    list = at(state);
    await act(() => opts.onSessionsChanged!({}));
    await settle();
  };
  list = at("reconnecting");
  closed = Object.assign(new Error(text), { code: "side_not_ready" });
  await mount(tabHash(CLAUDE));
  expect(el.textContent).toContain(text);
  await turn("reconnecting");
  expect(el.textContent).toContain(text);
  closed = undefined;
  await turn("ready");
  expect(el.textContent).not.toContain(text);
});

it("Claude /fork forks the whole session into a new tab; /config opens Settings at Claude Code's own settings", async () => {
  const capabilities = { ...ALL_CAPABILITIES, appCommands: CLAUDE_APP_COMMANDS, forkSession: true, forkAt: false };
  list = { ...list, sessions: [{ ...item(CLAUDE, "claude"), capabilities }] };
  await mount(tabHash(CLAUDE));
  await act(async () => (opts as { onEvents?: (es: unknown[]) => void }).onEvents!([{ type: "event", sessionId: CLAUDE, seq: 1, part: { type: "user_text", id: "u1", text: "make it blue", images: [] } }]));
  await settle();
  const enter = async (text: string) => {
    await slash(text);
    await act(async () => void el.querySelector('textarea[aria-label="Prompt"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await settle();
  };
  await enter("/config");
  await vi.waitFor(() => expect(document.activeElement?.textContent).toBe("Claude Code settings"), { timeout: 10_000 });
  root.unmount(); await settleDom();
  el.remove();
  document.body.innerHTML = "";
  await mount(tabHash(CLAUDE));
  await act(async () => (opts as { onEvents?: (es: unknown[]) => void }).onEvents!([{ type: "event", sessionId: CLAUDE, seq: 1, part: { type: "user_text", id: "u1", text: "make it blue", images: [] } }]));
  await settle();
  await enter("/fork");
  expect(sent.find((m) => m.type === "session.fork")).toEqual({ type: "session.fork", sessionId: CLAUDE });
});

it("the palette lists a session's slash commands only while they can run, and Fork session forks it (GH-1476)", async () => {
  const capabilities = { ...ALL_CAPABILITIES, appCommands: CLAUDE_APP_COMMANDS, forkSession: true, forkAt: false };
  list = { ...list, sessions: [{ ...item(CLAUDE, "claude"), capabilities }] };
  await mount(tabHash(CLAUDE));
  const openPalette = async () => {
    await act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", code: "KeyK", ctrlKey: true, bubbles: true })));
    await settle();
  };
  const row = (title: string) => [...document.querySelectorAll<HTMLElement>('[data-testid="palette"] [role="option"]')].find((o) => o.textContent?.trim().startsWith(title));
  await openPalette();
  for (const t of ["Status", "Instruction files", "Show thinking", "Usage"]) expect.soft(!!row(t), t).toBe(t !== "Usage");
  for (const t of ["Fork session", "Export transcript"]) expect.soft(row(t), t).toBeUndefined();
  await act(async () => void document.querySelector('[data-testid="palette-input"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  await settle();
  await act(async () => (opts as { onEvents?: (es: unknown[]) => void }).onEvents!([{ type: "event", sessionId: CLAUDE, seq: 1, part: { type: "user_text", id: "u1", text: "make it blue", images: [] } }]));
  await settle();
  await openPalette();
  for (const t of ["Fork session", "Export transcript", "Status", "Instruction files", "Show thinking", "Rename session", "Quick compact"]) expect.soft(row(t), t).toBeDefined();
  await act(async () => row("Fork session")!.click());
  await settle();
  expect(sent.find((m) => m.type === "session.fork")).toEqual({ type: "session.fork", sessionId: CLAUDE });
});

it("the palette's Usage row of an Engine without a plan meter shows only while the context meter is there (GH-1476)", { tags: ["regression"] }, async () => {
  await mount(tabHash(OC));
  const event = async (seq: number, part: object) => {
    await act(async () => (opts as { onEvents?: (es: unknown[]) => void }).onEvents!([{ type: "event", sessionId: OC, seq, part }]));
    await settle();
  };
  const press = async (target: EventTarget, init: KeyboardEventInit) => {
    await act(async () => void target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init })));
    await settle();
  };
  const openPalette = () => press(window, { key: "k", code: "KeyK", ctrlKey: true });
  const usageRow = () => [...document.querySelectorAll<HTMLElement>('[data-testid="palette"] [role="option"]')].find((o) => o.textContent?.trim().startsWith("Usage"));
  await event(1, { type: "user_text", id: "u1", text: "x", images: [] });
  await event(2, { type: "context_usage", id: "context_usage", usage: { totalTokens: 5000, maxTokens: 100000, percentage: 5, categories: [] } });
  await openPalette();
  expect(usageRow()).toBeDefined();
  await press(document.querySelector('[data-testid="palette-input"]')!, { key: "Escape" });
  await event(3, { type: "session_state", id: "st", state: "needs_input" });
  await event(4, { type: "permission_request", id: "perm1", requestId: "r1", toolUseId: "t1", tool: "Bash", input: { command: "ls" }, suggestions: [], settled: false });
  await openPalette();
  expect(usageRow()).toBeUndefined();
});

it("/memory of a session of another computer opens no file of this one and says so", async () => {
  const capabilities = { ...ALL_CAPABILITIES, appCommands: CLAUDE_APP_COMMANDS };
  list = { sessions: [{ ...item(CLAUDE, "claude"), cwd: "/p/side", capabilities }], projects: ["/p/side"], engines: [claude], sideEngines: { "ssh:box": [claude] }, cwdSides: { "/p/side": "ssh:box" }, sides: [{ id: "local", label: "Local", state: "ready" }, { id: "ssh:box", label: "Box", state: "ready" }] };
  await mount(tabHash(CLAUDE));
  await slash("/memory");
  await act(async () => void el.querySelector('textarea[aria-label="Prompt"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  await vi.waitFor(() => expect(document.querySelector('[data-testid="memory-file"]')).not.toBeNull(), { timeout: 10_000 });
  await act(async () => document.querySelector<HTMLElement>('[data-testid="memory-file"]')!.click());
  await settle();
  expect(document.body.textContent).toContain("Only a browser on the daemon machine");
  expect(sent.filter((m) => JSON.stringify(m).includes("CLAUDE.md"))).toEqual([]);
});
