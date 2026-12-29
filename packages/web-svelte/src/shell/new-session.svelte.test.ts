// @module-tag user-visible
// Ported from packages/web/src/new-session.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { WithContext, act, collapse, createRoot, h, settle, squash } from "@/lib/test-root.svelte.ts";
import { type ComponentProps } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import { ALL_CAPABILITIES, type ModelInfo } from "@claude-ui/protocol";
import { CLAUDE_APP_COMMANDS } from "../../../daemon/src/app-command-tables.ts";
import { FIRST_SEND_TIMEOUT_MS } from "@web/first-send.ts";
import { SideLabel } from "@/lib/context.ts";
import NewSessionTab from "@/composer/new-session-tab.svelte";
import { clearDrafts } from "@web/drafts.ts";
import { draftStartMode } from "@web/new-session.ts";
import { startSession } from "@web/start-session.ts";
import { type StartOptions } from "@/composer/new-session-tab.types.ts";

Element.prototype.scrollIntoView ??= () => {};

import type { EngineCapabilities } from "@claude-ui/protocol";
const models: ModelInfo[] = [{ value: "default", displayName: "Default (recommended)", description: "", supportsEffort: true, supportedEffortLevels: ["low", "high"] }];
let unmount = () => {};
// App owns the draft's model, mode and effort; the harness holds them like App does.
type Props = Omit<ComponentProps<typeof NewSessionTab>, "active" | "draft" | "onDraft" | "modes"> & { engine?: StartOptions["engine"]; sideLabel?: (cwd: string) => { label: string; short: string } | undefined };
// Like App: another engine's draft starts clean and takes that engine's flags.
const OPENCODE_CAPS = { permissionModes: ["default", "plan"], effort: false, rewind: false, fork: false, steering: false, slashCommands: false, planMeter: false, account: false, contextUsage: false, shell: false, agents: true } as EngineCapabilities;
function Draft({ engine, sideLabel = () => undefined, ...p }: Props) {
  let draft = $state<StartOptions>({ model: "default", mode: "default", effort: "default", engine }); const setDraft = (next: StartOptions | ((prev: StartOptions) => StartOptions)) => (draft = typeof next === "function" ? (next as (prev: StartOptions) => StartOptions)(draft) : next);
  return (
    h(WithContext, { setup: () => SideLabel.set(sideLabel), child: h(NewSessionTab, { ...p, active: true, get draft() { return draft; }, get onDraft() { return (d: StartOptions) => setDraft(d.engine !== draft.engine ? { ...d, model: "default", effort: "default" } : d); }, modes: ["default", "acceptEdits", "plan"], get caps() { return draft.engine === "opencode" ? OPENCODE_CAPS : (p as { caps?: EngineCapabilities }).caps; } }) })
  );
}
afterEach(() => (unmount(), clearDrafts()));

async function render(over: Partial<Props> = {}) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const props: Props = {
    projects: ["/p/a", "/p/b"],
    cwd: "/p/a",
    onCwd: () => {},
    models,
    onOpenProject: () => {},
    onNewProject: () => {},
    onCloneRepo: () => {},
    onUpload: async () => "/tmp/u/x.txt",
    onSearch: () => async () => [],
    onCommands: async () => [],
    onStart: async () => {},
    ...over,
  };
  root.render(Draft({ ...props })); await settle();
  unmount = () => (root.unmount(), el.remove());
  return { el, box: el.querySelector("textarea")!, rerender: (p: Partial<Props>) => act(async () => root.render(Draft({ ...props, ...p }))) };
}

async function type(box: HTMLTextAreaElement, text: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  await act(async () => {
    setValue.call(box, text);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
// bits-ui selects on pointerup (the combobox of the project chip on click): both, like a mouse.
const pick = async (item: HTMLElement) => {
  item.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
  item.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }));
  if (item.isConnected) item.click();
  await settle();
};
const key = (box: HTMLElement, init: KeyboardEventInit) => act(async () => void box.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init })));

it("the new-session tab has the session prompt toolbar; the first prompt starts the session with the chosen mode", async () => {
  const onStart = vi.fn(async () => {});
  const { el, box } = await render({ onStart });
  for (const id of ["prompt-toolbar", "attach", "mode-select", "session-model", "effort-select"]) expect(el.querySelector(`[data-testid="${id}"]`), id).not.toBeNull();
  await key(box, { key: "Tab", shiftKey: true });
  expect(el.querySelector('[data-testid="mode-select"]')?.textContent).toContain("Edit automatically");
  await type(box, "hello");
  await key(box, { key: "Enter" });
  expect(onStart).toHaveBeenCalledWith("/p/a", { model: "default", mode: "acceptEdits", effort: "default" }, { text: "hello", images: [] });
});

it("a failed start keeps the draft; the error goes away when the project changes", async () => {
  const { el, box, rerender } = await render({ onStart: () => Promise.reject(new Error("outside the allowlisted roots")) });
  await type(box, "hello");
  await key(box, { key: "Enter" });
  expect(box.value).toBe("hello");
  expect(el.querySelector('[data-testid="prompt-error"]')?.textContent).toContain("outside the allowlisted roots");
  await rerender({ cwd: "/p/b" });
  expect(el.querySelector('[data-testid="prompt-error"]')).toBeNull();
  expect(box.value).toBe("hello");
});

