// @module-tag user-visible
// Ported from packages/web/src/prompt.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, collapse, createRoot, settle, squash } from "@/lib/test-root.svelte.ts";
import { type ComponentProps } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import { ALL_CAPABILITIES, type ModelInfo } from "@claude-ui/protocol";
import SessionPane from "@/transcript/session-pane.svelte";
import { applyEvent, emptySession, type SessionView } from "@web/store.ts";
import { shortModel } from "@web/toolbar-logic.ts";
import { saveSendMode } from "@web/send-mode.ts";
import QuestionPanel from "@/composer/question.svelte";
import { clearDrafts, saveDraft, saveDraftImages } from "@web/drafts.ts";
import { announceDraft, flushDrafts } from "@web/use-draft.ts";
import { collapsePasted, pasteTagId, splitPasted } from "@web/pasted-text.ts";

Element.prototype.scrollIntoView ??= () => {};

const models: ModelInfo[] = [
  { value: "default", displayName: "Default (recommended)", description: "", supportsEffort: true, supportedEffortLevels: ["low", "medium", "high", "max"] },
  { value: "haiku", displayName: "Haiku 4.5", description: "" },
  { value: "sonnet", displayName: "Sonnet 5.5", description: "", supportsAutoMode: true },
];
const noop = () => {};
let unmount = noop;
let activity: "visible" | "hidden" = "visible";
afterEach(() => (unmount(), localStorage.clear(), clearDrafts(), (activity = "visible")));

async function render(over: Partial<ComponentProps<typeof SessionPane>> = {}, view: SessionView = emptySession()) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const props: ComponentProps<typeof SessionPane> = {
    scrollKey: 0,
    onInserted: noop,
    session: { id: "s1", cwd: "/tmp", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default", "acceptEdits", "plan"] },
    view,
    models,
    onModel: noop,
    onMode: noop,
    onEffort: noop,
    onUpload: async () => "/tmp/u/x.txt",
    onPrompt: async () => {},
    onSearch: async () => [],
    onInterrupt: noop,
    onRewindPreview: async () => ({ filesChanged: [], insertions: 0, deletions: 0, conversation: false }),
    onRewind: async () => {},
    onRespond: noop,
    onAnswer: noop,
    connected: true,
    ...over,
  };
  // React `Activity` hidden is `display: none` in the Svelte shell (shell-session-tabs.svelte): the pane stays mounted and live.
  const show = () => (el.style.display = activity === "hidden" ? "none" : "");
  root.render(SessionPane, props); show(); await settle();
  unmount = () => (root.unmount(), el.remove());
  const byId = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  return { el, byId, box: el.querySelector("textarea")!, rerender: (p: Partial<ComponentProps<typeof SessionPane>>) => act(async () => (root.render(SessionPane, { ...props, ...p }), show())) };
}

async function type(box: HTMLTextAreaElement, text: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  await act(async () => {
    setValue.call(box, text);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

// bits-ui selects an option on pointerup (a plain click does not).
const pick = async (item: HTMLElement) => {
  item.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
  item.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }));
  if (item.isConnected) item.click();
  await settle();
};

const key = (box: HTMLElement, init: KeyboardEventInit) => act(async () => void box.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init })));

it("a command with arguments picked in the dialog goes to the start of the prompt, before the draft", async () => {
  const d = await render();
  await type(d.box, "hello");
  await d.rerender({ insert: "/name" });
  expect(d.box.value).toBe("/name hello");
});

it("a failed prompt goes back into the prompt box and shows the error in the pane", async () => {
  const onPrompt = vi.fn(() => Promise.reject(new Error("no session s1")));
  const { el, box } = await render({ onPrompt });
  await type(box, "hello sandbox2");
  await key(box, { key: "Enter" });
  expect(onPrompt).toHaveBeenCalledWith("hello sandbox2", []);
  expect(box.value).toBe("hello sandbox2");
  expect(el.querySelector('[data-testid="prompt-error"]')?.textContent).toContain("no session s1");
});

it("while a terminal CLI turn runs the prompt box says so and keeps the prompt; it sends once the turn ended", async () => {
  const ev = (seq: number, running: boolean) => ({ type: "event" as const, sessionId: "s1", seq, part: { type: "external_turn" as const, id: "external_turn" as const, running } });
  const busy = applyEvent(emptySession(), ev(1, true));
  const onPrompt = vi.fn(async () => {});
  const { box, byId, rerender } = await render({ onPrompt }, busy);
  expect(collapse(byId("external-turn")!.textContent)).toBe("A terminal CLI turn is running in this session");
  expect(byId("external-turn")!.getAttribute("role")).toBe("status");
  await type(box, "after the CLI");
  await key(box, { key: "Enter" });
  expect(onPrompt).not.toHaveBeenCalled();
  expect(box.value).toBe("after the CLI");
  expect((byId("send") as HTMLButtonElement).disabled).toBe(true);
  await rerender({ view: applyEvent(busy, ev(2, false)) });
  expect(byId("external-turn")).toBeNull();
  await key(box, { key: "Enter" });
  expect(onPrompt).toHaveBeenCalledWith("after the CLI", []);
});

it("a send error sits between the todo dock and the prompt box, so the prompt box drops its lift and stays outside the dock", async () => {
  const running = applyEvent(emptySession(), { type: "event", sessionId: "s1", seq: 1, part: { type: "session_state", id: "st", state: "running" } });
  const view = applyEvent(running, { type: "event", sessionId: "s1", seq: 2, part: { type: "todo_update", id: "t:todos", items: [{ content: "Fix", status: "pending" }] } });
  const onPrompt = vi.fn(() => Promise.reject(new Error("no session s1")));
  const { box, byId } = await render({ onPrompt }, view);
  expect(byId("prompt-box")!.className).toContain("-mt-11");
  await type(box, "hello");
  await key(box, { key: "Enter" });
  expect(byId("todo-dock")!.nextElementSibling).toBe(byId("prompt-error"));
  expect(byId("todo-dock")!.className).not.toContain("pb-9");
  expect(byId("prompt-box")!.className).not.toContain("-mt-11");
});

it("the header holds no model chooser; the prompt toolbar shows model, effort and permission mode", async () => {
  const view = { ...emptySession(), permissionMode: "plan" as const, effort: "high" as const };
  const { el, byId } = await render({}, view);
  expect(el.querySelector("header [data-testid=session-model]")).toBeNull();
  expect(byId("prompt-toolbar")!.contains(byId("session-model"))).toBe(true);
  expect(byId("session-model")!.textContent).toContain("Default (recommended)");
  expect(byId("mode-select")!.textContent).toContain("Plan mode");
  expect(byId("effort-select")!.textContent).toContain("High");
});

it("narrow screen: the toolbar choosers wrap to a second row instead of shrinking the model name away", async () => {
  // jsdom has no layout; flex-wrap breaks lines at each item's content width, so a chooser never shrinks while others share its row.
  const { byId } = await render();
  const choosers = byId("session-model")!.parentElement!;
  expect(choosers.className.split(" ")).toContain("flex-wrap");
  expect(choosers.contains(byId("mode-select")) && choosers.contains(byId("effort-select"))).toBe(true);
  expect(byId("prompt-toolbar")!.className).not.toMatch(/(^| )h-\d/);
});

it("the model picker drops the parenthesised note where short, and ring + send sit in a right group", async () => {
  expect(["Default (recommended)", "Sonnet 5.5", "Opus 5.5 (1M context)", "(x)"].map(shortModel)).toEqual(["Default model", "Sonnet 5.5", "Opus 5.5 (1M context)", "(x)"]);
  const view = applyEvent(emptySession(), { type: "event", sessionId: "s1", seq: 1, part: { type: "context_usage", id: "context_usage", usage: { totalTokens: 100, maxTokens: 1000, percentage: 10, categories: [] } } });
  const { byId } = await render({}, view);
  // jsdom shows both labels (CSS picks one by the toolbar width); the full name stays the accessible name.
  expect(byId("session-model")!.textContent).toContain("Default modelDefault (recommended)");
  expect(byId("session-model")!.getAttribute("aria-label")).toBe("Default (recommended), Model");
  const right = byId("send")!.parentElement!;
  expect(right.contains(byId("context-meter"))).toBe(true);
});

it("hides the effort chooser for a model without effort support", async () => {
  const { byId } = await render({ session: { id: "s1", cwd: "/tmp", state: "idle", model: "haiku", permissionMode: "default", effort: "default", permissionModes: ["default"] } });
  expect(byId("session-model")!.textContent).toContain("Haiku 4.5");
  expect(byId("effort-select")).toBeNull();
});

it("Shift+Tab cycles the permission mode like Claude Code, also while the picker is open", async () => {
  const onMode = vi.fn();
  const { box, rerender } = await render({ onMode });
  await key(box, { key: "Tab", shiftKey: true });
  expect(onMode).toHaveBeenLastCalledWith("acceptEdits");
  await rerender({ view: { ...emptySession(), permissionMode: "plan", commands: [{ name: "review", description: "", argumentHint: "" }] } });
  await type(box, "/");
  expect(box.getAttribute("aria-expanded")).toBe("true");
  await key(box, { key: "Tab", shiftKey: true });
  expect(onMode).toHaveBeenLastCalledWith("default");
});

it("GH-684: Shift+Tab in a session with agents cycles build, plan, review, build and leaves the permission mode alone", async () => {
  const onMode = vi.fn();
  const onAgent = vi.fn();
  const caps = { ...ALL_CAPABILITIES, permissionModes: ["default", "acceptEdits"] as never, agents: true };
  const agents = [{ name: "build" }, { name: "plan" }, { name: "review" }];
  const session = { id: "s1", cwd: "/tmp", state: "idle" as const, model: "default", permissionMode: "default" as const, effort: "default" as const, permissionModes: ["default", "acceptEdits"] as never, capabilities: caps, agent: "build" };
  const { box, rerender } = await render({ onMode, onAgent, session }, { ...emptySession(), agents });
  await key(box, { key: "Tab", shiftKey: true });
  expect(onAgent).toHaveBeenLastCalledWith("plan");
  await rerender({ session: { ...session, agent: "plan" } });
  await key(box, { key: "Tab", shiftKey: true });
  expect(onAgent).toHaveBeenLastCalledWith("review");
  await rerender({ session: { ...session, agent: "review" } });
  await key(box, { key: "Tab", shiftKey: true });
  expect(onAgent).toHaveBeenLastCalledWith("build");
  expect(onMode).not.toHaveBeenCalled();
});

it("GH-684: Shift+Tab in an OpenCode session before the agent list arrives, or after it failed, cycles the known agents and never the permission mode", async () => {
  const onMode = vi.fn();
  const onAgent = vi.fn();
  const caps = { ...ALL_CAPABILITIES, permissionModes: ["default", "acceptEdits"] as never, agents: true };
  const session = { id: "s1", cwd: "/tmp", state: "idle" as const, model: "default", permissionMode: "default" as const, effort: "default" as const, permissionModes: ["default", "acceptEdits"] as never, capabilities: caps, agent: "build" };
  // The list is unknown (no agents part yet): build and plan are always there.
  const { box, rerender } = await render({ onMode, onAgent, session }, emptySession());
  await key(box, { key: "Tab", shiftKey: true });
  expect(onAgent).toHaveBeenLastCalledWith("plan");
  // The list failed: the same.
  await rerender({ session: { ...session, agent: "plan" }, view: { ...emptySession(), agents: [], agentsFailed: true } });
  await key(box, { key: "Tab", shiftKey: true });
  expect(onAgent).toHaveBeenLastCalledWith("build");
  // A custom agent chosen before the list arrived stays in the cycle.
  await rerender({ session: { ...session, agent: "review" }, view: emptySession() });
  await key(box, { key: "Tab", shiftKey: true });
  expect(onAgent).toHaveBeenLastCalledWith("build");
  expect(onMode).not.toHaveBeenCalled();
});

it("choosing in a toolbar chooser reports the new value", async () => {
  const onEffort = vi.fn();
  const { byId } = await render({ onEffort });
  byId("effort-select")!.click(); await settle();
  const option = [...document.querySelectorAll<HTMLElement>("[role=option]")].find((o) => collapse(o.textContent) === "Max");
  expect(option).toBeDefined();
  await pick(option!);
  expect(onEffort).toHaveBeenCalledWith("max");
});

it("attach: an image goes into the image strip, another file is uploaded and becomes an @path mention", async () => {
  const onUpload = vi.fn(async (f: File) => `/tmp/claude-ui-uploads/u-1/${f.name}`);
  const { byId, box } = await render({ onUpload });
  await type(box, "look at");
  const input = byId("attach-input") as HTMLInputElement;
  const png = new File([Uint8Array.from(atob("iVBORw0KGgo="), (c) => c.charCodeAt(0))], "a.png", { type: "image/png" });
  const txt = new File(["hi"], "my notes.txt", { type: "text/plain" });
  Object.defineProperty(input, "files", { value: [png, txt], configurable: true });
  input.dispatchEvent(new Event("change", { bubbles: true })); await settle();
  await vi.waitFor(() => expect(box.value).toBe('look at @"/tmp/claude-ui-uploads/u-1/my notes.txt" '));
  expect(onUpload).toHaveBeenCalledTimes(1);
  expect(byId("image-strip")!.querySelectorAll("img")).toHaveLength(1);
});

it("attach: an image type the API does not take (svg, bmp, heic) is uploaded as @path, not dropped", async () => {
  const onUpload = vi.fn(async (f: File) => `/u/${f.name}`);
  const { byId, box } = await render({ onUpload });
  const input = byId("attach-input") as HTMLInputElement;
  const files = [
    new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" }),
    new File(["BM"], "scan.bmp", { type: "image/bmp" }),
    new File(["x"], "photo.heic", { type: "image/heic" }),
  ];
  Object.defineProperty(input, "files", { value: files, configurable: true });
  input.dispatchEvent(new Event("change", { bubbles: true })); await settle();
  await vi.waitFor(() => expect(box.value).toBe("@/u/logo.svg @/u/scan.bmp @/u/photo.heic "));
  expect(byId("image-strip")).toBeNull();
});

// ---- OS files pasted or dropped on the prompt box (GH-613) ----

const fileEvent = (box: HTMLElement, type: "paste" | "drop", files: File[], dirs: string[] = []) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  const items = [
    ...files.map((f) => ({ kind: "file", getAsFile: () => f, webkitGetAsEntry: () => ({ isDirectory: false, isFile: true, name: f.name }) })),
    ...dirs.map((name) => ({ kind: "file", getAsFile: () => new File([], name), webkitGetAsEntry: () => ({ isDirectory: true, isFile: false, name }) })),
  ];
  const dt = { files, items, getData: () => (files[0]?.name ?? "") };
  Object.defineProperty(e, type === "paste" ? "clipboardData" : "dataTransfer", { value: dt });
  act(() => void box.dispatchEvent(e));
  return e;
};

it.each(["paste", "drop"] as const)("GH-613: a folder %s with a file is skipped with an error; the file is attached, its name not inserted as text", { tags: ["regression"] }, async (type) => {
  const onUpload = vi.fn(async (f: File) => `/u/${f.name}`);
  const { box, byId } = await render({ onUpload });
  const e = fileEvent(type === "paste" ? box : box.parentElement!, type, [new File(["hi"], "a.txt", { type: "text/plain" })], ["dir"]);
  expect(e.defaultPrevented).toBe(true);
  await vi.waitFor(() => expect(box.value).toBe("@/u/a.txt "));
  expect(onUpload).toHaveBeenCalledTimes(1);
  expect(byId("prompt-error")!.textContent).toBe("Folders cannot be attached; mention them with @.");
});

it("attach: a file above the upload limit is refused before it is read or uploaded", async () => {
  const onUpload = vi.fn(async () => "/x");
  const { byId } = await render({ onUpload });
  const input = byId("attach-input") as HTMLInputElement;
  const big = new File(["x"], "big.bin");
  Object.defineProperty(big, "size", { value: 20 * 1024 * 1024 + 1 });
  Object.defineProperty(input, "files", { value: [big], configurable: true });
  input.dispatchEvent(new Event("change", { bubbles: true })); await settle();
  await vi.waitFor(() => expect(byId("prompt-error")!.textContent).toBe("Attach failed: big.bin is larger than 20 MB"));
  expect(onUpload).not.toHaveBeenCalled();
});

it("attach: a successful attach clears the error of an earlier failed attach", async () => {
  const { byId } = await render({ onUpload: async (f: File) => `/tmp/claude-ui-x/u-abc123/${f.name}` });
  const input = byId("attach-input") as HTMLInputElement;
  const big = new File(["x"], "big.bin");
  Object.defineProperty(big, "size", { value: 20 * 1024 * 1024 + 1 });
  Object.defineProperty(input, "files", { value: [big], configurable: true });
  input.dispatchEvent(new Event("change", { bubbles: true })); await settle();
  await vi.waitFor(() => expect(byId("prompt-error")).not.toBeNull());
  Object.defineProperty(input, "files", { value: [new File(["hi"], "notes.txt")], configurable: true });
  input.dispatchEvent(new Event("change", { bubbles: true })); await settle();
  await vi.waitFor(() => expect(byId("prompt-error")).toBeNull());
});

it("attach: a successful attach keeps a send error, which only a send clears", async () => {
  const { byId, box } = await render({ onPrompt: () => Promise.reject(new Error("no session s1")), onUpload: async (f: File) => `/u/${f.name}` });
  await type(box, "hello");
  await key(box, { key: "Enter" });
  await vi.waitFor(() => expect(byId("prompt-error")).not.toBeNull());
  const input = byId("attach-input") as HTMLInputElement;
  Object.defineProperty(input, "files", { value: [new File(["hi"], "notes.txt")], configurable: true });
  input.dispatchEvent(new Event("change", { bubbles: true })); await settle();
  await vi.waitFor(() => expect(box.value).toContain("@/u/notes.txt"));
  expect(byId("prompt-error")!.textContent).toContain("no session s1");
});

it("user bubble: an attached file shows as a file name chip, not its upload path", async () => {
  const text = 'read @/tmp/claude-ui-Ab12Cd/u-Xy34Ef/notes.txt and @"/tmp/claude-ui-Ab12Cd/u-Zz99Qq/my notes.md" @src/a.ts';
  const view = applyEvent(emptySession(), { type: "event", sessionId: "s1", seq: 1, part: { type: "user_text", id: "u1", text, images: [] } });
  const { byId } = await render({}, view);
  const msg = byId("user-message")!;
  expect([...msg.querySelectorAll('[data-testid="attachment"]')].map((c) => squash(c.textContent))).toEqual(["notes.txtTXT", "my notes.mdMD"].map(squash));
  expect(msg.textContent).not.toContain("/tmp/claude-ui");
  expect(msg.textContent).toContain("read and @src/a.ts");
});

it("send button sends; while a turn runs with nothing typed it is a stop button", async () => {
  const onPrompt = vi.fn(async () => {});
  const onQueue = vi.fn(async () => {});
  const onInterrupt = vi.fn();
  const { byId, box } = await render({ onPrompt, onQueue, onInterrupt }, { ...emptySession(), state: "running" });
  byId("toolbar-stop")!.click(); await settle();
  expect(onInterrupt).toHaveBeenCalled();
  await type(box, "steer");
  expect(byId("toolbar-stop")).not.toBeNull();
  byId("send")!.click(); await settle();
  expect(onPrompt).toHaveBeenCalledWith("steer", []);
  expect(onQueue).not.toHaveBeenCalled();
});

it.each([["codex", true], ["opencode", undefined], ["claude", false]] as const)("idle with background work, %s: Stop shows only when it ends that work", async (engine, idleStop) => {
  const onInterrupt = vi.fn();
  const session = { id: "s1", cwd: "/tmp", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], engine, capabilities: { ...ALL_CAPABILITIES, idleStop } } as ComponentProps<typeof SessionPane>["session"];
  const { byId } = await render({ onInterrupt, session, view: { ...emptySession(), working: true } });
  const button = byId("prompt-toolbar")!.querySelector<HTMLButtonElement>("button[data-state]")!;
  expect(button.dataset.state).toBe(engine === "claude" ? "idle" : "running");
  button.click(); await settle();
  expect(onInterrupt).toHaveBeenCalledTimes(engine === "claude" ? 0 : 1);
});

it("send button follows the session state: label, tooltip, spinner, needs input, disconnected", async () => {
  const onInterrupt = vi.fn();
  const { byId, box, rerender } = await render({ onInterrupt });
  const button = () => byId("prompt-toolbar")!.querySelector<HTMLButtonElement>("button[data-state]")!;
  expect(button().dataset.state).toBe("idle");
  expect(button().getAttribute("aria-label")).toBe("Send");
  expect(button().disabled).toBe(true);
  expect(button().querySelector(".animate-spin")).toBeNull();

  await rerender({ view: { ...emptySession(), state: "running" } });
  expect(button().dataset.state).toBe("running");
  expect(button().getAttribute("aria-label")).toBe("Claude is working. Stop");
  expect(button().title).toBe("Claude is working. Stop (Esc)");
  const spin = button().querySelector("svg.animate-spin")!;
  expect(spin.getAttribute("class")).toContain("motion-reduce:animate-none");
  await type(box, "steer");
  expect(button().getAttribute("aria-label")).toBe("Claude is working. Steer");
  expect(button().querySelector("svg.animate-spin")).not.toBeNull();
  await type(box, "");

  await rerender({ view: { ...emptySession(), state: "needs_input" } });
  expect(button().dataset.state).toBe("needs_input");
  expect(button().getAttribute("aria-label")).toBe("Claude needs your input. Stop");
  expect(button().className).toContain("motion-safe:animate-pulse");
  button().click(); await settle();
  expect(onInterrupt).toHaveBeenCalledTimes(1);

  // GH-1102: an OpenCode session's Stop names OpenCode, also in the prompt box placeholder.
  const oc: ComponentProps<typeof SessionPane>["session"] = { id: "s1", cwd: "/tmp", state: "running", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], engine: "opencode" };
  await rerender({ session: oc, view: { ...emptySession(), state: "running" } });
  expect(button().getAttribute("aria-label")).toBe("OpenCode is working. Stop");
  expect(box.placeholder).toMatch(/^OpenCode is working… \(/);
  await rerender({ session: oc, view: { ...emptySession(), state: "needs_input" } });
  expect(button().getAttribute("aria-label")).toBe("OpenCode needs your input. Stop");
  await rerender({ session: { ...oc, engine: undefined }, view: emptySession() });

  await rerender({ connected: false, view: { ...emptySession(), state: "running" } });
  await type(box, "hi");
  expect(button().dataset.state).toBe("disconnected");
  expect(button().getAttribute("aria-label")).toBe("Disconnected from the daemon");
  expect(button().disabled).toBe(true);

  await rerender({ connected: true, view: { ...emptySession(), state: "idle" } });
  expect(button().dataset.state).toBe("idle");
  expect(button().disabled).toBe(false);
});

it("focus moves from the send button to the prompt box when the button becomes disabled (keyboard stop, send)", async () => {
  const { byId, box, rerender } = await render({}, { ...emptySession(), state: "running" });
  byId("toolbar-stop")!.focus();
  await rerender({ view: { ...emptySession(), state: "idle" } });
  expect(document.activeElement).toBe(box);
  await type(box, "hi");
  byId("send")!.focus();
  await rerender({ connected: false });
  expect(document.activeElement).toBe(box);
  // Chrome blurs the button as soon as it is disabled, before React's effects run.
  await rerender({ connected: true });
  const send = byId("send") as HTMLButtonElement;
  send.focus();
  send.disabled = true;
  send.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); await settle();
  expect(document.activeElement).toBe(box);
});

const ALL_MODES = ["default", "acceptEdits", "plan", "auto", "dontAsk", "bypassPermissions"] as const;
const openModes = async (byId: (id: string) => HTMLElement | null) => {
  byId("mode-select")!.click(); await settle();
  return [...document.querySelectorAll<HTMLElement>("[role=option]")].map((o) => collapse(o.textContent));
};