it("a first prompt that fails after session.create rejects (the draft stays); the retry reuses that session", async () => {
  const info = { id: "s1", cwd: "/p/a", model: "default", permissionMode: "default", effort: "default" };
  const sent: string[] = [];
  let failPrompt = true;
  const request = vi.fn(async (msg: { type: string; model?: string }) => {
    sent.push(msg.type);
    if (msg.type === "session.prompt" && failPrompt) throw new Error("disconnected");
    return { session: { ...info, model: msg.model ?? info.model } };
  });
  const created: { current?: never } = {};
  const opts = { model: "default", mode: "default", effort: "default" } as const;
  await expect(startSession(request as never, created, "/p/a", opts, { text: "hello", images: [] })).rejects.toThrow("disconnected");
  expect(sent).toEqual(["session.create", "session.prompt"]);
  failPrompt = false;
  sent.length = 0;
  const s = await startSession(request as never, created, "/p/a", { ...opts, model: "opus" }, { text: "hello", images: [] });
  // No second session: the model goes to the one already created.
  expect(sent).toEqual(["session.setModel", "session.prompt"]);
  expect(s).toMatchObject({ id: "s1", model: "opus" });
  expect(created.current).toBeUndefined();
});

it("startSession makes a new session when the daemon no longer knows the one of the failed send", { tags: ["regression"] }, async () => {
  const info = { cwd: "/p/a", model: "default", permissionMode: "default", effort: "default" };
  const sent: string[] = [];
  const request = vi.fn(async (msg: { type: string }) => {
    sent.push(msg.type);
    if (msg.type === "session.prompt") throw Object.assign(new Error("session not found"), { code: "unknown_session" });
    return { session: { ...info, id: "s2" }, first: { taken: true } };
  });
  const created = { current: { ...info, id: "s1" } };
  const s = await startSession(request as never, created as never, "/p/a", { model: "default", mode: "default", effort: "default" }, { text: "hello", images: [] });
  expect(sent).toEqual(["session.prompt", "session.create"]);
  expect(s.id).toBe("s2");
});

it("startSession sends every first-send request with the first-send timeout", async () => {
  const seen: { type: string; timeoutMs?: number }[] = [];
  const request = vi.fn(async (msg: { type: string }, o?: { timeoutMs?: number }) => (seen.push({ type: msg.type, timeoutMs: o?.timeoutMs }), { session: { id: "s1", cwd: "/p/a", model: "default", permissionMode: "default", effort: "default" } }));
  await startSession(request as never, {}, "/p/a", { model: "default", mode: "plan", effort: "high" }, { text: "hi", images: [] });
  expect(seen.map((r) => r.type)).toEqual(["session.create", "session.setPermissionMode", "session.setEffort", "session.prompt"]);
  expect(seen.every((r) => r.timeoutMs === FIRST_SEND_TIMEOUT_MS)).toBe(true);
});

it("a prompt that timed out keeps the session for the retry; the retry sends the same once key and no session.create", async () => {
  const sent: { type: string; once?: string }[] = [];
  let fail = true;
  const request = vi.fn(async (msg: { type: string; once?: string }) => {
    sent.push(msg);
    if (msg.type === "session.prompt" && fail) throw new Error("timed out");
    return { session: { id: "s1", cwd: "/p/a", model: "default", permissionMode: "default", effort: "default" } };
  });
  const created: { current?: never; once?: string; sent?: boolean } = {};
  const opts = { model: "default", mode: "default", effort: "default" } as const;
  await expect(startSession(request as never, created, "/p/a", opts, { text: "hi", images: [] })).rejects.toThrow("timed out");
  expect(created.sent).toBe(true);
  fail = false;
  await startSession(request as never, created, "/p/a", opts, { text: "hi", images: [] });
  expect(sent.filter((m) => m.type === "session.create")).toHaveLength(1);
  const prompts = sent.filter((m) => m.type === "session.prompt");
  expect(prompts).toHaveLength(2);
  expect(prompts[0]!.once).toBeTruthy();
  expect(prompts[1]!.once).toBe(prompts[0]!.once);
  expect(created.sent).toBeUndefined();
});

it("startSession sends the draft token and the effort (recorded as the Project's last choice) with session.create; without a token no draft key", async () => {
  const T = "d".repeat(64);
  const requests: Record<string, unknown>[] = [];
  const request = vi.fn(async (msg: Record<string, unknown>) => (requests.push(msg), { session: { id: "s1", cwd: "/p/a", model: "default", permissionMode: "default", effort: "default" } }));
  const opts = { model: "default", mode: "default", effort: "default" } as const;
  await startSession(request as never, {}, "/p/a", { ...opts, draft: T }, { text: "hi", images: [] });
  expect(requests[0]).toEqual({ type: "session.create", cwd: "/p/a", model: "default", effort: "default", draft: T, first: { text: "hi", images: [], once: expect.any(String), permissionMode: "default" } });
  requests.length = 0;
  await startSession(request as never, {}, "/p/a", opts, { text: "hi", images: [] });
  expect(requests[0]).not.toHaveProperty("draft");
});

it("startSession spends the draft token as soon as session.create replied, before the prompt; a reused session does not spend another", { tags: ["regression"] }, async () => {
  const order: string[] = [];
  const request = vi.fn(async (msg: { type: string }) => {
    order.push(msg.type);
    if (msg.type === "session.prompt") throw new Error("disconnected");
    return { session: { id: "s1", cwd: "/p/a", model: "default", permissionMode: "default", effort: "default" } };
  });
  const opts = { model: "default", mode: "default", effort: "default", draft: "d".repeat(64) } as const;
  const created: { current?: never } = {};
  await expect(startSession(request as never, created, "/p/a", opts, { text: "hi", images: [] }, () => {}, () => order.push("spent"))).rejects.toThrow("disconnected");
  expect(order).toEqual(["session.create", "spent", "session.prompt"]);
  order.length = 0;
  await expect(startSession(request as never, created, "/p/a", opts, { text: "hi", images: [] }, () => {}, () => order.push("spent"))).rejects.toThrow("disconnected");
  expect(order).toEqual(["session.prompt"]);
});