it("the permission mode picker lists Auto mode and Don't ask (deny unapproved) next to the other modes; no Auto mode when the model does not offer it", async () => {
  const { byId } = await render({ session: { id: "s1", cwd: "/tmp", state: "idle", model: "sonnet", permissionMode: "default", effort: "default", permissionModes: [...ALL_MODES] } });
  expect(await openModes(byId)).toEqual(["Ask before edits", "Edit automatically", "Plan mode", "Auto mode", "Don't ask (deny unapproved)", "Bypass permissions"]);
  unmount();
  const haiku = await render({ session: { id: "s1", cwd: "/tmp", state: "idle", model: "haiku", permissionMode: "default", effort: "default", permissionModes: ["default", "acceptEdits", "plan", "dontAsk"] } });
  expect(await openModes(haiku.byId)).not.toContain("Auto mode");
});

it("Shift+Tab goes Plan, Auto mode, Bypass and never stops at Don't ask", async () => {
  const onMode = vi.fn();
  const session = { id: "s1", cwd: "/tmp", state: "idle" as const, model: "sonnet", permissionMode: "plan" as const, effort: "default" as const, permissionModes: [...ALL_MODES] };
  const { box, rerender } = await render({ onMode, session });
  await key(box, { key: "Tab", shiftKey: true });
  expect(onMode).toHaveBeenLastCalledWith("auto");
  await rerender({ session: { ...session, permissionMode: "auto" } });
  await key(box, { key: "Tab", shiftKey: true });
  expect(onMode).toHaveBeenLastCalledWith("bypassPermissions");
  // From Don't ask the cycle restarts at Ask.
  await rerender({ session: { ...session, permissionMode: "dontAsk" } });
  await key(box, { key: "Tab", shiftKey: true });
  expect(onMode).toHaveBeenLastCalledWith("default");
});

it("GH-1077: a coordinator's detached question keeps the prompt box under its card: /clear goes as a prompt; a blocking question still replaces the box", async () => {
  const q = { header: "H", question: "Which?", options: [{ label: "npm", description: "" }], multiSelect: false };
  const ask = (detached: boolean) =>
    applyEvent(emptySession(), { type: "event", sessionId: "s1", seq: 1, part: { type: "question", id: "q1", requestId: "q1", toolUseId: "t1", settled: false, questions: [q], ...(detached && { detached: true as const }) } });
  const onPrompt = vi.fn(async () => {});
  const { el, box, rerender } = await render({ onPrompt }, ask(true));
  expect(el.textContent).toContain("Which?");
  expect(box).not.toBeNull();
  await type(box, "/clear");
  await key(box, { key: "Enter" });
  expect(onPrompt).toHaveBeenCalledWith("/clear", []);
  await rerender({ view: ask(false) });
  expect(el.textContent).toContain("Which?");
  expect(el.querySelector("textarea")).toBeNull();
});

it("question dock pages through the questions: Next, Back, Submit sends every answer", async () => {
  const onAnswer = vi.fn();
  const q = { header: "H", options: [{ label: "npm", description: "" }, { label: "pnpm", description: "" }], multiSelect: false };
  const part = { type: "question" as const, id: "q1", requestId: "q1", toolUseId: "t1", settled: false, questions: [{ ...q, question: "A?" }, { ...q, question: "B?", multiSelect: true }] };
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  root.render(QuestionPanel, { part: part, onAnswer: onAnswer }); await settle();
  unmount = () => (root.unmount(), el.remove());
  const button = (t: string) => [...el.querySelectorAll("button")].find((b) => collapse(b.textContent) === t)!;
  const option = (t: string) => [...el.querySelectorAll("label")].find((l) => collapse(l.textContent).startsWith(t))!.querySelector("input")!;
  option("pnpm").click(); await settle();
  button("Next").click(); await settle();
  expect(el.textContent).toContain("2 of 2 questions");
  button("Back").click(); await settle();
  expect(option("pnpm").checked).toBe(true);
  button("Next").click(); await settle();
  option("npm").click(); await settle();
  button("Submit").click(); await settle();
  expect(onAnswer).toHaveBeenCalledWith({ "A?": "pnpm", "B?": "npm" }, { "A?": ["pnpm"], "B?": ["npm"] });
});

it("the context meter sits in the prompt box toolbar once the session reports its usage", async () => {
  const { byId } = await render({}, emptySession());
  expect(byId("context-meter")).toBeNull();
  const view = { ...emptySession(), contextUsage: { totalTokens: 1000, maxTokens: 200000, percentage: 1, categories: [] } };
  unmount();
  const { byId: _2 } = await render({}, view);
  expect(_2("prompt-toolbar")!.contains(_2("context-meter"))).toBe(true);
});

it("the rewind panel opened from the palette stays open while typing in the prompt box", async () => {
  const view = applyEvent(emptySession(), { type: "event", sessionId: "s1", seq: 1, part: { type: "user_text", id: "u1", text: "hello", images: [] } });
  const { byId, box } = await render({ rewindTo: "u1" }, view);
  expect(byId("rewind-panel")).not.toBeNull();
  await type(box, "a");
  await type(box, "ab");
  expect(byId("rewind-panel")).not.toBeNull();
  const errors: unknown[] = [];
  const onError = (e: ErrorEvent) => (errors.push(e.error), e.preventDefault());
  window.addEventListener("error", onError);
  unmount();
  unmount = noop;
  window.removeEventListener("error", onError);
  expect(errors).toEqual([]);
});

it("the @-mention picker searches again once the daemon reconnects", async () => {
  let online = false;
  const onSearch = vi.fn(async () => (online ? ["docs/spec.md"] : Promise.reject(new Error("the daemon is reconnecting"))));
  const { el, box, rerender } = await render({ connected: false, onSearch });
  await type(box, "@sp");
  expect(el.querySelector('[data-testid="mention-picker"]')).toBeNull();
  online = true;
  await rerender({ connected: true });
  expect(el.querySelector('[data-testid="mention-picker"]')?.textContent).toContain("spec.md");
});

it("GH-983: the @-mention picker lists OpenCode subagents above files; Enter inserts `@name `; a Claude view has no agent row", async () => {
  const onSearch = async () => ["explore.md", "docs/spec.md"];
  const view = { ...emptySession(), subagents: [{ name: "explore", description: "Fast read-only search" }, { name: "general" }] };
  const { el, box, byId } = await render({ onSearch }, view);
  await type(box, "@ex");
  const options = () => [...el.querySelectorAll("[role=option]")].map((o) => squash(o.textContent));
  expect(options()).toEqual([squash("@exploreFast read-only search"), "@explore.md", "@docs/spec.md"]);
  expect(el.querySelector('[data-testid="mention-picker"]')?.getAttribute("aria-label")).toBe("Agents and files");
  expect(el.querySelector('[data-testid="mention-agent"]')?.getAttribute("aria-label")).toBe("@explore, subagent: Fast read-only search");
  await key(box, { key: "Enter" });
  expect(box.value).toBe("@explore ");
  expect(byId("mention-picker")).toBeNull();
  // A file row below the agent row: ArrowDown reaches it and Enter inserts that path.
  await type(box, "@ex");
  await key(box, { key: "ArrowDown" });
  await key(box, { key: "Enter" });
  expect(box.value).toBe("@explore.md ");
  unmount();
  const claude = await render({ onSearch }, emptySession());
  await type(claude.box, "@ex");
  expect(claude.el.querySelectorAll('[data-testid="mention-agent"]')).toHaveLength(0);
  expect(claude.el.querySelector('[data-testid="mention-picker"]')?.getAttribute("aria-label")).toBe("Files");
});

it("on a touch screen a stop does not move focus to the prompt box (no soft keyboard)", async () => {
  const mm = window.matchMedia;
  window.matchMedia = ((q: string) => ({ matches: q.includes("pointer: coarse"), media: q, addEventListener() {}, removeEventListener() {} })) as never;
  try {
    const { byId, box, rerender } = await render({}, { ...emptySession(), state: "running" });
    byId("toolbar-stop")!.focus();
    await rerender({ view: { ...emptySession(), state: "idle" } });
    expect(document.activeElement).not.toBe(box);
  } finally {
    window.matchMedia = mm;
  }
});

it("/skills is the CLI's own command when the session's list has one; /help alone still opens the dialog", async () => {
  const onPrompt = vi.fn(async () => {});
  const onDialog = vi.fn();
  const { box } = await render({ onPrompt, onDialog }, { ...emptySession(), commands: [{ name: "skills", description: "CLI skills", argumentHint: "" }] });
  await type(box, "/skills");
  await key(box, { key: "Enter" });
  expect(onPrompt).toHaveBeenCalledWith("/skills", []);
  expect(onDialog).not.toHaveBeenCalled();
  await type(box, "/help");
  await key(box, { key: "Enter" });
  expect(onDialog).toHaveBeenCalledWith("skills");
});

it("/plugins alone opens Manage Plugins; a session command of that name is sent instead", async () => {
  const onPrompt = vi.fn(async () => {});
  const onDialog = vi.fn();
  const { box, rerender } = await render({ onPrompt, onDialog });
  await type(box, "/marketplace");
  await key(box, { key: "Enter" });
  expect(onDialog).toHaveBeenCalledWith("plugins");
  expect(onPrompt).not.toHaveBeenCalled();
  const view = applyEvent(emptySession(), { type: "event", sessionId: "s1", seq: 1, part: { type: "commands", id: "commands", commands: [{ name: "plugin", description: "CLI plugin", argumentHint: "" }] } });
  await rerender({ view });
  await type(box, "/plugin");
  await key(box, { key: "Enter" });
  expect(onPrompt).toHaveBeenCalledWith("/plugin", []);
  expect(onDialog).toHaveBeenCalledTimes(1);
});

it("a slash command picked mid-message replaces only the token, sends nothing, and dialog commands are not listed", async () => {
  const onPrompt = vi.fn(async () => {});
  const { el, box } = await render({ onPrompt, onDialog: noop }, { ...emptySession(), commands: [{ name: "review", description: "", argumentHint: "<pr>" }] });
  await type(box, "fix the bug, then /");
  const rows = [...el.querySelectorAll('[role="listbox"] [role=option]')].map((o) => o.textContent);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toContain("/review");
  await key(box, { key: "Enter" });
  expect(box.value).toBe("fix the bug, then /review ");
  expect(box.selectionStart).toBe(box.value.length);
  expect(onPrompt).not.toHaveBeenCalled();
  expect(box.getAttribute("aria-expanded")).toBe("false");
});

it("Tab on a mid-message slash token and Esc", async () => {
  const { box } = await render({}, { ...emptySession(), commands: [{ name: "review", description: "", argumentHint: "" }] });
  await type(box, "go /re");
  await key(box, { key: "Escape" });
  expect(box.getAttribute("aria-expanded")).toBe("false");
  await type(box, "go /rev");
  await key(box, { key: "Tab" });
  expect(box.value).toBe("go /review ");
});

it("a pick that leaves the text as it was still moves the caret out of the token", async () => {
  const { box } = await render({}, { ...emptySession(), commands: [{ name: "rv-skill", description: "", argumentHint: "" }] });
  await type(box, "run /rv-skill now");
  await act(async () => {
    box.focus();
    box.setSelectionRange(7, 7);
    box.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "ArrowLeft" }));
  });
  await key(box, { key: "Enter" });
  expect(box.value).toBe("run /rv-skill now");
  expect(box.selectionStart).toBe(14);
});

it('user bubble: "> " lines render as a markdown blockquote, the rest as a paragraph', async () => {
  const user = (text: string) => applyEvent(emptySession(), { type: "event", sessionId: "s1", seq: 1, part: { type: "user_text", id: "u1", text, images: [] } });
  const d = await render({}, user("> first\n> second\n\nmy reply"));
  expect(d.el.querySelector("blockquote")?.textContent?.trim()).toBe("first\nsecond");
  expect([...d.el.querySelectorAll("p")].some((p) => p.textContent === "my reply")).toBe(true);
  await d.rerender({ view: user("no quote") });
  expect(d.el.querySelector("blockquote")).toBeNull();
});