it("a daemon that takes the first message with session.create gets one request; after first.error the retry sends to the kept session", async () => {
  const info = { id: "s1", cwd: "/p/a", model: "default", permissionMode: "plan", effort: "high" };
  const sent: Record<string, unknown>[] = [];
  let fail = false;
  const request = vi.fn(async (msg: Record<string, unknown>) => {
    sent.push(msg);
    return { session: info, ...(msg.type === "session.create" && { first: fail ? { error: { code: "set_failed", message: "mode not applied" } } : { taken: true } }) };
  });
  const opts = { model: "default", mode: "plan", effort: "high", agent: "docs" } as const;
  const created: { current?: never; once?: string } = {};
  await startSession(request as never, created, "/p/a", opts, { text: "hi", images: [] });
  expect(sent).toEqual([{ type: "session.create", cwd: "/p/a", model: "default", effort: "high", first: { text: "hi", images: [], once: expect.any(String), permissionMode: "plan", agent: "docs" } }]);
  expect(created).toEqual({});
  fail = true;
  sent.length = 0;
  await expect(startSession(request as never, created, "/p/a", { ...opts, agent: undefined }, { text: "hi", images: [] })).rejects.toThrow("mode not applied");
  const once = (sent[0]!.first as { once: string }).once;
  expect(created.current).toMatchObject({ id: "s1" });
  sent.length = 0;
  await startSession(request as never, created, "/p/a", { ...opts, agent: undefined }, { text: "hi", images: [] });
  expect(sent).toEqual([{ type: "session.prompt", sessionId: "s1", text: "hi", images: [], once }]);
});

it("an edited message gets a new once key, and the key is never the draft token", { tags: ["regression"] }, async () => {
  const draft = "d".repeat(64);
  const keys: string[] = [];
  const request = vi.fn(async (msg: { first?: { once: string } }) => {
    keys.push(msg.first!.once);
    throw new Error("timed out");
  });
  const created = {};
  const opts = { model: "default", mode: "default", effort: "default", draft } as const;
  for (const text of ["one", "one", "two"]) await expect(startSession(request as never, created, "/p/a", opts, { text, images: [] })).rejects.toThrow("timed out");
  await expect(startSession(request as never, created, "/p/b", opts, { text: "two", images: [] })).rejects.toThrow("timed out");
  expect(keys[1]).toBe(keys[0]);
  expect(new Set(keys).size).toBe(3);
  expect(keys).not.toContain(draft);
});

it('"!" in the first prompt box is bash mode: Enter starts the session with the command and the chosen mode; no project, no bash mode', async () => {
  const onStart = vi.fn(async () => {});
  const { el, box, rerender } = await render({ onStart });
  await key(box, { key: "Tab", shiftKey: true });
  await key(box, { key: "!" });
  expect(el.querySelector('[data-testid="bash-mode"]')).not.toBeNull();
  await type(box, "  ls -la ");
  await key(box, { key: "Enter" });
  expect(onStart).toHaveBeenCalledWith("/p/a", { model: "default", mode: "acceptEdits", effort: "default" }, { command: "ls -la" });
  expect(el.querySelector('[data-testid="bash-mode"]')).toBeNull();
  await rerender({ cwd: undefined });
  await key(box, { key: "!" });
  expect(el.querySelector('[data-testid="bash-mode"]')).toBeNull();
});

it("a failed first command keeps it in bash mode with the error", async () => {
  const { el, box } = await render({ onStart: () => Promise.reject(new Error("outside the allowlisted roots")) });
  await key(box, { key: "!" });
  await type(box, "ls");
  await key(box, { key: "Enter" });
  expect(box.value).toBe("ls");
  expect(el.querySelector('[data-testid="bash-mode"]')).not.toBeNull();
  expect(el.querySelector('[data-testid="prompt-error"]')?.textContent).toContain("Command not run: outside the allowlisted roots");
});

it("startSession with a command: create, then mode and effort, then session.bash (no prompt); a failed run keeps the session for the retry", async () => {
  const info = { id: "s1", cwd: "/p/a", model: "default", permissionMode: "default", effort: "default" };
  const sent: Record<string, unknown>[] = [];
  let fail = true;
  const request = vi.fn(async (msg: Record<string, unknown>) => {
    sent.push(msg);
    if (msg.type === "session.bash" && fail) throw new Error("session is busy");
    if (msg.mode) info.permissionMode = msg.mode as string;
    if (msg.type === "session.setEffort") info.effort = msg.effort as string;
    return { session: { ...info } };
  });
  const created: { current?: never } = {};
  const opts = { model: "default", mode: "plan", effort: "high" } as const;
  await expect(startSession(request as never, created, "/p/a", opts, { command: "ls" })).rejects.toThrow("busy");
  expect(sent.map((m) => m.type)).toEqual(["session.create", "session.setPermissionMode", "session.setEffort", "session.bash"]);
  expect(sent.at(-1)).toEqual(expect.objectContaining({ type: "session.bash", sessionId: "s1", command: "ls", once: expect.any(String) }));
  expect(created.current).toMatchObject({ id: "s1" });
  fail = false;
  sent.length = 0;
  await startSession(request as never, created, "/p/a", opts, { command: "ls" });
  expect(sent.map((m) => m.type)).toEqual(["session.bash"]);
  expect(created.current).toBeUndefined();
});