it('an insert starting with ">" is appended at the end of the draft, not at the caret; a second one stacks below', async () => {
  const d = await render();
  await type(d.box, "draft");
  d.box.setSelectionRange(0, 0);
  await d.rerender({ insert: "> a\n\n" });
  expect(d.box.value).toBe("draft\n\n> a\n\n");
  expect(d.box.selectionStart).toBe(d.box.value.length);
  expect(document.activeElement).toBe(d.box);
  await d.rerender({ insert: undefined });
  await d.rerender({ insert: "> b\n\n" });
  expect(d.box.value).toBe("draft\n\n> a\n\n> b\n\n");
});

const bashPart = (over: object = {}) => ({ type: "event" as const, sessionId: "s1", seq: 1, part: { type: "bash" as const, id: "b1", command: "ls", stdout: "", stderr: "", status: "running" as const, ...over } });

it('bash mode: "!" at caret 0 enters it ("!" badge, placeholder), is not inserted', async () => {
  const { box, byId } = await render({ onBash: async () => {} });
  await key(box, { key: "!" });
  expect(byId("bash-mode")!.textContent).toBe("!");
  expect(box.placeholder).toContain("Run a shell command");
  expect(box.getAttribute("aria-label")).toBe("Shell command");
  expect(box.value).toBe("");
});

it('bash mode: "!" not at caret 0 is plain text; no bash mode without onBash (no project yet)', async () => {
  const a = await render({ onBash: async () => {} });
  await type(a.box, "echo ");
  await key(a.box, { key: "!" });
  expect(a.byId("bash-mode")).toBeNull();
  unmount();
  const b = await render();
  await key(b.box, { key: "!" });
  expect(b.byId("bash-mode")).toBeNull();
});

it("bash mode: Esc and Backspace on an empty box leave it; Esc stops nothing while idle", async () => {
  const onInterrupt = vi.fn();
  const { box, byId } = await render({ onBash: async () => {}, onInterrupt });
  await key(box, { key: "!" });
  await key(box, { key: "Escape" });
  expect(byId("bash-mode")).toBeNull();
  await key(box, { key: "!" });
  await key(box, { key: "Backspace" });
  expect(byId("bash-mode")).toBeNull();
  expect(onInterrupt).not.toHaveBeenCalled();
});

it("bash mode: no slash or mention picker", async () => {
  const { el, box } = await render({ onBash: async () => {}, onSearch: async () => ["a.ts"] });
  await key(box, { key: "!" });
  await type(box, "/");
  await type(box, "ls @a");
  expect(el.querySelector('[role="listbox"]')).toBeNull();
});

it('bash mode: Enter runs the trimmed command via onBash, clears the box, back to prompt mode; a rejected run puts the text back in bash mode with "Command not run"', async () => {
  const onBash = vi.fn(async () => {});
  const onPrompt = vi.fn(async () => {});
  const d = await render({ onBash, onPrompt });
  await key(d.box, { key: "!" });
  await type(d.box, "  ls -la ");
  await key(d.box, { key: "Enter" });
  expect(onBash).toHaveBeenCalledWith("ls -la");
  expect(onPrompt).not.toHaveBeenCalled();
  expect(d.box.value).toBe("");
  expect(d.byId("bash-mode")).toBeNull();
  unmount();
  const fail = await render({ onBash: () => Promise.reject(new Error("busy")) });
  await key(fail.box, { key: "!" });
  await type(fail.box, "ls");
  await key(fail.box, { key: "Enter" });
  expect(fail.box.value).toBe("ls");
  expect(fail.byId("bash-mode")).not.toBeNull();
  expect(fail.byId("prompt-error")!.textContent).toBe("Command not run: busy");
});

it("while a bash part runs the box shows Stop and Esc calls onInterrupt", async () => {
  const onInterrupt = vi.fn();
  const { byId } = await render({ onInterrupt }, applyEvent(emptySession(), bashPart()));
  expect(byId("toolbar-stop")).not.toBeNull();
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); await settle();
  expect(onInterrupt).toHaveBeenCalled();
});

it("renders a bash part as a bash card: $ command, output, exit code line; stopped label", async () => {
  const done = applyEvent(emptySession(), bashPart({ command: "ls /x", stdout: "out", stderr: "no such file", status: "error", exitCode: 2 }));
  const a = await render({}, done);
  expect(a.byId("bash-card")!.textContent).toContain("$ ls /x");
  expect(a.byId("bash-card")!.textContent).toContain("out");
  expect(a.byId("bash-card")!.textContent).toContain("Exit code 2");
  unmount();
  const b = await render({}, applyEvent(emptySession(), bashPart({ status: "stopped" })));
  expect(b.byId("bash-card")!.textContent).toContain("Stopped");
});

it("a running ! card shows Run in background and sends its part id; a moved one shows Running in background, no button, and the box is free (GH-485)", async () => {
  const onBackgroundShell = vi.fn(async () => ({}));
  const running = await render({ onBackgroundShell }, applyEvent(emptySession(), bashPart()));
  const button = () => running.byId("bash-card")!.querySelector<HTMLButtonElement>('[data-testid="run-in-background"]');
  expect(button()).not.toBeNull();
  button()!.click(); await settle();
  expect(onBackgroundShell).toHaveBeenCalledWith("b1");
  unmount();
  const moved = await render({ onBackgroundShell }, applyEvent(emptySession(), bashPart({ shell: "background" })));
  expect(moved.byId("bash-card")!.querySelector('[data-testid="run-in-background"]')).toBeNull();
  expect(moved.byId("bash-card")!.textContent).toContain("Running in background");
  expect(moved.byId("bash-card")!.getAttribute("data-shell")).toBe("background");
  expect(moved.byId("toolbar-stop")).toBeNull();
});

it("bash mode: an inserted quote leaves bash mode first, so it is never run as a command", async () => {
  const { byId, rerender } = await render({ onBash: async () => {} });
  await key(document.querySelector("textarea")!, { key: "!" });
  expect(byId("bash-mode")).not.toBeNull();
  await rerender({ insert: "> quoted" });
  expect(byId("bash-mode")).toBeNull();
});

it("GH-710 terminal output inserted while typing in bash mode leaves bash mode and becomes its own paragraph", async () => {
  const { byId, box, rerender } = await render({ onBash: async () => {} });
  await key(document.querySelector("textarea")!, { key: "!" });
  await type(box, "ls");
  const snippet = 'Output of terminal "Terminal 1" in `/p`:\n```text\nout\n```\n';
  await rerender({ insert: snippet });
  expect(byId("bash-mode")).toBeNull();
  expect(box.value).toBe(`ls\n\n${snippet}`);
});

it("without CSS field-sizing the prompt box height follows its content and returns to the default after send", async () => {
  vi.stubGlobal("CSS", { supports: () => false });
  const desc = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "scrollHeight");
  Object.defineProperty(HTMLTextAreaElement.prototype, "scrollHeight", { configurable: true, get() { return 20 * (this.value.split("\n").length + 1); } });
  try {
    const { box } = await render();
    expect(box.style.height).toBe("40px");
    await type(box, "a\nb\nc\nd\ne\nf");
    expect(box.style.height).toBe("140px");
    await key(box, { key: "Enter" });
    expect(box.value).toBe("");
    expect(box.style.height).toBe("40px");
  } finally {
    vi.unstubAllGlobals();
    if (desc) Object.defineProperty(HTMLTextAreaElement.prototype, "scrollHeight", desc);
    else delete (HTMLTextAreaElement.prototype as { scrollHeight?: number }).scrollHeight;
  }
});

// GH-165: one Stop (the prompt box's), no running chip in the session header, no header row on a phone.
const phone = (on: boolean) => {
  const mm = window.matchMedia;
  window.matchMedia = ((q: string) => ({ matches: on && q.includes("40rem"), media: q, addEventListener() {}, removeEventListener() {} })) as never;
  return () => void (window.matchMedia = mm);
};

it("GH-165: a running turn has exactly one Stop, in the prompt box; the header has none and no state chip", async () => {
  const onInterrupt = vi.fn();
  const { el, byId } = await render({ onInterrupt }, { ...emptySession(), state: "running" });
  expect(byId("stop")).toBeNull();
  expect(byId("session-state")).toBeNull();
  expect([...el.querySelectorAll("button")].filter((b) => /^Stop\b/.test(b.textContent ?? "") || /Stop/.test(b.title))).toHaveLength(1);
  expect(el.querySelectorAll('[data-testid="toolbar-stop"]')).toHaveLength(1);
  expect(byId("session-header")).not.toBeNull();
});

it("the session header shows a static engine tag next to the project", async () => {
  const b = await render({ session: { id: "s2", cwd: "/tmp", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], engine: "opencode" } });
  const tag = b.byId("session-header")!.querySelector('[data-testid="engine-tag"]')!;
  expect(collapse(tag.textContent)).toBe("OpenCode");
  expect(tag.closest("button")).toBeNull();
});

it("GH-165: no state chip for idle, running or needs_input; error and closed keep theirs", async () => {
  for (const state of ["idle", "running", "needs_input"] as const) {
    const d = await render({}, { ...emptySession(), state });
    expect(d.byId("session-state"), state).toBeNull();
    unmount();
  }
  for (const state of ["error", "closed"] as const) {
    const d = await render({}, { ...emptySession(), state });
    expect(d.byId("session-state")!.textContent).toBe(state);
    unmount();
  }
});

it("GH-165: below sm there is no session header row", async () => {
  const back = phone(true);
  try {
    const { byId } = await render({}, { ...emptySession(), state: "error" });
    expect(byId("session-header")).toBeNull();
    expect(byId("session-project")).toBeNull();
    expect(byId("session-state")).toBeNull();
  } finally {
    back();
  }
});

it("GH-165: while steering (running, text typed) a separate Stop sits beside Steer and stops without sending", async () => {
  const onPrompt = vi.fn(async () => {});
  const onInterrupt = vi.fn();
  const { byId, box } = await render({ onPrompt, onInterrupt }, { ...emptySession(), state: "running" });
  await type(box, "also do X");
  expect(byId("send")).not.toBeNull();
  expect(byId("toolbar-stop")).not.toBeNull();
  expect(byId("toolbar-stop")!.getAttribute("aria-label")).toBe("Stop");
  byId("toolbar-stop")!.click(); await settle();
  expect(onInterrupt).toHaveBeenCalledTimes(1);
  expect(onPrompt).not.toHaveBeenCalled();
});

it("GH-165: a permission request has its own Stop that interrupts the turn", async () => {
  const onInterrupt = vi.fn();
  const view = applyEvent({ ...emptySession(), state: "needs_input" }, { type: "event", sessionId: "s1", seq: 1, part: { type: "permission_request", id: "r1", requestId: "r1", toolUseId: "t1", tool: "Bash", input: { command: "ls" }, suggestions: [], settled: false } });
  const { byId } = await render({ onInterrupt }, view);
  expect(byId("permission-stop")).not.toBeNull();
  byId("permission-stop")!.click(); await settle();
  expect(onInterrupt).toHaveBeenCalledTimes(1);
});

// GH-166: phone (below sm) prompt box on one line, settings chip, short status line.
it("GH-166: phone: the idle prompt box is one line with a short placeholder; desktop keeps two lines and the hints", async () => {
  const back = phone(true);
  try {
    const idle = await render();
    expect(idle.box.rows).toBe(1);
    expect(idle.box.placeholder).toBe("Ask Claude…");
    unmount();
    unmount();
    const oc = await render({ session: { id: "s1", cwd: "/tmp", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], engine: "opencode" } });
    expect(oc.box.placeholder).toBe("Ask OpenCode…");
    unmount();
    const busy = await render({}, { ...emptySession(), state: "running" });
    expect(busy.box.placeholder).toBe("Claude is working…");
    unmount();
  } finally {
    back();
  }
  const wide = await render();
  expect(wide.box.rows).toBe(2);
  expect(wide.box.placeholder).toContain("Enter to send");
});