it("switching to another tab and back keeps the new-session draft and the chosen mode (each tab keeps its draft prompt)", async () => {
  const props = { projects: ["/p/a"], cwd: "/p/a", onCwd: () => {}, models, onOpenProject: () => {}, onNewProject: () => {}, onCloneRepo: () => {}, onUpload: async () => "", onSearch: () => async () => [], onCommands: async () => [], onStart: async () => {} };
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  unmount = () => (root.unmount(), el.remove());
  // One draft state for every render of the tab, like the App that holds it.
  let draft = $state<StartOptions>({ model: "default", mode: "default", effort: "default" });
  const setDraft = (next: StartOptions | ((prev: StartOptions) => StartOptions)) => (draft = typeof next === "function" ? (next as (prev: StartOptions) => StartOptions)(draft) : next);
  function Tab({ active }: { active: boolean }) {
    return h(NewSessionTab, { active: active, ...props, get draft() { return draft; }, get onDraft() { return setDraft; }, modes: ["default", "acceptEdits"] });
  }
  const show = (active: boolean) => act(async () => root.render(Tab({ active: active })));
  await show(true);
  const input = el.querySelector("textarea")!;
  await type(input, "draft text");
  await key(input, { key: "Tab", shiftKey: true });
  await show(false);
  await show(true);
  expect(el.querySelector("textarea")!.value).toBe("draft text");
  expect(el.querySelector('[data-testid="mode-select"]')?.textContent).toContain("Edit automatically");
});

it("the @-mention picker of the first prompt searches again once the daemon reconnects", async () => {
  let online = false;
  const onSearch = () => async () => (online ? ["docs/spec.md"] : Promise.reject(new Error("the daemon is reconnecting")));
  const { el, box, rerender } = await render({ connected: false, onSearch });
  await type(box, "@sp");
  expect(el.querySelector('[data-testid="mention-picker"]')).toBeNull();
  online = true;
  await rerender({ connected: true });
  expect(el.querySelector('[data-testid="mention-picker"]')?.textContent).toContain("spec.md");
});

it("/mcp alone opens the MCP servers dialog instead of starting a session; the picker lists it", async () => {
  const onStart = vi.fn(async () => {});
  const onDialog = vi.fn();
  const { el, box } = await render({ onStart, onDialog });
  await type(box, "/mc");
  expect(el.textContent).toContain("Configure Model Context Protocol servers");
  await key(box, { key: "Enter" });
  expect(onDialog).toHaveBeenCalledWith("mcp");
  expect(onStart).not.toHaveBeenCalled();
  expect(box.value).toBe("");
  await type(box, "/mcp please");
  await key(box, { key: "Enter" });
  expect(onStart).toHaveBeenCalledTimes(1);
});

it("/skills and /help alone open the Slash commands dialog instead of starting a session; the picker lists /skills", async () => {
  const onStart = vi.fn(async () => {});
  const onDialog = vi.fn();
  const { el, box } = await render({ onStart, onDialog });
  await type(box, "/ski");
  expect(el.textContent).toContain("List available skills");
  await key(box, { key: "Enter" });
  expect(onDialog).toHaveBeenLastCalledWith("skills");
  await type(box, "/help");
  await key(box, { key: "Enter" });
  expect(onDialog).toHaveBeenLastCalledWith("skills");
  expect(onStart).not.toHaveBeenCalled();
  expect(box.value).toBe("");
});

it("the project chip is an app-styled popup: picking a project sets the draft cwd, Open project…, New project… and Clone repository… open their dialogs, no native select", async () => {
  const onCwd = vi.fn();
  const onOpenProject = vi.fn();
  const onNewProject = vi.fn();
  const onCloneRepo = vi.fn();
  const { el } = await render({ onCwd, onOpenProject, onNewProject, onCloneRepo });
  expect(el.querySelector("select")).toBeNull();
  const chip = () => el.querySelector<HTMLElement>('[data-testid="project-chip"]')!;
  expect(chip().getAttribute("aria-label")).toBe("Project");
  const names = async () => {
    chip().click(); await settle();
    return [...document.querySelectorAll<HTMLElement>("[role=option]")];
  };
  let options = await names();
  expect(options.map((o) => squash(o.textContent))).toEqual(["Aa/p/a", "Bb/p/b"]);
  await pick(options[1]!);
  expect(onCwd).toHaveBeenCalledWith("/p/b");
  expect(onOpenProject).not.toHaveBeenCalled();
  await names();
  document.querySelector<HTMLElement>('[data-testid="project-popup-open"]')!.click(); await settle();
  expect(onOpenProject).toHaveBeenCalledTimes(1);
  await names();
  document.querySelector<HTMLElement>('[data-testid="project-popup-new"]')!.click(); await settle();
  expect(onNewProject).toHaveBeenCalledTimes(1);
  await names();
  document.querySelector<HTMLElement>('[data-testid="project-popup-clone"]')!.click(); await settle();
  expect(onCloneRepo).toHaveBeenCalledTimes(1);
  expect(onCwd).toHaveBeenCalledTimes(1);
});