it("GH-166: phone: mode, model and effort sit behind one settings chip; the toolbar is one row", async () => {
  const onModel = vi.fn();
  const back = phone(true);
  try {
    const view = { ...emptySession(), permissionMode: "plan" as const, effort: "high" as const };
    const { byId } = await render({ onModel }, view);
    expect(byId("session-model")).toBeNull();
    expect(byId("mode-select")).toBeNull();
    expect(byId("effort-select")).toBeNull();
    const chip = byId("session-settings")!;
    expect(byId("prompt-toolbar")!.contains(chip)).toBe(true);
    expect(chip.textContent).toContain("Plan");
    expect(chip.textContent).toContain("Default model");
    const name = chip.getAttribute("aria-label")!;
    expect(name.startsWith(collapse(chip.textContent))).toBe(true);
    expect(name).toContain("Plan mode");
    expect(name).toContain("Default (recommended)");
    expect(name).toContain("High");
    expect(byId("prompt-toolbar")!.className).not.toContain("flex-wrap");
    chip.click(); await settle();
    const popup = document.querySelector<HTMLElement>('[data-testid="session-settings-popup"]')!;
    expect(popup.querySelector('[data-testid="mode-select"]')).not.toBeNull();
    expect(popup.querySelector('[data-testid="session-model"]')).not.toBeNull();
    expect(popup.querySelector('[data-testid="effort-select"]')).not.toBeNull();
    popup.querySelector<HTMLElement>('[data-testid="session-model"]')!.click(); await settle();
    const option = [...document.querySelectorAll<HTMLElement>("[role=option]")].find((o) => collapse(o.textContent) === "Haiku 4.5");
    expect(option).toBeDefined();
    await pick(option!);
    expect(onModel).toHaveBeenCalledWith("haiku");
  } finally {
    back();
  }
});

it("GH-166: phone: without effort support the chip has no effort in its name or popup; agents, ring and send stay in the row", async () => {
  const back = phone(true);
  try {
    const { byId } = await render({ session: { id: "s1", cwd: "/tmp", state: "idle", model: "haiku", permissionMode: "default", effort: "default", permissionModes: ["default"] } }, { ...emptySession(), model: "haiku" });
    expect(byId("session-settings")!.getAttribute("aria-label")).not.toMatch(/effort/i);
    byId("session-settings")!.click(); await settle();
    expect(document.querySelector('[data-testid="effort-select"]')).toBeNull();
    expect(byId("attach")).not.toBeNull();
    expect(byId("send")).not.toBeNull();
  } finally {
    back();
  }
});

// GH-166: hide-on-scroll (phone fallback for reading space).
async function scrollLog(el: HTMLElement, top: number, toEnd = 1000) {
  const log = el.querySelector<HTMLElement>('[role="log"]')!;
  Object.defineProperty(log, "scrollTop", { value: top, configurable: true, writable: true });
  Object.defineProperty(log, "clientHeight", { value: 500, configurable: true, writable: true });
  Object.defineProperty(log, "scrollHeight", { value: top + 500 + toEnd, configurable: true, writable: true });
  log.dispatchEvent(new Event("scroll")); await settle();
}

it("GH-166: phone: scrolling up through an idle transcript hides the prompt dock, scrolling down shows it again", async () => {
  const back = phone(true);
  try {
    const { el, byId } = await render();
    const dock = () => byId("prompt-box")!.parentElement!.parentElement!;
    await scrollLog(el, 1000);
    expect(dock().hasAttribute("data-hidden")).toBe(false);
    await scrollLog(el, 900);
    expect(dock().hasAttribute("data-hidden")).toBe(true);
    expect(dock().className).toContain("hidden");
    expect(byId("prompt-box")).not.toBeNull();
    await scrollLog(el, 1000);
    expect(dock().hasAttribute("data-hidden")).toBe(false);
  } finally {
    back();
  }
});

it("GH-166: the dock stays while a turn runs (Stop), and on desktop", async () => {
  const back = phone(true);
  try {
    const { el, byId } = await render({}, { ...emptySession(), state: "running" });
    await scrollLog(el, 1000);
    await scrollLog(el, 800);
    expect(byId("prompt-box")!.parentElement!.parentElement!.hasAttribute("data-hidden")).toBe(false);
  } finally {
    back();
  }
  unmount();
  const wide = await render();
  await scrollLog(wide.el, 1000);
  await scrollLog(wide.el, 800);
  expect(wide.byId("prompt-box")!.parentElement!.parentElement!.hasAttribute("data-hidden")).toBe(false);
});

it("/resume is never sent, even when the CLI lists its own; text after it goes to the session search (GH-100)", async () => {
  const onPrompt = vi.fn(async () => {});
  const onDialog = vi.fn();
  const { box } = await render({ onPrompt, onDialog }, { ...emptySession(), commands: [{ name: "resume", description: "CLI resume", argumentHint: "[conversation]" }] });
  await type(box, "/resume");
  await key(box, { key: "Enter" });
  expect(onDialog).toHaveBeenLastCalledWith("resume");
  await type(box, "/resume deploy");
  await key(box, { key: "Enter" });
  expect(onDialog).toHaveBeenLastCalledWith("resume", "deploy");
  expect(onPrompt).not.toHaveBeenCalled();
});

it("/resume with an image attached still opens the session search and keeps the image (GH-100)", async () => {
  const onPrompt = vi.fn(async () => {});
  const onDialog = vi.fn();
  const { byId, box } = await render({ onPrompt, onDialog });
  const input = byId("attach-input") as HTMLInputElement;
  const png = new File([Uint8Array.from(atob("iVBORw0KGgo="), (c) => c.charCodeAt(0))], "a.png", { type: "image/png" });
  Object.defineProperty(input, "files", { value: [png], configurable: true });
  input.dispatchEvent(new Event("change", { bubbles: true })); await settle();
  await vi.waitFor(() => expect(byId("image-strip")!.querySelectorAll("img")).toHaveLength(1));
  await type(box, "/resume");
  await key(box, { key: "Enter" });
  expect(onDialog).toHaveBeenLastCalledWith("resume");
  expect(onPrompt).not.toHaveBeenCalled();
  expect(byId("image-strip")!.querySelectorAll("img")).toHaveLength(1);
});

it("an unsent prompt comes back after a reload of the page (a remount) and is gone once sent", async () => {
  localStorage.clear();
  const first = await render();
  await type(first.box, "half a thought");
  unmount(); // the page goes away: the draft is flushed on the way out
  expect(localStorage.getItem("claude-ui.draft.s1")).toBe("half a thought");
  const second = await render();
  expect(second.box.value).toBe("half a thought");
  await key(second.box, { key: "Enter" });
  expect(second.box.value).toBe("");
  expect(localStorage.getItem("claude-ui.draft.s1")).toBeNull();
  unmount();
  expect((await render()).box.value).toBe("");
});

it("a draft belongs to its session", async () => {
  localStorage.setItem("claude-ui.draft.other", "not mine");
  localStorage.setItem("claude-ui.draft.s1", "stored");
  expect((await render()).box.value).toBe("stored");
});

it("sending drops the stored draft even when the box unmounts before it renders the emptied text (the new-session card)", async () => {
  const { box } = await render();
  await type(box, "Reply with just the word alpha.");
  await ((await new Promise((r) => setTimeout(r, 500)))); await settle(); // past the debounce: the draft is stored
  expect(localStorage.getItem("claude-ui.draft.s1")).toBe("Reply with just the word alpha.");
  await act(async () => {
    box.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }));
    unmount();
  });
  expect(localStorage.getItem("claude-ui.draft.s1")).toBeNull();
});

// GH-77: queued messages.
const queueView = (items: { id: string; text: string; imageCount: number; bash?: true }[], state: "idle" | "running" = "running") =>
  applyEvent({ ...emptySession(), state }, { type: "event", sessionId: "s1", seq: 1, part: { type: "prompt_queue", id: "prompt_queue", items } });

it("GH-77: Alt+Enter while a turn runs queues the text, clears the box and sends nothing; Enter still steers", async () => {
  const onPrompt = vi.fn(async () => {});
  const onQueue = vi.fn(async () => {});
  const { box } = await render({ onPrompt, onQueue }, { ...emptySession(), state: "running" });
  await type(box, "later");
  await key(box, { key: "Enter", altKey: true });
  expect(onQueue).toHaveBeenCalledWith("later", []);
  expect(onPrompt).not.toHaveBeenCalled();
  expect(box.value).toBe("");
  await type(box, "now");
  await key(box, { key: "Enter" });
  expect(onPrompt).toHaveBeenCalledWith("now", []);
  expect(onQueue).toHaveBeenCalledTimes(1);
});

it("GH-77: Alt+Enter during an IME composition does nothing", async () => {
  const onQueue = vi.fn(async () => {});
  const { box } = await render({ onQueue }, { ...emptySession(), state: "running" });
  await type(box, "ime");
  await key(box, { key: "Enter", altKey: true, isComposing: true });
  await key(box, { key: "Process", keyCode: 229, altKey: true });
  expect(onQueue).not.toHaveBeenCalled();
  expect(box.value).toBe("ime");
});

it("GH-77: Alt+Enter in bash mode runs the command like Enter", async () => {
  const onBash = vi.fn(async () => {});
  const onQueue = vi.fn(async () => {});
  const { box } = await render({ onBash, onQueue });
  await key(box, { key: "!" });
  await type(box, "ls");
  await key(box, { key: "Enter", altKey: true });
  expect(onBash).toHaveBeenCalledWith("ls");
  expect(onQueue).not.toHaveBeenCalled();
});

it("GH-77: a rejected queue puts the text back and shows Not queued", async () => {
  const onQueue = vi.fn(() => Promise.reject(new Error("queue_full")));
  const { box, el } = await render({ onQueue }, { ...emptySession(), state: "running" });
  await type(box, "later");
  await key(box, { key: "Enter", altKey: true });
  await act(async () => {});
  expect(box.value).toBe("later");
  expect(el.querySelector('[data-testid="prompt-error"]')!.textContent).toBe("Not queued: queue_full");
});

it("GH-77: Edit takes the message back before the typed text; the chip button dequeues it", async () => {
  const onDequeue = vi.fn(async () => ({ text: "old text", images: ["data:image/png;base64,AA=="] }));
  const { box, el } = await render({ onDequeue }, queueView([{ id: "q1", text: "old text", imageCount: 1 }]));
  await type(box, "typed");
  (el.querySelector('[aria-label="Edit: old text"]') as HTMLElement).click(); await settle();
  expect(onDequeue).toHaveBeenCalledWith("q1");
  expect(box.value).toBe("old text\ntyped");
  expect(el.querySelectorAll('[data-testid="image-strip"] img, img[alt]').length).toBeGreaterThan(0);
});

it("a taken-back message deleted from the box stays deleted when the hidden tab shows again", { tags: ["regression"] }, async () => {
  const onDequeue = vi.fn(async () => ({ text: "old text", images: [] }));
  const { box, el, rerender } = await render({ onDequeue }, queueView([{ id: "q1", text: "old text", imageCount: 0 }]));
  (el.querySelector('[aria-label="Edit: old text"]') as HTMLElement).click(); await settle();
  expect(box.value).toBe("old text");
  await type(box, "");
  activity = "hidden";
  await rerender({});
  activity = "visible";
  await rerender({});
  expect(box.value).toBe("");
});

it("GH-77: Edit of an item already sent shows Already sent", async () => {
  const onDequeue = vi.fn(() => Promise.reject(Object.assign(new Error("gone"), { code: "unknown_item" })));
  const { el } = await render({ onDequeue }, queueView([{ id: "q1", text: "gone", imageCount: 0 }]));
  (el.querySelector('[aria-label="Edit: gone"]') as HTMLElement).click(); await settle();
  expect(el.querySelector('[data-testid="prompt-error"]')!.textContent).toBe("Already sent");
});