it("the project popup has a focused search over name, path and Side label; no match keeps Open project…; Enter picks, Escape returns focus", async () => {
  const onCwd = vi.fn();
  const { el } = await render({ projects: ["/p/alpha", "/p/beta", "/w/gamma"], cwd: "/p/alpha", onCwd, sideLabel: (cwd) => (cwd.startsWith("/w/") ? { label: "WSL: Ubuntu", short: "WSL" } : undefined) });
  const chip = el.querySelector<HTMLElement>('[data-testid="project-chip"]')!;
  const names = () => [...document.querySelectorAll<HTMLElement>("[role=option]")].map((o) => o.querySelector("span span")?.textContent);
  const search = () => document.querySelector<HTMLInputElement>('[data-testid="project-search"]')!;
  const find = async (q: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search(), q);
      search().dispatchEvent(new Event("input", { bubbles: true }));
    });
  chip.click(); await settle();
  await (new Promise((r) => setTimeout(r, 50))); await settle();
  expect(document.activeElement).toBe(search());
  expect(names()).toEqual(["alpha", "beta", "gamma"]);
  await find("BET");
  expect(names()).toEqual(["beta"]);
  await find("/p/");
  expect(names()).toEqual(["alpha", "beta"]);
  await find("wsl");
  expect(names()).toEqual(["gamma"]);
  await find("zzz");
  expect(names()).toEqual([]);
  expect(document.body.textContent).toContain("No projects match");
  expect(document.querySelector('[data-testid="project-popup-open"]')).not.toBeNull();
  await find("p/");
  await key(search(), { key: "ArrowDown" });
  await key(search(), { key: "Enter" });
  expect(onCwd).toHaveBeenCalledTimes(1);
  chip.click(); await settle();
  expect(search().value).toBe("");
  await key(search(), { key: "Escape" });
  await (new Promise((r) => setTimeout(r, 50))); await settle();
  expect(document.activeElement).toBe(chip);
});