it("GH-77: Delete and Send now call the daemon; chips show above the prompt box", async () => {
  const onDequeue = vi.fn(async () => ({ text: "x", images: [] }));
  const onSendQueued = vi.fn(async () => {});
  const { el } = await render({ onDequeue, onSendQueued }, queueView([{ id: "q1", text: "one", imageCount: 0 }]));
  const chips = el.querySelector('section[aria-label="Queued messages"]')!;
  expect(chips.compareDocumentPosition(el.querySelector('[data-testid="prompt-box"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  (el.querySelector('[aria-label="Send now: one"]') as HTMLElement).click(); await settle();
  expect(onSendQueued).toHaveBeenCalledWith("q1");
  (el.querySelector('[aria-label="Delete: one"]') as HTMLElement).click(); await settle();
  expect(onDequeue).toHaveBeenCalledWith("q1");
});

it("GH-77: chips also show above a permission request", async () => {
  const view = applyEvent(queueView([{ id: "q1", text: "one", imageCount: 0 }]), { type: "event", sessionId: "s1", seq: 2, part: { type: "permission_request", id: "r1", requestId: "r1", toolUseId: "t1", tool: "Bash", input: { command: "ls" }, suggestions: [], settled: false } });
  const { el } = await render({}, { ...view, state: "needs_input" });
  expect(el.querySelector('section[aria-label="Queued messages"]')).not.toBeNull();
});

it("queue mode: Enter queues and Alt+Enter steers while a turn runs", async () => {
  saveSendMode("queue");
  const onPrompt = vi.fn(async () => {});
  const onQueue = vi.fn(async () => {});
  const { box } = await render({ onPrompt, onQueue }, { ...emptySession(), state: "running" });
  await type(box, "later");
  await key(box, { key: "Enter" });
  expect(onQueue).toHaveBeenCalledWith("later", []);
  expect(onPrompt).not.toHaveBeenCalled();
  await type(box, "now");
  await key(box, { key: "Enter", altKey: true });
  expect(onPrompt).toHaveBeenCalledWith("now", []);
  expect(onQueue).toHaveBeenCalledTimes(1);
});

it("queue mode: the send button queues and is labelled Queue; the placeholder follows (steer mode mentions Alt+Enter)", async () => {
  const steer = await render({ onQueue: async () => {} }, { ...emptySession(), state: "running" });
  expect(steer.box.placeholder).toBe("Claude is working… (Enter to steer, Alt+Enter to queue, Esc to stop)");
  unmount();
  saveSendMode("queue");
  const onPrompt = vi.fn(async () => {});
  const onQueue = vi.fn(async () => {});
  const { byId, box } = await render({ onPrompt, onQueue }, { ...emptySession(), state: "running" });
  expect(box.placeholder).toBe("Claude is working… (Enter to queue, Alt+Enter to steer, Esc to stop)");
  await type(box, "hello");
  expect(byId("send")!.getAttribute("aria-label")).toBe("Claude is working. Queue");
  byId("send")!.click(); await settle();
  expect(onQueue).toHaveBeenCalledWith("hello", []);
  expect(onPrompt).not.toHaveBeenCalled();
});

it("queue mode without onQueue still steers; idle Enter still sends and idle Alt+Enter still queues", async () => {
  saveSendMode("queue");
  const onPrompt = vi.fn(async () => {});
  const run = await render({ onPrompt }, { ...emptySession(), state: "running" });
  await type(run.box, "a");
  await key(run.box, { key: "Enter" });
  expect(onPrompt).toHaveBeenCalledWith("a", []);
  unmount();
  const onQueue = vi.fn(async () => {});
  const idle = await render({ onPrompt, onQueue });
  await type(idle.box, "b");
  await key(idle.box, { key: "Enter" });
  expect(onPrompt).toHaveBeenCalledWith("b", []);
  await type(idle.box, "c");
  await key(idle.box, { key: "Enter", altKey: true });
  expect(onQueue).toHaveBeenCalledWith("c", []);
});

it("GH-77: Stop and Steer are 44px below md and on coarse pointers (also with a fine pointer at 390px)", async () => {
  const { byId, box } = await render({ onQueue: async () => {} }, { ...emptySession(), state: "running" });
  await type(box, "x");
  for (const el of [byId("toolbar-stop"), byId("send")]) {
    expect(el!.className).toMatch(/\bmax-md:size-11\b/);
    expect(el!.className).toContain("pointer-coarse:size-11");
  }
});

// GH-77 review fixes.
it.each([
  ["Delete", "onDequeue"],
  ["Send now", "onSendQueued"],
] as const)("GH-77: %s of a chip another tab already sent leaves the typed text unchanged", async (action, handler) => {
  const onGone = vi.fn(() => Promise.reject(Object.assign(new Error("gone"), { code: "unknown_item" })));
  const { box, el } = await render({ [handler]: onGone }, queueView([{ id: "q1", text: "gone", imageCount: 0 }]));
  await type(box, "typed");
  (el.querySelector(`[aria-label="${action}: gone"]`) as HTMLElement).click(); await settle();
  await act(async () => {});
  expect(JSON.stringify(box.value)).toBe(JSON.stringify("typed"));
  expect(el.querySelector('[data-testid="prompt-error"]')).toBeNull();
});

it("GH-77: Delete of the last chip moves focus to the prompt box", async () => {
  const onDequeue = vi.fn(async () => ({ text: "one", images: [] }));
  const first = queueView([{ id: "q1", text: "one", imageCount: 0 }]);
  const d = await render({ onDequeue }, first);
  const del = d.el.querySelector('[aria-label="Delete: one"]') as HTMLElement;
  del.focus();
  del.click(); await settle();
  await d.rerender({ view: applyEvent(first, { type: "event", sessionId: "s1", seq: 2, part: { type: "prompt_queue", id: "prompt_queue", items: [] } }) });
  expect(document.activeElement?.tagName).toBe("TEXTAREA");
});

it("GH-77: after Delete of the first of two chips focus moves to the next Delete", async () => {
  const onDequeue = vi.fn(async () => ({ text: "one", images: [] }));
  const two = [{ id: "q1", text: "one", imageCount: 0 }, { id: "q2", text: "two", imageCount: 0 }];
  const first = queueView(two);
  const d = await render({ onDequeue }, first);
  const del = d.el.querySelector('[aria-label="Delete: one"]') as HTMLElement;
  del.focus();
  del.click(); await settle();
  await d.rerender({ view: applyEvent(first, { type: "event", sessionId: "s1", seq: 2, part: { type: "prompt_queue", id: "prompt_queue", items: [two[1]!] } }) });
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Delete: two");
});

it("GH-443: bash mode while a turn runs: Enter calls onBash, box clears, no error, nothing steers or queues", { tags: ["regression"] }, async () => {
  const onBash = vi.fn(async () => ({ itemId: "q1" }));
  const onQueue = vi.fn(async () => {});
  const onPrompt = vi.fn(async () => {});
  const { box, byId } = await render({ onBash, onQueue, onPrompt }, { ...emptySession(), state: "running" });
  await key(box, { key: "!" });
  await type(box, "ls");
  await key(box, { key: "Enter" });
  await act(async () => {});
  expect(onBash).toHaveBeenCalledWith("ls");
  expect(box.value).toBe("");
  expect(byId("prompt-error")).toBeNull();
  expect(onQueue).not.toHaveBeenCalled();
  expect(onPrompt).not.toHaveBeenCalled();
});

it("GH-443: bash mode while blocked (external turn) still sends the command", { tags: ["regression"] }, async () => {
  const onBash = vi.fn(async () => ({ itemId: "q1" }));
  const view = applyEvent(emptySession(), { type: "event", sessionId: "s1", seq: 1, part: { type: "external_turn", id: "external_turn", running: true } });
  const { box, byId } = await render({ onBash, onQueue: async () => {} }, view);
  await key(box, { key: "!" });
  await type(box, "ls");
  await key(box, { key: "Enter" });
  await act(async () => {});
  expect(onBash).toHaveBeenCalledWith("ls");
  expect(byId("prompt-error")).toBeNull();
});

it("GH-443: Edit of a bash chip: empty box -> bash mode with the command; typed text -> !cmd line in prompt mode", { tags: ["regression"] }, async () => {
  const onDequeue = vi.fn(async () => ({ text: "ls -la", images: [], bash: true }));
  const view = queueView([{ id: "q1", text: "ls -la", imageCount: 0, bash: true }]);
  const a = await render({ onDequeue }, view);
  (a.el.querySelector('[aria-label="Edit: ! ls -la"]') as HTMLElement).click(); await settle();
  expect(a.box.value).toBe("ls -la");
  expect(a.byId("bash-mode")).not.toBeNull();
  unmount();
  const b = await render({ onDequeue }, view);
  await type(b.box, "typed");
  (b.el.querySelector('[aria-label="Edit: ! ls -la"]') as HTMLElement).click(); await settle();
  expect(b.box.value).toBe("!ls -la\ntyped");
  expect(b.byId("bash-mode")).toBeNull();
  unmount();
  clearDrafts(); // the box of the previous render was saved as a draft on unmount: this one starts empty
  const c = await render({ onDequeue, onBash: async () => {} }, view);
  await key(c.box, { key: "!" });
  await type(c.box, "pwd");
  (c.el.querySelector('[aria-label="Edit: ! ls -la"]') as HTMLElement).click(); await settle();
  expect(c.box.value).toBe("ls -la\npwd");
  expect(c.byId("bash-mode")).not.toBeNull();
});

it("GH-443: bash chip Send now is disabled while a turn runs or background work shows (idle, working), enabled when idle", { tags: ["regression"] }, async () => {
  const onSendQueued = vi.fn(async () => {});
  const items = [{ id: "q1", text: "ls", imageCount: 0, bash: true as const }];
  const a = await render({ onSendQueued }, queueView(items, "running"));
  const btn = a.el.querySelector('[aria-label="Send now: ! ls"]') as HTMLElement;
  expect(btn.getAttribute("aria-disabled")).toBe("true");
  btn.click(); await settle();
  expect(onSendQueued).not.toHaveBeenCalled();
  unmount();
  const b = await render({ onSendQueued }, queueView(items, "idle"));
  const idle = b.el.querySelector('[aria-label="Send now: ! ls"]') as HTMLElement;
  expect(idle.getAttribute("aria-disabled")).toBeNull();
  idle.click(); await settle();
  expect(onSendQueued).toHaveBeenCalledWith("q1");
  unmount();
  // Also disabled while a terminal CLI turn or other background work shows (idle, working).
  const view = applyEvent(queueView(items, "idle"), { type: "event", sessionId: "s1", seq: 2, part: { type: "session_state", id: "session_state", state: "idle", working: true } });
  const c = await render({}, view);
  expect((c.el.querySelector('[aria-label="Send now: ! ls"]') as HTMLElement).getAttribute("aria-disabled")).toBe("true");
});

it("GH-443: the bash placeholder while busy is accurate (no Esc to exit: Esc stops the turn)", { tags: ["regression"] }, async () => {
  const { box } = await render({ onBash: async () => {}, onQueue: async () => {} }, { ...emptySession(), state: "running" });
  await key(box, { key: "!" });
  expect(box.placeholder).toBe("Queue a shell command: it runs when the current work ends");
});

// ---- Pasted text (GH-441) ----

const lines200 = Array.from({ length: 200 }, (_, i) => `line-${i + 1}`).join("\n");
const paste = (box: HTMLTextAreaElement, text: string) => {
  const e = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(e, "clipboardData", { value: { files: [], getData: () => text } });
  act(() => void box.dispatchEvent(e));
  return e;
};
const chips = (el: HTMLElement) => el.querySelectorAll('[data-testid="paste-chip"]');
const userView = (text: string) => applyEvent(emptySession(), { type: "event", sessionId: "s1", seq: 1, part: { type: "user_text", id: "u1", text, images: [] } });

it("paste of one short line stays plain text; paste of 200 lines inserts one token and one chip, the textarea holds only the token; Backspace after a token removes the whole token and its chip", async () => {
  const d = await render();
  const short = paste(d.box, "hello world");
  expect(short.defaultPrevented).toBe(false);
  expect(chips(d.el)).toHaveLength(0);
  const e = paste(d.box, lines200);
  expect(e.defaultPrevented).toBe(true);
  expect(d.box.value).toBe("[Pasted text #1 +199 lines]");
  expect(chips(d.el)).toHaveLength(1);
  d.box.setSelectionRange(d.box.value.length, d.box.value.length);
  await key(d.box, { key: "Backspace" });
  expect(d.box.value).toBe("");
  expect(chips(d.el)).toHaveLength(0);
});

it("Remove on a chip removes its token", async () => {
  const d = await render();
  await type(d.box, "a ");
  paste(d.box, lines200);
  expect(chips(d.el)).toHaveLength(1);
  d.el.querySelector<HTMLElement>('[aria-label="Remove pasted text #1"]')!.click(); await settle();
  expect(d.box.value).toBe("a ");
  expect(chips(d.el)).toHaveLength(0);
});

it("two pastes give chips #1 and #2; typing between them keeps both", async () => {
  const d = await render();
  paste(d.box, lines200);
  await type(d.box, `${d.box.value} and `);
  paste(d.box, "x\ny\nz\nw");
  expect(d.box.value).toBe("[Pasted text #1 +199 lines] and [Pasted text #2 +3 lines]");
  expect([...chips(d.el)].map((c) => collapse(c.textContent))).toEqual(["Pasted text #1 · 199 lines", "Pasted text #2 · 3 lines"]);
});

it("send: onPrompt gets the typed text with each paste as a pasted_content block at its position, all 200 lines included; chips clear", async () => {
  const onPrompt = vi.fn(async () => {});
  const d = await render({ onPrompt });
  paste(d.box, lines200);
  await type(d.box, `${d.box.value} Reply OK`);
  await key(d.box, { key: "Enter" });
  const sent = (onPrompt.mock.calls[0] as unknown as [string])[0];
  expect(sent).toContain(`<pasted_content id="${pasteTagId("s1")}">`);
  const segs = splitPasted(sent);
  expect(segs).toHaveLength(2);
  expect(segs[0]).toMatchObject({ kind: "paste" });
  expect((segs[0] as { body: string }).body.split("\n")).toHaveLength(200);
  expect(segs[1]).toEqual({ kind: "text", text: " Reply OK" });
  expect(d.box.value).toBe("");
  expect(chips(d.el)).toHaveLength(0);
});

it("a failed send puts the token text and its chip back", async () => {
  const onPrompt = vi.fn(() => Promise.reject(new Error("boom")));
  const d = await render({ onPrompt });
  paste(d.box, lines200);
  await key(d.box, { key: "Enter" });
  await vi.waitFor(() => expect(d.box.value).toBe("[Pasted text #1 +199 lines]"));
  expect(chips(d.el)).toHaveLength(1);
});

it("in bash mode a large paste stays plain text", async () => {
  const d = await render({ onBash: async () => {} });
  await key(d.box, { key: "!" });
  const e = paste(d.box, lines200);
  expect(e.defaultPrevented).toBe(false);
  expect(chips(d.el)).toHaveLength(0);
});

const tagged = `Fix this\n\n<pasted_content id="9f3a">\n${lines200}\n</pasted_content id="9f3a">\n\nplease`;

it("user bubble: a pasted_content block shows collapsed with its line count; click expands", async () => {
  const d = await render({}, userView(tagged));
  const block = d.byId("pasted-block")!;
  expect(block.textContent).toContain("Pasted text · 199 lines");
  expect(block.getAttribute("aria-expanded")).toBe("false");
  expect(d.el.textContent).not.toContain("pasted_content");
  expect(d.el.textContent).toContain("Fix this");
  expect(d.el.textContent).toContain("please");
  block.click(); await settle();
  expect(block.getAttribute("aria-expanded")).toBe("true");
  expect(d.byId("pasted-block-body")!.textContent).toContain("line-200");
});

it("copy action of a bubble copies the text without the tags", async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const d = await render({}, userView(tagged));
  const copy = [...d.el.querySelectorAll<HTMLElement>("button")].find((b) => collapse(b.textContent) === "Copy message")!;
  copy.click(); await settle();
  const copied = (writeText.mock.calls[0] as unknown as [string])[0];
  expect(copied).not.toContain("pasted_content");
  expect(copied).toContain("line-200");
});

it("draft keeps the chip across a remount", async () => {
  const first = await render();
  paste(first.box, lines200);
  unmount();
  const second = await render();
  expect(second.box.value).toBe("[Pasted text #1 +199 lines]");
  expect(chips(second.el)).toHaveLength(1);
});

it("an Engine that never restores files says so before the rewind", async () => {
  const kept = { filesChanged: [], insertions: 0, deletions: 0, conversation: true, modes: ["conversation" as const] };
  const d = await render({ rewindTo: "u1", onRewindPreview: async () => ({ ...kept, filesKept: true as const }) }, userView("go"));
  await vi.waitFor(() => expect(d.byId("rewind-files-kept")?.textContent).toBe("Files stay as they are. Only the conversation goes back."));
  unmount();
  const other = await render({ rewindTo: "u1", onRewindPreview: async () => kept }, userView("go"));
  await vi.waitFor(() => expect(other.byId("rewind-panel")!.querySelectorAll("button").length).toBeGreaterThan(1));
  expect(other.byId("rewind-files-kept")).toBeNull();
});

it("a turn that runs while the rewind panel is open does not renew what the user confirms; after a refusal the next confirm is one of now", async () => {
  let last = "t1";
  const base = { filesChanged: [], insertions: 0, deletions: 0, conversation: true, modes: ["conversation" as const] };
  const onRewindPreview = vi.fn(async () => ({ ...base, lastTurn: last }));
  const onRewind = vi.fn(async (_id: string, _mode: string, seen?: string) => {
    if (seen !== last) throw new Error("The turns changed");
  });
  const view = userView("go");
  const d = await render({ rewindTo: "u1", onRewindPreview, onRewind }, view);
  const confirm = () => [...(d.byId("rewind-panel")?.querySelectorAll("button") ?? [])].find((b) => /conversation/i.test(b.textContent ?? ""));
  await vi.waitFor(() => expect(confirm()).toBeTruthy());
  await d.rerender({ view: { ...view, state: "running" } });
  expect(d.byId("rewind-panel")).toBeNull();
  last = "t2";
  await d.rerender({ view });
  await vi.waitFor(() => expect(confirm()).toBeTruthy());
  confirm()!.click(); await settle();
  await vi.waitFor(() => expect(d.byId("rewind-panel")!.textContent).toContain("The turns changed"));
  expect(onRewind).toHaveBeenLastCalledWith("u1", "conversation", "t1");
  await vi.waitFor(() => expect(confirm()!.disabled).toBe(false));
  confirm()!.click(); await settle();
  await vi.waitFor(() => expect(d.byId("rewind-panel")).toBeNull());
  expect(onRewind).toHaveBeenLastCalledWith("u1", "conversation", "t2");
});

it("an Engine without a last turn in its preview gets a new preview after a turn", async () => {
  const onRewindPreview = vi.fn(async () => ({ filesChanged: [], insertions: 0, deletions: 0, conversation: true }));
  const view = userView("go");
  const d = await render({ rewindTo: "u1", onRewindPreview }, view);
  await d.rerender({ view: { ...view, state: "running" } });
  await d.rerender({ view });
  expect(onRewindPreview).toHaveBeenCalledTimes(2);
});

it("rewind puts the prompt back with its chip", async () => {
  const d = await render({ rewindTo: "u1", onRewindPreview: async () => ({ filesChanged: [], insertions: 0, deletions: 0, conversation: true }) }, userView(tagged));
  await vi.waitFor(() => expect(d.byId("rewind-panel")!.querySelectorAll("button").length).toBeGreaterThan(1));
  const both = [...d.byId("rewind-panel")!.querySelectorAll("button")].find((b) => /conversation/i.test(b.textContent ?? ""))!;
  both.click(); await settle();
  await vi.waitFor(() => expect(d.box.value).toBe("Fix this[Pasted text #1 +199 lines]please"));
  expect(chips(d.el)).toHaveLength(1);
  expect(collapsePasted(tagged).pastes[1]).toBe(lines200);
});

// Review fixes (GH-441): token kept across cut / paste back / undo, soft-keyboard deletion, "!" with a token.
const setSel = (box: HTMLTextAreaElement, a: number, b = a) => box.setSelectionRange(a, b);
const sentOf = (f: { mock: { calls: unknown[][] } }) => f.mock.calls[0]![0] as string;

it("cut the token, paste its text back, send: the pasted block is sent, not the literal token", async () => {
  const onPrompt = vi.fn(async () => {});
  const d = await render({ onPrompt });
  await type(d.box, "intro ");
  paste(d.box, lines200);
  const token = "[Pasted text #1 +199 lines]";
  expect(d.box.value).toBe(`intro ${token}`);
  await type(d.box, "intro "); // cut
  expect(chips(d.el)).toHaveLength(0);
  const e = paste(d.box, token); // 27 chars: plain insert by the browser
  expect(e.defaultPrevented).toBe(false);
  await type(d.box, `intro ${token}`);
  expect(chips(d.el)).toHaveLength(1);
  await key(d.box, { key: "Enter" });
  const segs = splitPasted(sentOf(onPrompt));
  expect(segs.some((x) => x.kind === "paste" && x.body === lines200)).toBe(true);
  expect(sentOf(onPrompt)).not.toContain(token);
});

it("undo / redo of a token (text back to the same string) keeps the paste", async () => {
  const onPrompt = vi.fn(async () => {});
  const d = await render({ onPrompt });
  paste(d.box, lines200);
  await type(d.box, "");
  await type(d.box, "[Pasted text #1 +199 lines]");
  await key(d.box, { key: "Enter" });
  expect(splitPasted(sentOf(onPrompt)).some((x) => x.kind === "paste")).toBe(true);
});

it("a new paste after the token was removed gets a fresh id and sends both", async () => {
  const onPrompt = vi.fn(async () => {});
  const d = await render({ onPrompt });
  paste(d.box, lines200);
  await type(d.box, "");
  paste(d.box, "x\ny\nz\nw");
  expect(d.box.value).toBe("[Pasted text #2 +3 lines]");
  await key(d.box, { key: "Enter" });
  const segs = splitPasted(sentOf(onPrompt));
  expect(segs.filter((x) => x.kind === "paste")).toHaveLength(1);
  expect((segs.find((x) => x.kind === "paste") as { body: string }).body).toBe("x\ny\nz\nw");
});

it("a soft keyboard Backspace (keyCode 229, one character of the token deleted) removes the whole token", async () => {
  const d = await render();
  await type(d.box, "a ");
  paste(d.box, lines200);
  const full = d.box.value;
  await key(d.box, { key: "Unidentified", keyCode: 229 });
  setSel(d.box, full.length);
  await type(d.box, full.slice(0, -1)); // the keyboard deleted "]" only
  expect(d.box.value).toBe("a ");
  expect(chips(d.el)).toHaveLength(0);
});

it("Delete before a token removes the whole token", async () => {
  const d = await render();
  paste(d.box, lines200);
  await type(d.box, `a ${d.box.value}`);
  setSel(d.box, 2);
  await key(d.box, { key: "Delete" });
  expect(d.box.value).toBe("a ");
});

it("typing ! in a box that holds a token does not open shell mode", async () => {
  const onBash = vi.fn(async () => {});
  const d = await render({ onBash });
  paste(d.box, lines200);
  setSel(d.box, 0);
  const ev = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "!" });
  d.box.dispatchEvent(ev); await settle();
  expect(ev.defaultPrevented).toBe(false);
  expect(d.box.placeholder).not.toMatch(/shell/i);
});