it("the project chip opens with ArrowDown and Escape returns focus to it", async () => {
  const { el } = await render();
  const chip = el.querySelector<HTMLElement>('[data-testid="project-chip"]')!;
  chip.focus(); await settle();
  await key(chip, { key: "ArrowDown" });
  expect(document.querySelectorAll("[role=option]").length).toBe(2);
  await key(document.activeElement as HTMLElement, { key: "Escape" });
  await (new Promise((r) => setTimeout(r, 50))); await settle();
  expect(chip.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(chip);
});

it("/ on the new-session tab lists the project's commands once they arrive, only the dialog commands before; a project change asks again", async () => {
  const lists: Record<string, ((c: { name: string; description: string; argumentHint: string }[]) => void)> = {};
  const onCommands = vi.fn((cwd: string, _engine?: string) => new Promise<{ name: string; description: string; argumentHint: string }[]>((r) => (lists[cwd] = r)));
  const { el, box, rerender } = await render({ onCommands, onDialog: () => {} });
  expect(onCommands).toHaveBeenCalledWith("/p/a", "claude");
  const rows = () => [...el.querySelectorAll('[role="listbox"] [role=option]')].map((o) => o.textContent ?? "");
  await type(box, "/");
  expect(rows().some((r) => r.includes("/mcp"))).toBe(true);
  expect(rows().some((r) => r.includes("/review"))).toBe(false);
  await lists["/p/a"]!([{ name: "review", description: "", argumentHint: "" }]); await settle();
  expect(rows().some((r) => r.includes("/review"))).toBe(true);
  await rerender({ cwd: "/p/b" });
  expect(onCommands).toHaveBeenLastCalledWith("/p/b", "claude");
  expect(rows().some((r) => r.includes("/review"))).toBe(false);
});

it("the new-session tab asks for the commands of the draft's engine and names it in the prompt", async () => {
  const onCommands = vi.fn(async () => []);
  const { box } = await render({ onCommands, engine: "opencode" });
  expect(onCommands).toHaveBeenCalledWith("/p/a", "opencode");
  expect(box.placeholder).toBe("Ask OpenCode in a…");
});

it("GH-684: an OpenCode draft fetches the agents of its folder, shows build, and the first prompt carries the picked agent; a Claude draft asks for none", async () => {
  const onAgents = vi.fn(async () => ({ agents: [{ name: "build" }, { name: "plan" }, { name: "review", description: "Reviews code" }], subagents: [{ name: "explore", description: "Fast read-only search" }] }));
  const onStart = vi.fn(async () => {});
  const claude = await render({ onAgents });
  expect(onAgents).not.toHaveBeenCalled();
  expect(claude.el.querySelector('[data-testid="agent-select"]')).toBeNull();
  unmount();
  const { el, box } = await render({ onAgents, onStart, engine: "opencode" });
  expect(onAgents).toHaveBeenCalledWith("/p/a", "opencode");
  const chooser = el.querySelector<HTMLElement>('[data-testid="agent-select"]')!;
  expect(chooser.textContent).toContain("Build");
  // Shift+Tab cycles the agents and leaves the permission mode alone.
  await key(box, { key: "Tab", shiftKey: true });
  expect(chooser.textContent).toContain("Plan");
  expect(el.querySelector('[data-testid="mode-select"]')?.textContent).toContain("Ask");
  await type(box, "hi");
  await key(box, { key: "Enter" });
  expect(onStart).toHaveBeenCalledWith("/p/a", expect.objectContaining({ engine: "opencode", agent: "plan", mode: "default" }), { text: "hi", images: [] });
  // The same list feeds the `@` picker: the subagent is a row, picking it inserts `@explore `.
  await type(box, "@ex");
  expect([...el.querySelectorAll('[data-testid="mention-agent"]')].map((r) => squash(r.textContent))).toEqual([squash("@exploreFast read-only search")]);
});

it("an OpenCode draft preselects the first agent of the list (OpenCode's default agent), not Build", async () => {
  const onAgents = vi.fn(async () => ({ agents: [{ name: "review" }, { name: "build" }, { name: "plan" }] }));
  const { el } = await render({ onAgents, engine: "opencode" });
  expect(el.querySelector<HTMLElement>('[data-testid="agent-select"]')!.textContent).toContain("Review");
});

it("GH-684: an OpenCode draft shows the agent chooser with Build before the list arrives and after the request failed; Retry asks again", async () => {
  let n = 0;
  const onAgents = vi.fn(() => (++n === 1 ? new Promise<never>(() => {}) : n === 2 ? Promise.reject(new Error("aborted")) : Promise.resolve({ agents: [{ name: "build" }, { name: "plan" }] })));
  const { el, rerender } = await render({ onAgents, engine: "opencode" });
  const chooser = () => el.querySelector<HTMLElement>('[data-testid="agent-select"]')!;
  expect(chooser().textContent).toContain("Build");
  // A project change asks again; that answer fails: the chooser stays and offers Retry.
  await rerender({ cwd: "/p/b" });
  expect(chooser().textContent).toContain("Build");
  const rows = () => [...document.querySelectorAll<HTMLElement>("[role=option]")].map((o) => collapse(o.textContent));
  const open = async () => {
    chooser().click(); await settle();
    return rows();
  };
  // The failed request is settled when the picker lists the Retry entry (no fixed wait): reopen until it does.
  await vi.waitFor(async () => {
    expect(await open()).toEqual(["Build", "Retry loading agents"]);
  });
  await pick([...document.querySelectorAll<HTMLElement>("[role=option]")][1]!);
  await vi.waitFor(async () => {
    expect(await open()).toEqual(["Build", "Plan"]);
  });
});

it("GH-684: startSession sets the picked agent before the first prompt, only when it differs from the session's", async () => {
  const sent: { type: string; agent?: string }[] = [];
  const request = vi.fn(async (m: { type: string; agent?: string }) => {
    sent.push(m);
    return { session: { id: "ses_1", cwd: "/p/a", model: "default", permissionMode: "default", effort: "default", agent: m.type === "session.setAgent" ? m.agent : "build" } };
  });
  const base = { model: "default", mode: "default", effort: "default", engine: "opencode" } as const;
  await startSession(request as never, {}, "/p/a", { ...base, agent: "plan" }, { text: "x", images: [] });
  expect(sent.map((m) => m.type)).toEqual(["session.create", "session.setAgent", "session.prompt"]);
  expect(sent[1]).toMatchObject({ agent: "plan" });
  sent.length = 0;
  await startSession(request as never, {}, "/p/a", { ...base, agent: "build" }, { text: "x", images: [] });
  expect(sent.map((m) => m.type)).toEqual(["session.create", "session.prompt"]);
});

it("the new-session tab asks for the commands again when the project's config changed", async () => {
  const onCommands = vi.fn(async () => []);
  const { rerender } = await render({ onCommands, commandsRev: undefined });
  expect(onCommands).toHaveBeenCalledTimes(1);
  await rerender({ onCommands, commandsRev: 1 });
  expect(onCommands).toHaveBeenCalledTimes(2);
});

const worktrees = {
  "/p/a": [
    { path: "/p/a", branch: "main", main: true },
    { path: "/p/a-wt", branch: "feature-x", main: false },
    { path: "/far/a-out", branch: "far", main: false, outsideRoots: true },
  ],
};
const options = () => [...document.querySelectorAll<HTMLElement>("[role=option]")];

it("Run session in lists the chosen project's worktrees inside the roots; a pick sets the draft cwd, the chip shows its branch and the first prompt starts there", async () => {
  const onCwd = vi.fn();
  const onStart = vi.fn(async () => {});
  const { el, box, rerender } = await render({ projects: ["/p/a"], worktrees, onCwd, onStart });
  const chip = () => el.querySelector<HTMLElement>('[data-testid="worktree-chip"]')!;
  expect(chip().getAttribute("aria-label")).toBe("Primary worktree, Run session in");
  expect(chip().textContent).toContain("Primary worktree");
  chip().click(); await settle();
  expect(options().map((o) => collapse(o.textContent))).toEqual(["Primary worktree", "feature-x"]);
  expect(options()[1]!.title).toBe("/p/a-wt");
  expect(document.querySelector('[data-slot="select-label"]')?.textContent).toBe("Run session in");
  await pick(options()[1]!);
  expect(onCwd).toHaveBeenCalledWith("/p/a-wt");
  await rerender({ cwd: "/p/a-wt" });
  expect(chip().textContent).toContain("feature-x");
  expect(el.querySelector('[data-testid="new-project"]')?.textContent).toBe("a");
  expect(box.placeholder).toBe("Ask Claude in a · feature-x…");
  el.querySelector<HTMLElement>('[data-testid="project-chip"]')!.click(); await settle();
  // The worktree popup may still be unmounting: the project popup's items are what counts.
  const texts = options().map((o) => squash(o.textContent));
  expect(texts).toContain("Aa/p/a");
  expect(texts).not.toContain("a-wt");
  await type(box, "hi");
  await key(box, { key: "Enter" });
  expect(onStart).toHaveBeenCalledWith("/p/a-wt", { model: "default", mode: "default", effort: "default" }, { text: "hi", images: [] });
});

it("a project without linked worktrees inside the roots has no Run session in chip; the project chip is unchanged", async () => {
  const wts = { "/p/b": [{ path: "/p/b", branch: "main", main: true }], "/p/a": [worktrees["/p/a"][0]!, worktrees["/p/a"][2]!] };
  const { el, rerender } = await render({ worktrees: wts });
  expect(el.querySelector('[data-testid="worktree-chip"]')).toBeNull();
  await rerender({ cwd: "/p/b" });
  expect(el.querySelector('[data-testid="worktree-chip"]')).toBeNull();
  el.querySelector<HTMLElement>('[data-testid="project-chip"]')!.click(); await settle();
  expect(options().map((o) => squash(o.textContent))).toEqual(["Aa/p/a", "Bb/p/b"]);
});

it("Run session in offers Create worktree, also for a repository with only its main checkout; picking it calls onNewWorktree with the project", async () => {
  const onNewWorktree = vi.fn();
  const onCwd = vi.fn();
  const { el } = await render({ projects: ["/p/a"], worktrees: { "/p/a": [{ path: "/p/a", branch: "main", main: true }] }, onNewWorktree, onCwd });
  const chip = el.querySelector<HTMLElement>('[data-testid="worktree-chip"]')!;
  expect(chip.textContent).toContain("Primary worktree");
  chip.click(); await settle();
  expect(options().map((o) => collapse(o.textContent))).toEqual(["Primary worktree", "Create worktree"]);
  await pick(document.querySelector<HTMLElement>('[data-testid="new-worktree-item"]')!);
  expect(onNewWorktree).toHaveBeenCalledWith("/p/a");
  expect(onCwd).not.toHaveBeenCalled();
});

it("while the worktree is being created the first prompt is held: 'Creating worktree…' shows, text stays, Enter sends nothing", async () => {
  const onStart = vi.fn(async () => {});
  const wts = { "/p/a": [{ path: "/p/a", branch: "main", main: true }, { path: "/p/a-wt", branch: "worktree-x", main: false }] };
  const { el, box, rerender } = await render({ projects: ["/p/a"], worktrees: wts, onNewWorktree: () => {}, worktreeJob: {}, onStart });
  expect(collapse(el.querySelector('[data-testid="external-turn"]')?.textContent)).toBe("Creating worktree…");
  await type(box, "hi");
  await key(box, { key: "Enter" });
  expect(onStart).not.toHaveBeenCalled();
  expect(box.value).toBe("hi");
  await rerender({ worktreeJob: undefined, cwd: "/p/a-wt" });
  expect(el.querySelector('[data-testid="external-turn"]')).toBeNull();
  await key(box, { key: "Enter" });
  expect(onStart).toHaveBeenCalledWith("/p/a-wt", { model: "default", mode: "default", effort: "default" }, { text: "hi", images: [] });
});

it("a failed creation shows the git error and keeps the draft on the project", async () => {
  const onStart = vi.fn(async () => {});
  const { el, box } = await render({ projects: ["/p/a"], worktrees, onNewWorktree: () => {}, worktreeJob: { error: "fatal: x" }, onStart });
  expect(el.querySelector('[data-testid="worktree-error"]')?.textContent).toBe("Worktree not created: fatal: x");
  expect(el.querySelector('[data-testid="external-turn"]')).toBeNull();
  await type(box, "hi");
  await key(box, { key: "Enter" });
  expect(onStart).toHaveBeenCalledWith("/p/a", expect.anything(), { text: "hi", images: [] });
});

it("/resume alone or with text opens the session search instead of starting a session (GH-100)", async () => {
  const onStart = vi.fn(async () => {});
  const onDialog = vi.fn();
  const { el, box } = await render({ onStart, onDialog });
  await type(box, "/res");
  expect(el.textContent).toContain("Resume a previous session");
  await key(box, { key: "Enter" });
  expect(onDialog).toHaveBeenLastCalledWith("resume");
  expect(box.value).toBe("");
  await type(box, "/resume login bug");
  await key(box, { key: "Enter" });
  expect(onDialog).toHaveBeenLastCalledWith("resume", "login bug");
  expect(onStart).not.toHaveBeenCalled();
});

it("a long project name in the project chip truncates and the chip can shrink to the screen", async () => {
  const long = "/p/a-very-long-project-name-that-does-not-fit-on-a-phone-screen-at-all";
  const { el } = await render({ projects: [long], cwd: long });
  const chip = el.querySelector<HTMLElement>('[data-testid="project-chip"]')!;
  const name = el.querySelector<HTMLElement>('[data-testid="new-project"]')!;
  const has = (e: Element, c: string) => e.classList.contains(c);
  expect(has(name, "truncate"), "name truncates").toBe(true);
  expect(has(name, "min-w-0"), "name can shrink").toBe(true);
  expect(has(chip, "min-w-0") && has(chip, "max-w-full"), "chip can shrink to the row").toBe(true);
  expect(has(chip.parentElement!, "min-w-0") && has(chip.parentElement!, "max-w-full"), "row is bounded").toBe(true);
  expect(chip.getAttribute("title")).toBe(long);
});

it("engine chip is first in the chip row, labelled, and starts at the given engine", async () => {
  const { el } = await render({ engine: "opencode" });
  const chip = el.querySelector<HTMLElement>('[data-testid="engine-chip"]')!;
  expect(chip.getAttribute("aria-label")).toBe("Engine: OpenCode");
  expect(squash(chip.textContent)).toMatch(/^EngineOpenCode/);
  expect(chip.compareDocumentPosition(el.querySelector('[data-testid="project-chip"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(chip.className).toContain("max-md:h-11!");
});

it("keyboard opens the engine chip and picks OpenCode; effort picker hides, session.create carries the engine", async () => {
  const onStart = vi.fn(async () => {});
  const { el, box } = await render({ onStart, engines: ["claude", "opencode"] });
  const chip = el.querySelector<HTMLElement>('[data-testid="engine-chip"]')!;
  expect(chip.getAttribute("aria-label")).toBe("Engine: Claude");
  expect(el.querySelector('[data-testid="effort-select"]')).not.toBeNull();
  chip.focus(); await settle();
  await key(chip, { key: "ArrowDown" });
  const item = document.querySelector<HTMLElement>('[data-testid="engine-opencode"]')!;
  expect(collapse(item.textContent)).toBe("OpenCode");
  await pick(item);
  expect(chip.getAttribute("aria-label")).toBe("Engine: OpenCode");
  expect(el.querySelector('[data-testid="effort-select"]')).toBeNull();
  await type(box, "hi");
  await key(box, { key: "Enter" });
  expect(onStart).toHaveBeenCalledWith("/p/a", expect.objectContaining({ engine: "opencode", model: "default" }), { text: "hi", images: [] });
});

it("startSession sends the engine in session.create", async () => {
  const request = vi.fn(async (m: { type: string }) => (m.type === "session.create" ? { session: { id: "ses_1", cwd: "/p/a", model: "default", permissionMode: "default", effort: "default" } } : {}));
  await startSession(request as never, {}, "/p/a", { model: "default", mode: "default", effort: "default", engine: "opencode" }, { text: "x", images: [] });
  expect(request.mock.calls[0]![0]).toMatchObject({ type: "session.create", engine: "opencode" });
});

it("an opencode_missing create error shows inline under the chips with a button to the engine settings", async () => {
  const onOpenEngineSettings = vi.fn();
  const onStart = vi.fn(async () => void (await Promise.reject(Object.assign(new Error("OpenCode not found. Set its path in Settings > OpenCode."), { code: "opencode_missing" }))));
  const { el, box } = await render({ engine: "opencode", onStart, onOpenEngineSettings });
  expect(el.querySelector('[data-testid="engine-error"]')).toBeNull();
  await type(box, "hi");
  await key(box, { key: "Enter" });
  const alert = el.querySelector<HTMLElement>('[data-testid="engine-error"]')!;
  expect(alert.getAttribute("role")).toBe("alert");
  expect(alert.textContent).toContain("OpenCode not found");
  // Shown once: the prompt box adds no "Prompt not sent" line, and the draft stays.
  expect(el.textContent!.split("OpenCode not found")).toHaveLength(2);
  expect(el.textContent).not.toContain("Prompt not sent");
  expect(box.value).toBe("hi");
  el.querySelector<HTMLElement>('[data-testid="engine-error-settings"]')!.click(); await settle();
  // The Engine of the failed start, not the one the draft shows now.
  expect(onOpenEngineSettings).toHaveBeenCalledWith("opencode");
  // Another error code keeps the old path: no engine error block.
  unmount();
  const other = vi.fn(async () => void (await Promise.reject(Object.assign(new Error("boom"), { code: "other" }))));
  const second = await render({ onStart: other });
  await type(second.box, "hi");
  await key(second.box, { key: "Enter" });
  expect(second.el.querySelector('[data-testid="engine-error"]')).toBeNull();
});

it("draftStartMode: config when offered, else the default setting when offered, else Ask", () => {
  expect(draftStartMode(["config", "default", "acceptEdits"], "acceptEdits")).toBe("config");
  expect(draftStartMode(["default", "acceptEdits", "plan"], "acceptEdits")).toBe("acceptEdits");
  expect(draftStartMode(["default", "acceptEdits"], "auto")).toBe("default");
});

it("the engine chooser offers only the engines it is given; a Codex start error names Codex on the button", async () => {
  const onOpenEngineSettings = vi.fn();
  const onStart = vi.fn(async () => void (await Promise.reject(Object.assign(new Error("Codex is not installed."), { code: "codex_missing" }))));
  const { el, box } = await render({ engine: "codex", engines: ["claude", "codex"], onStart, onOpenEngineSettings });
  const chip = el.querySelector<HTMLElement>('[data-testid="engine-chip"]')!;
  chip.focus(); await settle();
  await key(chip, { key: "ArrowDown" });
  expect([...document.querySelectorAll('[data-testid^="engine-"][role="option"]')].map((i) => i.getAttribute("data-testid"))).toEqual(["engine-claude", "engine-codex"]);
  await type(box, "hi");
  await key(box, { key: "Enter" });
  expect(el.querySelector('[data-testid="engine-error-settings"]')!.textContent).toContain("Open Codex settings");
});

it("App commands in the new-session tab: /plan <text> starts the session in plan mode; /copy says it needs a session and keeps the text", async () => {
  const onStart = vi.fn(async () => {});
  const caps = { ...ALL_CAPABILITIES, appCommands: CLAUDE_APP_COMMANDS };
  const { el, box } = await render({ onStart, onDialog: () => {}, caps } as never);
  await type(box, "/copy");
  await key(box, { key: "Enter" });
  await key(box, { key: "Enter" });
  expect(el.querySelector('[data-testid="prompt-error"]')?.textContent).toContain("Needs a session");
  expect(box.value).toBe("/copy");
  await type(box, "/plan look around");
  await key(box, { key: "Enter" });
  await settle();
  expect(onStart).toHaveBeenCalledWith("/p/a", { model: "default", mode: "plan", effort: "default" }, { text: "look around", images: [] });
});