// Review lows (GH-441): IME, pastes cleared after every send path, "!" on a soft keyboard.
it("a deletion inside a token during an IME composition is left to the IME (no healing)", async () => {
  const d = await render();
  await type(d.box, "a ");
  paste(d.box, lines200);
  const full = d.box.value;
  d.box.dispatchEvent(new Event("compositionstart", { bubbles: true })); await settle();
  setSel(d.box, full.length);
  await type(d.box, full.slice(0, -1));
  expect(d.box.value).toBe(full.slice(0, -1));
  d.box.dispatchEvent(new Event("compositionend", { bubbles: true })); await settle();
});

it("pastes restart at #1 after a queued send and after a dialog command", async () => {
  const onQueue = vi.fn(async () => {});
  const q = await render({ onQueue }, { ...emptySession(), state: "running" });
  paste(q.box, lines200);
  await key(q.box, { key: "Enter", altKey: true });
  expect(onQueue).toHaveBeenCalled();
  paste(q.box, lines200);
  expect(q.box.value).toBe("[Pasted text #1 +199 lines]");
  unmount();
  const onDialog = vi.fn();
  const d = await render({ onDialog });
  paste(d.box, lines200);
  await type(d.box, "/help");
  await key(d.box, { key: "Enter" });
  expect(onDialog).toHaveBeenCalled();
  expect(d.box.value).toBe("");
  paste(d.box, lines200);
  expect(d.box.value).toBe("[Pasted text #1 +199 lines]");
});

it("a soft keyboard that types ! into a box holding a token does not open shell mode", async () => {
  const onBash = vi.fn(async () => {});
  const d = await render({ onBash });
  paste(d.box, lines200);
  const tok = d.box.value;
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  await act(async () => {
    setValue.call(d.box, `!${tok}`);
    d.box.setSelectionRange(1, 1); // the caret sits right after the typed "!"
    d.box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(d.box.value).toBe(`!${tok}`);
  expect(d.box.placeholder).not.toMatch(/shell/i);
});

it("/btw <question> opens an Aside instead of sending, also while the turn runs", async () => {
  const onAside = vi.fn(async () => {});
  const onPrompt = vi.fn(async () => {});
  const running = applyEvent(emptySession(), { type: "event", sessionId: "s1", seq: 1, part: { type: "session_state", id: "session_state", state: "running" } as never });
  const d = await render({ onAside, onPrompt, session: { id: "s1", cwd: "/tmp", state: "running", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"] } }, running);
  await type(d.box, "/btw which file?");
  await key(d.box, { key: "Enter" });
  expect(onAside).toHaveBeenCalledWith("which file?");
  expect(onPrompt).not.toHaveBeenCalled();
  expect(d.box.value).toBe("");
});

it("/btw alone asks for a question and opens nothing", async () => {
  const onAside = vi.fn(async () => {});
  const d = await render({ onAside });
  await type(d.box, "/btw");
  await key(d.box, { key: "Enter" });
  expect(onAside).not.toHaveBeenCalled();
  expect(d.el.querySelector('[data-testid="prompt-error"]')?.textContent).toContain("Type a question after /btw");
});

it("GH-908 a refused Aside shows the reason and leaves the box empty, so the next /btw is not appended to the old one", { tags: ["regression"] }, async () => {
  const onAside = vi.fn(() => Promise.reject(new Error("An aside needs a reply in this session first")));
  const d = await render({ onAside });
  await type(d.box, "/btw hi");
  await key(d.box, { key: "Enter" });
  expect(d.box.value).toBe("");
  expect(d.el.querySelector('[data-testid="prompt-error"]')?.textContent).toContain("needs a reply");
  await type(d.box, "/btw again");
  await key(d.box, { key: "Enter" });
  expect(onAside).toHaveBeenLastCalledWith("again");
  expect(d.box.value).toBe("");
});

it("an Aside pane shows no Ask aside input behind its own permission card (no nested aside)", async () => {
  const perm = applyEvent(emptySession(), { type: "event", sessionId: "s1", seq: 1, part: { type: "permission_request", id: "p1", requestId: "p1", toolUseId: "t1", tool: "Bash", input: { command: "rm x" }, suggestions: [], settled: false } as never });
  const d = await render({ onAside: async () => {}, aside: true }, perm);
  expect(d.byId("aside-ask-open")).toBeNull();
  expect(d.byId("permission-panel")).not.toBeNull();
});

it("Esc stops the turn of an Aside pane only from inside its popup, and of an owner pane only from outside", { tags: ["regression"] }, async () => {
  const running = applyEvent(emptySession(), { type: "event", sessionId: "s1", seq: 1, part: { type: "session_state", id: "session_state", state: "running" } as never });
  const run = { id: "s1", cwd: "/tmp", state: "running" as const, model: "default", permissionMode: "default" as const, effort: "default" as const, permissionModes: ["default" as const] };
  const esc = (t: EventTarget) => act(async () => void t.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Escape" })));
  const inAside = vi.fn();
  const a = await render({ aside: true, onInterrupt: inAside, session: run }, running);
  a.el.setAttribute("data-aside-overlay", "");
  a.el.setAttribute("data-aside-id", "s1");
  await esc(document.body);
  expect(inAside).not.toHaveBeenCalled();
  await esc(a.el);
  expect(inAside).toHaveBeenCalledOnce();
  // Another overlay (the Assistant bubble beside an Aside): its Esc is not this pane's.
  a.el.setAttribute("data-aside-id", "other");
  await esc(a.el);
  expect(inAside).toHaveBeenCalledOnce();
  unmount();
  const owner = vi.fn();
  const o = await render({ onInterrupt: owner, session: run }, running);
  o.el.setAttribute("data-aside-overlay", "");
  await esc(o.el);
  expect(owner).not.toHaveBeenCalled();
  await esc(document.body);
  expect(owner).toHaveBeenCalledOnce();
});

it("Esc stops the turn of a docked pane only from inside its dock, not from the main area", async () => {
  const running = applyEvent(emptySession(), { type: "event", sessionId: "s1", seq: 1, part: { type: "session_state", id: "session_state", state: "running" } as never });
  const run = { id: "s1", cwd: "/tmp", state: "running" as const, model: "default", permissionMode: "default" as const, effort: "default" as const, permissionModes: ["default" as const] };
  const esc = (t: EventTarget) => act(async () => void t.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Escape" })));
  const onInterrupt = vi.fn();
  const d = await render({ docked: true, onInterrupt, session: run }, running);
  d.el.setAttribute("data-docked-session", "s1");
  await esc(document.body);
  expect(onInterrupt).not.toHaveBeenCalled();
  await esc(d.el);
  expect(onInterrupt).toHaveBeenCalledOnce();
});

it("while a permission card replaces the prompt box, Ask aside still opens an Aside (button, and the palette's /btw insert)", async () => {
  const perm = applyEvent(emptySession(), { type: "event", sessionId: "s1", seq: 1, part: { type: "permission_request", id: "p1", requestId: "p1", toolUseId: "t1", tool: "Bash", input: { command: "rm x" }, suggestions: [], settled: false } as never });
  const onAside = vi.fn(async () => {});
  const d = await render({ onAside }, perm);
  expect(d.box).toBeNull();
  d.byId("aside-ask-open")!.click(); await settle();
  const input = d.el.querySelector<HTMLInputElement>('input[aria-label="Aside question"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "why rm?");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  d.byId("aside-ask")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); await settle();
  expect(onAside).toHaveBeenCalledWith("why rm?");
  expect(d.byId("permission-panel")).not.toBeNull();
  unmount();
  const onInserted = vi.fn();
  const e = await render({ onAside, insert: "/btw ", onInserted }, perm);
  expect(e.el.querySelector('input[aria-label="Aside question"]')).not.toBeNull();
  expect(onInserted).toHaveBeenCalled();
});

it("GH-505 a mounted prompt box picks up a draft written for it, keeping what the user typed", async () => {
  const d = await render();
  expect(d.box.value).toBe("");
  saveDraft("s1", "run the tests");
  await announceDraft("s1"); await settle();
  expect(d.box.value).toBe("run the tests");
  await type(d.box, "mine");
  await (flushDrafts(), saveDraft("s1", "mine\n\nnext"), announceDraft("s1")); await settle();
  expect(d.box.value).toBe("mine\n\nnext");
  await (saveDraft("other", "x"), announceDraft("other")); await settle();
  expect(d.box.value).toBe("mine\n\nnext");
});

// GH-656: an Engine without steering or rewind.
const NO_STEER = { ...ALL_CAPABILITIES, steering: false, rewind: false, fork: false };

it("GH-656: without steering Enter queues while a turn runs, and the button says Queue", async () => {
  const onPrompt = vi.fn(async () => {});
  const onQueue = vi.fn(async () => {});
  const session = { id: "s1", cwd: "/tmp", state: "running" as const, model: "default", permissionMode: "default" as const, effort: "default" as const, permissionModes: ["default" as const], capabilities: NO_STEER };
  const { box, byId } = await render({ onPrompt, onQueue, session }, { ...emptySession(), state: "running" });
  await type(box, "later");
  expect(byId("send")!.getAttribute("aria-label")).toContain("Queue");
  await key(box, { key: "Enter" });
  expect(onQueue).toHaveBeenCalledWith("later", []);
  expect(onPrompt).not.toHaveBeenCalled();
});

it("GH-656: without rewind the button is aria-disabled with the reason, opens no panel", async () => {
  const session = { id: "s1", cwd: "/tmp", state: "idle" as const, model: "default", permissionMode: "default" as const, effort: "default" as const, permissionModes: ["default" as const], capabilities: NO_STEER };
  const view = applyEvent(emptySession(), { type: "event", sessionId: "s1", seq: 1, part: { type: "user_text", id: "u1", text: "hello", images: [] } });
  const { el } = await render({ session }, view);
  const btn = [...el.querySelectorAll<HTMLElement>("button")].find((b) => collapse(b.textContent) === "Rewind to before this message")!;
  expect(btn.getAttribute("aria-disabled")).toBe("true");
  btn.focus(); await settle();
  await ((await new Promise((r) => setTimeout(r, 50)))); await settle();
  expect(document.body.textContent).toContain("Not supported by this session's engine");
  btn.click(); await settle();
  expect(el.querySelector('[data-testid="rewind-panel"]')).toBeNull();
});

// ---- rows dragged from the Files tab (GH-707) ----
const ENTRIES = "application/x-claude-ui-entries";
const treeDrop = (target: Element, entries: { path: string; isDir: boolean }[], type: "dragover" | "drop" = "drop") =>
  act(async () => {
    const e = new Event(type, { bubbles: true, cancelable: true }) as Event & { dataTransfer: unknown };
    e.dataTransfer = { types: [ENTRIES], getData: (k: string) => (k === ENTRIES ? JSON.stringify(entries) : ""), files: [], items: [], dropEffect: "" };
    target.dispatchEvent(e);
    return e;
  });
const dropped = [
  { path: "/tmp/src/a.ts", isDir: false },
  { path: "/tmp/lib", isDir: true },
];

it("GH-707: rows dropped on the prompt box insert @mentions at the caret and keep the text", async () => {
  const d = await render();
  await type(d.box, "see");
  await treeDrop(d.byId("prompt-box")!, dropped);
  expect(d.box.value).toBe("see @src/a.ts @lib/ ");
});

it("GH-707: rows dropped on the timeline go to this pane's prompt box, once", async () => {
  const onInserted = vi.fn();
  const d = await render({ onInserted });
  await treeDrop(d.el.querySelector('[data-testid="session-header"]') ?? d.el.firstElementChild!, dropped);
  expect(d.box.value).toBe("@src/a.ts @lib/ ");
  await treeDrop(d.byId("prompt-box")!, [{ path: "/tmp/b.ts", isDir: false }]);
  expect(d.box.value).toBe("@src/a.ts @lib/ @b.ts ");
  expect(onInserted).not.toHaveBeenCalled();
});

it("GH-707: a drop on the prompt box inside the pane clears the ring and inserts once", async () => {
  const d = await render();
  await treeDrop(d.byId("prompt-box")!, dropped, "dragover");
  expect(d.byId("prompt-box")!.className).toMatch(/(^| )ring-ring( |$)/);
  await treeDrop(d.byId("prompt-box")!, dropped);
  expect(d.byId("prompt-box")!.className).not.toMatch(/(^| )ring-ring( |$)/);
  expect(d.box.value).toBe("@src/a.ts @lib/ ");
});

it("a draft announcement keeps a change of the images that is not saved yet, and shows images another writer stored", { tags: ["regression"] }, async () => {
  const [A, B] = ["data:image/png;base64,AAAA", "data:image/png;base64,BBBB"];
  saveDraftImages("s1", [A]);
  const d = await render();
  const shown = () => [...d.el.querySelectorAll("img")].map((i) => i.getAttribute("src")).filter((x) => x === A || x === B);
  expect(shown()).toEqual([A]);
  // In one tick: the box saves in an effect, after the announcement.
  d.el.querySelector<HTMLElement>('[aria-label^="Remove image"]')!.click();
  announceDraft("s1");
  await settle();
  expect(shown()).toEqual([]);
  saveDraftImages("s1", [B]);
  announceDraft("s1");
  await settle();
  expect(shown()).toEqual([B]);
});
