// @module-tag user-visible
// @module-tag slow
// Ported from packages/web/src/app.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// App wiring of the shortcut listener and the palette, with a fake daemon connection.
import { act, collapse, createRoot, squash, settle as settleDom } from "@/lib/test-root.svelte.ts";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clearDrafts, loadDraftImages } from "@web/drafts.ts";
import type { SessionListItem } from "@claude-ui/protocol";
import { saveDiffMode } from "@web/diff-mode.ts";
import { popupUrl } from "@web/popup-window.ts";
import { resetPageForTests } from "@web/recommendations.ts";
import { prompted, resetForTests as resetTipsForTests } from "./feature-tips.ts";

Element.prototype.scrollIntoView ??= () => {};
let width = 1440;
window.matchMedia = ((query: string) => ({
  // Live like a real MediaQueryList.
  get matches() {
    return /min-width: (\d+)px/.test(query) ? width >= +/min-width: (\d+)px/.exec(query)![1]! : false;
  },
  media: query,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
})) as never;

import { resetArtifactSelection } from "@/transcript/artifacts-pane.svelte";
const ID = "11111111-2222-3333-4444-555555555555";
const session: SessionListItem = { id: ID, cwd: "/p/demo", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], title: "Demo", lastActivity: 0, archived: false, transcript: true };
const replies: Record<string, unknown> = {
  "session.list": { sessions: [session], projects: ["/p/demo"] },
  "session.subscribe": { logEpoch: "e1", session },
  "models.list": { models: [] },
  "fs.list": { entries: [] },
  "fs.search": { paths: [] },
  "fs.read": { content: "x", mtime: 1 },
  "terminal.list": { terminals: [{ id: "t1", title: "Terminal 1" }] },
  "terminal.attach": { buffer: "" },
  "session.rewindPreview": { filesChanged: [], insertions: 0, deletions: 0, conversation: true },
};
// xterm needs a canvas; the panel only has to mount.
vi.mock("@xterm/xterm", () => ({
  Terminal: class {
    options = {};
    cols = 80;
    rows = 24;
    loadAddon() {}
    open() {}
    constructor() {
      (globalThis as { __termMade?: number }).__termMade = ((globalThis as { __termMade?: number }).__termMade ?? 0) + 1;
    }
    focus() {
      (globalThis as { __termFocused?: number }).__termFocused = ((globalThis as { __termFocused?: number }).__termFocused ?? 0) + 1;
    }
    write() {}
    reset() {}
    onData() {}
    onResize() {}
    onSelectionChange() {}
    onScroll() {}
    attachCustomKeyEventHandler() {}
    dispose() {
      (globalThis as { __termDisposed?: number }).__termDisposed = ((globalThis as { __termDisposed?: number }).__termDisposed ?? 0) + 1;
    }
  },
}));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { fit() {} } }));
let emit: (e: unknown) => void = () => {};
let emitBatch: (es: unknown[]) => void = () => {};
let sessionsChanged: (m: unknown) => void = () => {};
let reconnect: () => void = () => {};
let setStatus: (s: string) => void = () => {};
let settingsChanged: (m: unknown) => void = () => {};
let slept: (m: unknown) => void = () => {};
let scheduleChanged: () => void = () => {};
let planUsage: (u: unknown) => void = () => {};
let accountUsage: (key: string, u: unknown) => void = () => {};
let engineUsage: (engine: string, u: unknown, side?: string) => void = () => {};
const sent: { type: string }[] = [];
vi.mock("@web/client.ts", async (orig) => ({
  ...(await orig<typeof import("@web/client.ts")>()),
  connect: (opts: { onEvents: (es: unknown[]) => void; onOpen?: () => void; onStatus?: (s: string) => void; onSessionsChanged?: (m: unknown) => void; onSettingsChanged?: (m: unknown) => void; onSlept?: (m: unknown) => void }) => {
    emit = (e) => opts.onEvents([e]);
    emitBatch = opts.onEvents;
    slept = opts.onSlept ?? (() => {});
    planUsage = (opts as { onPlanUsage?: (u: unknown) => void }).onPlanUsage ?? (() => {});
    accountUsage = (opts as { onAccountUsage?: (k: string, u: unknown) => void }).onAccountUsage ?? (() => {});
    engineUsage = (opts as { onEngineUsage?: (e: string, u: unknown, side?: string) => void }).onEngineUsage ?? (() => {});
    settingsChanged = opts.onSettingsChanged ?? (() => {});
    scheduleChanged = (opts as { onScheduleChanged?: () => void }).onScheduleChanged ?? (() => {});
    sessionsChanged = opts.onSessionsChanged ?? (() => {});
    reconnect = opts.onOpen ?? (() => {});
    setStatus = opts.onStatus ?? (() => {});
    queueMicrotask(() => (opts.onStatus?.("connected"), opts.onOpen?.()));
    return { request: async (m: { type: string }) => (sent.push(m), typeof replies[m.type] === "function" ? (replies[m.type] as (m: unknown) => unknown)(m) : (replies[m.type] ?? {})), search: async () => ({}), onFsChanged: () => () => {}, onTerminal: () => () => {}, close() {} };
  },
}));
const { default: App } = await import("./app-root.svelte");

let el: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
// The dialogs and panels are lazy chunks (GH-775): load them once up front, so a test that opens one is not racing the first transform of its modules.
beforeAll(
  () =>
    Promise.all([
      import("@/files/file-dialog.svelte"),
      import("@/files/files-panel.svelte"),
      import("@/git/changes-panel.svelte"),
      import("@/chrome/settings-dialog.svelte"),
      import("@/files/viewer-dialog.svelte"),
      import("@/transcript/artifacts-pane.svelte"),
      import("@/composer/mcp-dialog.svelte"),
      import("@/composer/skills-dialog.svelte"),
      import("@/composer/plugins-dialog.svelte"),
      import("@/transcript/addons-dialog.svelte"),
      import("@/composer/shells-dialog.svelte"),
      import("@/git/cleanup-dialog.svelte"),
      import("@/git/create-worktree-dialog.svelte"),
      import("@/chrome/pairing-form.svelte"),
      import("@/files/find-in-files.svelte"),
      import("@/chrome/project-settings-dialog.svelte"),
      import("@/chrome/scheduled-page.svelte"),
      import("@/files/files-panel-file-tab.svelte"),
      import("@/files/files-panel-standalone-file-tab.svelte"),
      import("@/files/open-path-dialogs.svelte"),
      import("@/files/terminal-panel.svelte"),
      import("@/git/git-graph-panel-graph-pane.svelte"),
      import("@/git/graph-tab.svelte"),
      import("@/git/open-project.svelte"),
      import("@/transcript/addon-preview.svelte"),
      import("@/transcript/discussion-lazy-discuss-selection.svelte"),
      import("@/transcript/discussion-lazy-draft-point-body.svelte"),
      import("@/transcript/discussion-lazy-point-footer.svelte"),
      import("@/transcript/discussion-lazy-switch-discussion-dialog.svelte"),
    ]),
  60_000,
);

beforeEach(async () => {
  clearDrafts();
  width = 1440;
  location.hash = `#${ID}`;
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  root.render(App, {}); await settleDom();
  await act(async () => {});
});
afterEach(() => (act(() => root.unmount()), el.remove(), window.dispatchEvent(new Event("pagehide")), localStorage.clear(), sessionStorage.clear())); // unmount flushes a draft, pagehide flushes the editor store timers: drop both before the next test
const tabIds = () => [...el.querySelectorAll<HTMLElement>('[data-testid="tab-strip"] [data-testid="tab"]')].map((t) => t.dataset.tabId);
const toast = () => el.querySelector<HTMLElement>('[data-testid="toast"]');
const toastEl = () => el.querySelector<HTMLElement>('[data-testid="toast"]');
const settle = () => act(async () => new Promise((r) => setTimeout(r, 40)));
const ctx = (target: Element) => act(async () => void target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })));
const rerender = async () => {
  root.unmount(); await settleDom();
  root = createRoot(el);
  root.render(App, {}); await settleDom();
  await act(async () => {});
};

const press = (init: KeyboardEventInit, target: EventTarget = document.body) =>
  act(async () => void target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));
const sideTab = () => el.querySelector('[data-testid="side-panel"] [aria-selected="true"], [data-testid="side-panel"] [aria-pressed="true"]')?.textContent?.trim();
const pickSide = (name: RegExp) =>
  act(async () => [...el.querySelectorAll<HTMLElement>('[data-testid="side-panel"] button')].find((b) => name.test(b.textContent ?? ""))!.click());

it("phone: the titlebar keeps the sessions menu, tab switcher with the session name, new tab and plan ring; search and theme move to the drawer", async () => {
  const bar = el.querySelector('[data-testid="titlebar"]')!;
  const phoneHidden = (id: string) => bar.querySelector(`[data-testid="${id}"]`)!.className.includes("max-sm:hidden");
  expect(phoneHidden("quick-open-button")).toBe(true);
  expect(phoneHidden("theme-toggle")).toBe(true);
  expect(phoneHidden("keep-awake")).toBe(true);
  for (const id of ["open-drawer", "tab-switcher", "tab-new", "tab-close-active"]) expect(bar.querySelector(`[data-testid="${id}"]`)!.className).not.toContain("max-sm:hidden");
  expect(bar.querySelector('[data-testid="tab-switcher"]')!.textContent).toContain("Demo");
  // The drawer has the same two tools, for sm and up hidden.
  const tools = el.querySelector('[data-testid="drawer-tools"]')!;
  expect(tools.className).toContain("sm:hidden");
  expect(tools.querySelector('[data-testid="drawer-theme"]')).not.toBeNull();
  expect(tools.querySelector('[data-testid="drawer-keep-awake"]')).not.toBeNull();
  expect(tools.querySelector('[data-testid="drawer-quick-open"]')).not.toBeNull();
});

it("phone: Search in the drawer closes the drawer and opens quick open", async () => {
  el.querySelector<HTMLElement>('[data-testid="open-drawer"]')!.click(); await settleDom();
  el.querySelector<HTMLElement>('[data-testid="drawer-quick-open"]')!.click(); await settleDom();
  expect(document.querySelector('[data-testid="quick-open"]')).not.toBeNull();
});

it("Focus prompt (Ctrl+L) and Rewind from the palette on a wide screen keep the side panel on Changes", async () => {
  await pickSide(/changes/i);
  expect(sideTab()).toMatch(/changes/i);
  await press({ key: "l", code: "KeyL", ctrlKey: true });
  expect(sideTab(), "after Ctrl+L").toMatch(/changes/i);
  await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "user_text", id: "u1", text: "hello", images: [] } }); await settleDom();
  await press({ key: "k", code: "KeyK", ctrlKey: true });
  const row = (title: string) => [...document.querySelectorAll<HTMLElement>('[data-testid="palette"] [role="option"]')].find((o) => o.textContent?.trim().startsWith(title))!;
  row("Rewind").click(); await settleDom();
  row("hello").click(); await settleDom();
  expect(el.querySelector('[data-testid="rewind-panel"]')).not.toBeNull();
  expect(sideTab(), "after Rewind").toMatch(/changes/i);
});

it("a fork run shows as a Fork run card with its steps collapsed and its last text as the result once; a plain subagent stays a subagent group (GH-718)", async () => {
  const sub = (id: string, agentType?: string) => ({ type: "subagent" as const, id, toolUseId: id, description: `task ${id}`, status: "done" as const, startedAt: 1, endedAt: 2_000, ...(agentType && { agentType }) });
  const child = (id: string, parentId: string, part: object) => ({ id, parentId, ...part });
  await emit({ type: "event", sessionId: ID, seq: 1, part: sub("f1", "fork") }); await settleDom();
  await emit({ type: "event", sessionId: ID, seq: 2, part: child("f1:t", "f1", { type: "tool_call", toolUseId: "f1:t", tool: "Grep", input: { pattern: "x" }, status: "done" }) as never }); await settleDom();
  await emit({ type: "event", sessionId: ID, seq: 3, part: child("f1:a", "f1", { type: "assistant_text", text: "Found 2 matches", streaming: false }) as never }); await settleDom();
  await emit({ type: "event", sessionId: ID, seq: 4, part: sub("s1") }); await settleDom();
  const card = el.querySelector<HTMLElement>('[data-testid="run-card"]')!;
  expect(card.textContent).toContain("Fork");
  expect(card.textContent).toContain("task f1");
  card.querySelector("button")!.click(); await settleDom();
  expect(card.querySelector('[data-testid="run-steps-toggle"]')?.textContent).toContain("1 step");
  expect(card.querySelector('[data-testid="run-result"]')?.textContent).toContain("Found 2 matches");
  expect(card.textContent!.split("Found 2 matches")).toHaveLength(2);
  expect(el.querySelectorAll('[data-testid="subagent"]')).toHaveLength(1);
  expect(el.querySelector('[data-testid="subagent"]')!.textContent).toContain("task s1");
});

it.each([
  ["quick open", () => press({ key: "p", code: "KeyP", ctrlKey: true }), '[aria-modal="true"]'],
  ["the Open project dialog", async () => {
    el.querySelector<HTMLElement>('[data-testid="open-project"]')!.click(); await settleDom();
    await act(async () => {});
  }, '[data-testid="open-project-dialog"]'],
])("an open dialog owns the keyboard: Ctrl+K does nothing while %s shows", async (_name, open, shown) => {
  await open();
  // Lazy dialogs (Open project, GH-1018) load their chunk first.
  await vi.waitFor(() => expect(document.querySelector(shown)).not.toBeNull(), { timeout: 10_000 });
  await press({ key: "k", code: "KeyK", ctrlKey: true });
  expect(document.querySelector('[data-testid="palette"]')).toBeNull();
});

it("a key the editor already handled (defaultPrevented) runs no shortcut", async () => {
  const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "k", code: "KeyK", ctrlKey: true });
  e.preventDefault();
  document.body.dispatchEvent(e); await settleDom();
  expect(document.querySelector('[data-testid="palette"]')).toBeNull();
});

it("Ctrl+Shift+S opens the new-session tab; Alt+1 shows the first tab and Alt+9 the last, by physical key", async () => {
  await press({ key: "S", code: "KeyS", ctrlKey: true, shiftKey: true });
  expect(location.hash).toBe("#new");
  await press({ key: "+", code: "Digit1", altKey: true });
  expect(location.hash).toBe(`#${ID}`);
  await press({ key: "9", code: "Digit9", altKey: true });
  expect(location.hash).toBe("#new");
  await press({ key: "2", code: "Digit2", altKey: true });
  expect(location.hash).toBe("#new");
});

it("Alt+Shift+T reopens the tab Ctrl+Alt+W closed, at its place", async () => {
  await press({ key: "S", code: "KeyS", ctrlKey: true, shiftKey: true });
  await press({ key: "1", code: "Digit1", altKey: true });
  await press({ key: "w", code: "KeyW", ctrlKey: true, altKey: true });
  expect(location.hash).toBe("#new");
  await press({ key: "T", code: "KeyT", altKey: true, shiftKey: true });
  expect(location.hash).toBe(`#${ID}`);
  await press({ key: "9", code: "Digit9", altKey: true });
  expect(location.hash).toBe("#new");
});

it("Ctrl+/ opens Keyboard shortcuts; Ctrl+Shift+E, G show Files and Changes", async () => {
  await press({ key: "/", code: "Slash", ctrlKey: true });
  expect(document.querySelector('[data-testid="shortcuts-dialog"]')).not.toBeNull();
  document.querySelector<HTMLElement>('[aria-label="Close dialog"]')!.click(); await settle();
  await press({ key: "G", code: "KeyG", ctrlKey: true, shiftKey: true });
  expect(sideTab()).toMatch(/changes/i);
  await press({ key: "E", code: "KeyE", ctrlKey: true, shiftKey: true });
  expect(sideTab()).toMatch(/files/i);
});

it("prefix: Alt+A shows the hint, then c opens a new session tab; Esc cancels and nothing else happens", async () => {
  const box = el.querySelector<HTMLTextAreaElement>('textarea[aria-label="Prompt"]')!;
  const hint = () => document.querySelector('[data-testid="prefix-hint"]')!.textContent;
  await press({ key: "a", code: "KeyA", altKey: true }, box);
  expect(hint()).toContain("New session");
  await press({ key: "c", code: "KeyC" }, box);
  expect(hint()).toBe("");
  expect(location.hash).toBe("#new");
  await press({ key: "a", code: "KeyA", altKey: true }, document.body);
  const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  document.body.dispatchEvent(esc); await settleDom();
  expect(esc.defaultPrevented).toBe(true);
  expect(hint()).toBe("");
});

it("the terminal button label follows the binding", async () => {
  expect(el.querySelector('[data-testid="terminal-toggle"]')!.getAttribute("aria-label")).toBe("Toggle terminal (Ctrl+`)");
  const { bind, resetAll } = await import("@web/keymap.ts");
  await bind("terminal.toggle", "mod+alt+j"); await settleDom();
  expect(el.querySelector('[data-testid="terminal-toggle"]')!.getAttribute("aria-label")).toBe("Toggle terminal (Ctrl+Alt+J)");
  await resetAll(); await settleDom();
});

it("Focus prompt on a narrow screen switches from the files pane back to the session", async () => {
  width = 800;
  el.querySelector<HTMLElement>('[data-testid="pane-files"]')!.click(); await settleDom();
  await press({ key: "l", code: "KeyL", ctrlKey: true });
  expect(el.querySelector('[data-testid="pane-session"]')!.getAttribute("aria-selected")).toBe("true");
});

it("a file found by the palette opens in the files panel", async () => {
  replies["fs.search"] = { paths: ["src/app.ts"] };
  await pickSide(/changes/i);
  await press({ key: "k", code: "KeyK", ctrlKey: true });
  const input = document.querySelector<HTMLInputElement>('[data-testid="palette-input"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "app");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {}); // the search reply
  document.querySelector<HTMLElement>('[data-id="file:src/app.ts"]')!.click(); await settleDom();
  expect(document.querySelector('[data-testid="palette"]')).toBeNull();
  expect(sideTab()).toMatch(/files/i);
  replies["fs.search"] = { paths: [] };
});

it("New session in a project focuses the first prompt, also when the new-session tab is already open", async () => {
  const pencil = () => el.querySelector<HTMLElement>('[data-testid="project-new-session"]')!;
  const prompt = () => el.querySelector<HTMLElement>('[data-testid="new-session-tab"] textarea');
  for (let i = 0; i < 2; i++) {
    pencil().focus();
    pencil().click(); await settleDom();
    await (new Promise((r) => setTimeout(r, 50))); await settleDom();
    expect(document.activeElement).toBe(prompt());
  }
});

it("a compaction shows a 'Conversation compacted' divider with its summary collapsed, not a user bubble", async () => {
  await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "compaction", id: "b1", trigger: "manual", summary: "This session is being continued…" } }); await settleDom();
  const c = el.querySelector('[data-testid="compaction"]')!;
  expect(c.textContent).toContain("Conversation compacted");
  expect(c.querySelector<HTMLDetailsElement>('[data-testid="compaction-summary"]')!.open).toBe(false);
  expect(el.querySelector('[data-testid="raw-part"]')).toBeNull();
  expect([...el.querySelectorAll('[data-testid="user-message"]')].length).toBe(0);
});

it("a CLI notice shows as a gray line, a warning notice with a warning icon, not as a raw system message", async () => {
  await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "notice", id: "i1", level: "notice", text: "Continuing once with that noted" } }); await settleDom();
  await emit({ type: "event", sessionId: ID, seq: 2, part: { type: "notice", id: "f1", level: "warning", text: "Opus 4.8 is answering instead" } }); await settleDom();
  const [notice, warning] = [...el.querySelectorAll<HTMLElement>('[data-testid="notice"]')];
  expect(collapse(notice!.textContent)).toBe("Continuing once with that noted");
  expect(notice!.querySelector("svg")).toBeNull();
  expect(collapse(warning!.textContent)).toBe("Opus 4.8 is answering instead");
  expect(warning!.querySelector("svg")?.getAttribute("aria-label")).toBe("Warning");
  expect(el.querySelector('[data-testid="raw-part"]')).toBeNull();
});

it("/clear: a live session_cleared moves the open tab to the session the CLI goes on in; a replayed one does not", async () => {
  const NEXT = "99999999-2222-3333-4444-555555555555";
  replies["session.subscribe"] = { logEpoch: "e1", seq: 1, session };
  root.unmount(); await settleDom();
  localStorage.setItem("claude-ui.pinned-tabs", JSON.stringify([ID]));
  root = createRoot(el);
  root.render(App, {}); await settleDom();
  await act(async () => {});
  // Replayed (seq 1 <= the subscribe reply's seq): reopening the old session later must not jump away.
  await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "session_cleared", id: "c0", sessionId: NEXT } }); await settleDom();
  expect(location.hash).toBe(`#${ID}`);
  sent.length = 0;
  await emit({ type: "event", sessionId: ID, seq: 2, part: { type: "session_cleared", id: "c1", sessionId: NEXT } }); await settleDom();
  expect(location.hash).toBe(`#${NEXT}`);
  expect(sent).toContainEqual(expect.objectContaining({ type: "session.subscribe", sessionId: NEXT }));
  const tabs: string[] = JSON.parse(localStorage.getItem("claude-ui.tabs")!);
  expect([tabs.includes(NEXT), tabs.includes(ID)]).toEqual([true, false]);
  // GH-359: the pin goes with the tab.
  await act(async () => {});
  expect(JSON.parse(localStorage.getItem("claude-ui.pinned-tabs")!)).toEqual([NEXT]);
  expect(el.querySelector('[data-testid="raw-part"]')).toBeNull();
  replies["session.subscribe"] = { logEpoch: "e1", session };
});

it("/clear typed in the prompt box: the box of the session the tab follows to has the focus", async () => {
  const NEXT = "99999999-2222-3333-4444-555555555555";
  // jsdom has no layout: only the shown tab's prompt box (not in a hidden Activity) has a layout box.
  const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetParent")!;
  Object.defineProperty(HTMLElement.prototype, "offsetParent", { configurable: true, get(this: HTMLElement) { return this.closest('[style*="display: none"]') ? null : document.body; } });
  try {
    replies["session.subscribe"] = (m: { sessionId: string }) => ({ logEpoch: "e1", seq: 0, session: { ...session, id: m.sessionId } });
    el.querySelector<HTMLElement>('textarea[aria-label="Prompt"]')!.focus();
    await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "session_cleared", id: "c1", sessionId: NEXT } }); await settleDom();
    await (new Promise((r) => requestAnimationFrame(() => r(undefined)))); await settleDom();
    expect(location.hash).toBe(`#${NEXT}`);
    const box = document.activeElement as HTMLElement;
    expect(box.getAttribute("aria-label")).toBe("Prompt");
    expect(box.offsetParent).not.toBeNull();
  } finally {
    Object.defineProperty(HTMLElement.prototype, "offsetParent", offsetParent);
    replies["session.subscribe"] = { logEpoch: "e1", session };
  }
});

const NEXT = "99999999-2222-3333-4444-555555555555";
const promptBox = () => [...el.querySelectorAll<HTMLTextAreaElement>('textarea[aria-label="Prompt"]')].find((b) => !b.closest('[style*="display: none"]'))!;
const typeInto = (box: HTMLTextAreaElement, text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, text);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
const holdNext = () => {
  replies["session.subscribe"] = (m: { sessionId: string }) => (m.sessionId === NEXT ? new Promise(() => {}) : { logEpoch: "e1", seq: 1, session });
};
const restoreSubscribe = () => {
  replies["session.subscribe"] = { logEpoch: "e1", session };
};

it("/clear: the tab keeps its prompt box (same element, same text, attached image, focus) and shows the new session before its subscribe reply; the images move to the new draft key and the old key is dropped (GH-503)", async () => {
  holdNext();
  try {
    const box = promptBox();
    await typeInto(box, "draft");
    box.focus();
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", { value: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
    await act(async () => {
      box.dispatchEvent(paste);
      await new Promise((r) => setTimeout(r, 50));
    });
    const thumbs = () => promptBox().closest('[data-testid="prompt-box"]')!.parentElement!.querySelectorAll("img").length;
    expect(thumbs()).toBe(1);
    expect(loadDraftImages(ID)).toHaveLength(1);
    await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "session_cleared", id: "c1", sessionId: NEXT } }); await settleDom();
    expect(location.hash).toBe(`#${NEXT}`);
    expect(promptBox()).toBe(box);
    expect(box.value).toBe("draft");
    expect(el.textContent).not.toContain("Open or create a session to start.");
    expect(el.querySelector('[data-testid="session-header"]')).not.toBeNull();
    expect(thumbs()).toBe(1);
    expect(document.activeElement).toBe(box);
    expect(loadDraftImages(NEXT)).toHaveLength(1);
    expect(loadDraftImages(ID)).toEqual([]);
  } finally {
    restoreSubscribe();
  }
});

it("/clear: a prompt sent before the new session's subscribe reply goes to the new session", async () => {
  holdNext();
  try {
    await typeInto(promptBox(), "draft");
    await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "session_cleared", id: "c1", sessionId: NEXT } }); await settleDom();
    sent.length = 0;
    await press({ key: "Enter" }, promptBox());
    expect(sent).toContainEqual(expect.objectContaining({ type: "session.prompt", sessionId: NEXT, text: "draft" }));
    expect(el.textContent).toContain("draft");
  } finally {
    restoreSubscribe();
  }
});

it("/clear: reopening the old session afterwards opens its own tab with an empty prompt box", async () => {
  holdNext();
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await typeInto(promptBox(), "draft");
    await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "session_cleared", id: "c1", sessionId: NEXT } }); await settleDom();
    await act(async () => {
      location.hash = `#${ID}`;
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    await act(async () => {});
    expect(promptBox().value).toBe("");
    expect(errors.mock.calls.some((c) => String(c[0]).includes("same key"))).toBe(false);
    await act(async () => {
      location.hash = `#${NEXT}`;
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(promptBox().value).toBe("draft");
  } finally {
    errors.mockRestore();
    restoreSubscribe();
  }
});

it("an SDK message the adapter does not know shows as a short muted line, not as JSON; a failed query's error as a warning line; a CLI notice shows a run of blank lines as one", async () => {
  await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "raw", id: "r1", message: { type: "system", subtype: "some_future_subtype", secret: "payload" } } }); await settleDom();
  await emit({ type: "event", sessionId: ID, seq: 2, part: { type: "raw", id: "r2", message: { error: "Error: boom" } } }); await settleDom();
  // A UserPromptSubmit hook's block reason (development-docs/GH-46/review, screenshot 03).
  await emit({ type: "event", sessionId: ID, seq: 3, part: { type: "notice", id: "h1", level: "warning", text: "Blocked by hook\n\n\n\nOriginal prompt: hi" } }); await settleDom();
  const [unknown, failed] = el.querySelectorAll<HTMLElement>('[data-testid="raw-part"]');
  expect(collapse(unknown!.textContent)).toBe("system/some_future_subtype");
  expect(el.textContent).not.toContain("payload");
  expect(collapse(failed!.textContent)).toBe("Error: boom");
  expect(failed!.querySelector('[aria-label="Warning"]')).not.toBeNull();
  expect(el.querySelector('[data-testid="notice"]')!.textContent?.trim()).toBe("Blocked by hook\n\nOriginal prompt: hi");
});

it("Remove project asks first; Cancel keeps it, Remove sends project.remove", async () => {
  const removeSent = () => sent.filter((m) => m.type === "project.remove");
  const remove = () => act(async () => el.querySelector<HTMLElement>('[data-testid="project-remove"]')!.click());
  sent.length = 0;
  await remove();
  const dialog = () => document.querySelector('[data-testid="remove-project-dialog"]');
  expect(dialog()?.textContent).toContain("Remove project?");
  expect(dialog()?.textContent).toContain("“demo” leaves the list. Its files and sessions stay on disk; open the folder again to bring it back.");
  document.querySelector<HTMLElement>('[data-testid="remove-project-cancel"]')!.click(); await settleDom();
  expect(removeSent()).toEqual([]);
  await remove();
  document.querySelector<HTMLElement>('[data-testid="remove-project-confirm"]')!.click(); await settleDom();
  expect(removeSent()).toEqual([{ type: "project.remove", cwd: "/p/demo" }]);
});

const openNewTab = async () => {
  el.querySelector<HTMLElement>('[data-testid="project-new-session"]')!.click(); await settleDom();
  await (new Promise((r) => setTimeout(r, 50))); await settleDom();
};
const newPrompt = () => el.querySelector<HTMLElement>('[data-testid="new-session-tab"] textarea');
const paletteRow = (title: string) => [...document.querySelectorAll<HTMLElement>('[data-testid="palette"] [role="option"]')].find((o) => o.textContent?.trim().startsWith(title));

it("Ctrl+L on the new-session tab focuses its first prompt", async () => {
  await openNewTab();
  (document.activeElement as HTMLElement).blur();
  await press({ key: "l", code: "KeyL", ctrlKey: true });
  await (new Promise((r) => setTimeout(r, 50))); await settleDom();
  expect(document.activeElement).toBe(newPrompt());
});

it("the palette on the new-session tab changes the draft's permission mode, and offers Bypass when the daemon allows it", async () => {
  replies["session.list"] = { sessions: [session], projects: ["/p/demo"], permissionModes: ["default", "acceptEdits", "plan", "bypassPermissions"] };
  try {
    // Mounted again, so the first session.list brings the daemon's modes.
    await rerender();
    await openNewTab();
    await press({ key: "k", code: "KeyK", ctrlKey: true });
    expect(paletteRow("Focus prompt")).toBeDefined();
    paletteRow("Change permission mode")!.click(); await settleDom();
    expect(paletteRow("Bypass permissions")).toBeDefined();
    paletteRow("Plan mode")!.click(); await settleDom();
    expect(el.querySelector('[data-testid="new-session-tab"] [data-testid="mode-select"]')?.textContent).toContain("Plan mode");
  } finally {
    replies["session.list"] = { sessions: [session], projects: ["/p/demo"] };
  }
});

it.each([
  ["the first of two rows", ["/p/demo", "/p/other"], 0, false],
  ["a middle row, whether the reply lands before or after the dialog closes", ["/p/demo", "/p/mid", "/p/low"], 1, true],
])("after Remove project of %s the focus moves to the row below it, not to the page", async (_name, cwds, removeAt, listFirst) => {
  const rows = cwds.map((cwd, i): SessionListItem => (i === 0 ? session : { ...session, id: `2222222${i}-2222-3333-4444-555555555555`, cwd, title: cwd }));
  replies["session.list"] = { sessions: rows, projects: cwds };
  try {
    await rerender();
    const order = [...el.querySelectorAll<HTMLElement>('[data-testid="session-group"]')].map((r) => r.dataset.cwd as string);
    const removed = order[removeAt]!;
    const below = order[removeAt + 1]!;
    // The daemon's list after the remove arrives before the dialog's close finishes.
    if (listFirst) replies["session.list"] = { sessions: rows.filter((s) => s.cwd !== removed), projects: order.filter((c) => c !== removed) };
    el.querySelector<HTMLElement>(`[data-cwd="${removed}"] [data-testid="project-remove"]`)!.click(); await settleDom();
    document.querySelector<HTMLElement>('[data-testid="remove-project-confirm"]')!.click(); await settleDom();
    await (new Promise((r) => setTimeout(r, 50))); await settleDom();
    if (listFirst) expect(el.querySelector(`[data-cwd="${removed}"]`)).toBeNull();
    expect(document.activeElement).toBe(el.querySelector(`[data-cwd="${below}"] [data-testid="group-toggle"]`));
  } finally {
    replies["session.list"] = { sessions: [session], projects: ["/p/demo"] };
  }
});

describe("session list versions (GH-767)", () => {
  const listReqs = () => sent.filter((m) => m.type === "session.list") as { type: string; since?: string }[];
  const other: SessionListItem = { ...session, id: "other-1", cwd: "/p/other", title: "Other" };
  const saved = replies["session.list"];
  afterEach(() => void (replies["session.list"] = saved));

  

  

  it("asks with an empty since until a list brings a version, and keeps asking so when the daemon sends none", async () => {
    replies["session.list"] = { sessions: [session], projects: ["/p/demo"] };
    await rerender();
    const n = listReqs().length;
    await sessionsChanged({ type: "sessions.changed" }); await settleDom();
    await act(async () => {});
    expect(listReqs().length).toBeGreaterThan(n);
    expect(listReqs().slice(n).every((m) => m.since === "")).toBe(true);
  });

  
});

const panelBtn = () => el.querySelector('[data-testid="panel-toggle"]')!;
const sidePanel = () => el.querySelector('[data-testid="side-panel"]')!;

it("1440: the titlebar Toggle side panel button hides and shows the side panel; aria-expanded follows; kept across a reload", async () => {
  expect(panelBtn().getAttribute("aria-expanded")).toBe("true");
  expect(panelBtn().getAttribute("aria-controls")).toBe("side-panel");
  expect(panelBtn().className).toContain("max-lg:hidden");
  expect(sidePanel().id).toBe("side-panel");
  (panelBtn() as HTMLElement).click(); await settleDom();
  expect(panelBtn().getAttribute("aria-expanded")).toBe("false");
  expect(sidePanel().parentElement!.className).toContain("lg:hidden");
  expect(localStorage.getItem("claude-ui.sidePanelHidden")).toBe("1");
  await rerender();
  expect(panelBtn().getAttribute("aria-expanded")).toBe("false");
  expect(sidePanel().parentElement!.className).toContain("lg:hidden");
  await press({ key: "R", ctrlKey: true, shiftKey: true });
  expect(panelBtn().getAttribute("aria-expanded")).toBe("true");
  localStorage.clear();
});

it("Ctrl+\\ toggles the file tree, kept across a reload; with the panel hidden or on Changes it shows the panel, Files tab and tree", async () => {
  const tree = () => el.querySelector('[data-testid="file-tree"]');
  expect(tree()).not.toBeNull();
  await press({ key: "\\", ctrlKey: true });
  expect(tree()).toBeNull();
  await rerender();
  expect(tree()).toBeNull();
  (panelBtn() as HTMLElement).click(); await settleDom();
  await press({ key: "\\", ctrlKey: true });
  expect(panelBtn().getAttribute("aria-expanded")).toBe("true");
  expect(tree()).not.toBeNull();
  await pickSide(/changes/i);
  await press({ key: "\\", ctrlKey: true });
  expect(sideTab()).toMatch(/files/i);
  expect(tree()).not.toBeNull();
  localStorage.clear();
});

it("the terminal panel stays open across a reload", async () => {
  el.querySelector<HTMLElement>('[data-testid="terminal-toggle"]')!.click(); await settleDom();
  expect(el.querySelector('[data-testid="terminal-toggle"]')!.getAttribute("aria-pressed")).toBe("true");
  await rerender();
  expect(el.querySelector('[data-testid="terminal-toggle"]')!.getAttribute("aria-pressed")).toBe("true");
  el.querySelector<HTMLElement>('[data-testid="terminal-toggle"]')!.click(); await settleDom();
  localStorage.clear();
});

const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const clickId = (id: string) => act(async () => q(id)!.click());

it("wide screens dock the terminal at the bottom by default, spanning the session and side panel", async () => {
  await clickId("terminal-toggle");
  const t = q("terminal-panel")!;
  expect(t.dataset.dock).toBe("bottom");
  expect(q("bottom-panel")!.parentElement).toBe(q("work-area"));
  expect(q("bottom-panel")!.contains(t)).toBe(true);
  expect(q("bottom-panel")!.querySelector('[data-testid="pane-terminal"]')!.getAttribute("aria-selected")).toBe("true");
  expect(t.closest("main")).toBeNull();
  expect(q("work-area")!.querySelector('[data-testid="side-panel"]')).not.toBeNull();
  expect(q("work-area")!.contains(q("sidebar"))).toBe(false);
});

it("the titlebar terminal button opens and hides the terminal, pressed while shown", async () => {
  const b = () => q("terminal-toggle-titlebar")!;
  expect(b().getAttribute("aria-pressed")).toBe("false");
  expect(b().className).toContain("max-lg:hidden");
  expect(b().getAttribute("aria-label")).toBe("Toggle terminal (Ctrl+`)");
  expect(b().querySelector("svg.lucide-square-terminal")).not.toBeNull();
  await clickId("terminal-toggle-titlebar");
  expect(b().getAttribute("aria-pressed")).toBe("true");
  expect(q("terminal-panel")).not.toBeNull();
  await clickId("terminal-toggle-titlebar");
  expect(b().getAttribute("aria-pressed")).toBe("false");
  expect(q("terminal-panel")).toBeNull();
});

it("the bottom terminal resizes with the arrow keys (100px to 60%) and keeps its height across a reload", async () => {
  await clickId("terminal-toggle");
  const handle = () => el.querySelector<HTMLElement>('[role="separator"][aria-label="Resize terminal"]')!;
  expect(handle().getAttribute("aria-valuenow")).toBe("280");
  await press({ key: "ArrowUp" }, handle());
  expect(handle().getAttribute("aria-valuenow")).toBe("312");
  for (let i = 0; i < 30; i++) await press({ key: "ArrowUp" }, handle());
  expect(handle().getAttribute("aria-valuenow")).toBe(String(Math.round(window.innerHeight * 0.6)));
  for (let i = 0; i < 30; i++) await press({ key: "ArrowDown" }, handle());
  expect(handle().getAttribute("aria-valuenow")).toBe("100");
  await press({ key: "ArrowUp" }, handle());
  await rerender();
  expect(handle().getAttribute("aria-valuenow")).toBe("132");
  expect(q("work-area")!.style.getPropertyValue("--terminal-h")).toBe("132px");
});

const menuItem = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
const layoutKey = () => JSON.parse(localStorage.getItem("claude-ui.layout") ?? "null") as { side: string; areas: { side: string[]; bottom: string[] } } | null;

it("the terminal moves between bottom and side panel from the area menu, kept across a reload", async () => {
  await clickId("terminal-toggle");
  await clickId("dock-menu-bottom");
  expect(collapse(menuItem("dock-move").textContent)).toBe("Move Terminal to side panel");
  menuItem("dock-move").click(); await settleDom();
  expect(q("terminal-panel")!.dataset.dock).toBe("side");
  expect(q("side-panel")!.contains(q("terminal-panel"))).toBe(true);
  expect(q("side-panel")!.querySelector('[data-testid="pane-terminal"]')!.getAttribute("aria-selected")).toBe("true");
  expect(q("bottom-panel")).toBeNull();
  expect(layoutKey()!.areas.side).toContain("terminal");
  await rerender();
  // The layout is kept; which pane shows is per page and tab (Files), so pick the terminal again.
  expect(q("side-panel")!.querySelector('[data-testid="pane-terminal"]')).not.toBeNull();
  await clickId("pane-terminal");
  expect(q("terminal-panel")!.dataset.dock).toBe("side");
  await clickId("dock-menu-side");
  expect(collapse(menuItem("dock-move").textContent)).toBe("Move Terminal to bottom panel");
  menuItem("dock-move").click(); await settleDom();
  expect(q("terminal-panel")!.dataset.dock).toBe("bottom");
  expect(localStorage.getItem("claude-ui.layout")).toBeNull();
});

it("maximize hides the session view and side panel; restore and hide give them back", async () => {
  await clickId("terminal-toggle");
  const main = () => el.querySelector("main")!;
  await clickId("dock-maximize");
  expect(main().className).toContain("hidden");
  expect(el.querySelector('[aria-label="Resize terminal"]')).toBeNull();
  expect(q("dock-maximize")!.getAttribute("aria-label")).toBe("Restore panel");
  await clickId("dock-maximize");
  expect(main().className).not.toMatch(/(^| )hidden( |$)/);
  expect(el.querySelector('[aria-label="Resize terminal"]')).not.toBeNull();
  await clickId("dock-maximize");
  await clickId("dock-hide");
  expect(q("terminal-panel")).toBeNull();
  expect(main().className).not.toMatch(/(^| )hidden( |$)/);
  expect(q("terminal-toggle")!.getAttribute("aria-pressed")).toBe("false");
});

const mainHidden = () => /(^| )hidden( |$)/.test(el.querySelector("main")!.className);

it.each([
  ["Focus prompt", () => press({ key: "l", code: "KeyL", ctrlKey: true })],
  ["the side panel toggle and the show-pane commands", () => press({ key: "r", code: "KeyR", ctrlKey: true, shiftKey: true })],
  [
    "the shown session asks for permission",
    () => act(async () => emit({ type: "event", sessionId: ID, seq: 1, part: { type: "permission_request", id: "p1", requestId: "r1", toolUseId: "t1", tool: "Bash", input: { command: "touch x" }, suggestions: [], settled: false } })),
  ],
])("a maximized terminal restores for %s", async (_name, trigger) => {
  await clickId("terminal-toggle");
  await clickId("dock-maximize");
  expect(mainHidden()).toBe(true);
  await trigger();
  expect(mainHidden()).toBe(false);
  expect(q("dock-maximize")!.getAttribute("aria-label")).toBe("Maximize panel");
});

// `hidden lg:flex` shows on wide screens; a bare `hidden` or `lg:hidden` does not.
const hasHidden = (n: Element | null) => {
  const c = (n?.className ?? "").split(/\s+/);
  return (c.includes("hidden") && !c.includes("lg:flex")) || c.includes("lg:hidden");
};
const openFocus = () => act(async () => el.querySelector<HTMLElement>('[data-testid="focus-tab"] button')!.click());

it("GH-367: Focus keeps the side and bottom panels and the titlebar toggles of the session shown last, and its page comes before the side panel in the DOM (right side)", async () => {
  await clickId("terminal-toggle");
  await openFocus();
  expect(q("focus-page")).not.toBeNull();
  expect(hasHidden(q("side-panel")!.parentElement)).toBe(false);
  expect(hasHidden(q("bottom-panel"))).toBe(false);
  expect(q("panel-toggle")).not.toBeNull();
  expect(q("terminal-toggle-titlebar")).not.toBeNull();
  expect(q("focus-page")!.compareDocumentPosition(q("side-panel")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

const maximize = async () => {
  await clickId("dock-maximize");
  expect(mainHidden()).toBe(true);
};

it.each([
  [
    "opening Focus from the Focus tab restores a maximized bottom panel and shows the Focus page",
    maximize,
    openFocus,
    () => {
      expect(mainHidden()).toBe(false);
      expect(q("dock-maximize")!.getAttribute("aria-pressed")).toBe("false");
    },
  ],
  [
    "opening Focus from the sidebar Focus row restores a maximized bottom panel and shows the Focus page",
    maximize,
    () => clickId("focus-row-sidebar"),
    () => {
      expect(mainHidden()).toBe(false);
      expect(q("dock-maximize")!.getAttribute("aria-pressed")).toBe("false");
    },
  ],
  [
    "a hidden bottom panel stays hidden on Focus",
    () => clickId("dock-hide"),
    openFocus,
    () => {
      expect(q("bottom-panel")).toBeNull();
      expect(q("terminal-toggle")!.getAttribute("aria-pressed")).toBe("false");
    },
  ],
])("GH-499: %s", { tags: ["regression"] }, async (_name, prepare, opener, check) => {
  await clickId("terminal-toggle");
  await prepare();
  await opener();
  expect(q("focus-page")).not.toBeNull();
  check();
});

it("GH-367: narrow Focus still shows no docks", async () => {
  width = 390;
  await rerender();
  const tab = q("focus-tab")?.querySelector("button");
  if (tab) { tab.click(); await settleDom(); }
  else await clickId("focus-row-sidebar");
  expect(q("focus-page")).not.toBeNull();
  expect(mainHidden()).toBe(false);
  expect(q("terminal-toggle-titlebar")).toBeNull();
  expect(q("bottom-panel")).toBeNull();
  width = 1440;
});

it("hiding the side panel keeps the bottom terminal", async () => {
  await clickId("terminal-toggle");
  await clickId("panel-toggle");
  expect(q("side-panel")!.parentElement!.className).toContain("lg:hidden");
  expect(q("terminal-panel")!.dataset.dock).toBe("bottom");
  expect(el.querySelector('[aria-label="Resize side panel"]')).toBeNull();
});

it("narrow screens keep the terminal pane whatever the position", async () => {
  width = 800;
  await rerender();
  await clickId("pane-terminal");
  const t = q("terminal-panel")!;
  expect(t.dataset.dock).toBe("side");
  expect(q("side-panel")!.contains(t)).toBe(true);
  expect(q("bottom-panel")).toBeNull();
  localStorage.setItem("claude-ui.layout", JSON.stringify({ side: "right", areas: { side: ["changes", "files", "graph", "terminal"], bottom: [] } }));
  await rerender();
  await clickId("pane-terminal");
  expect(q("side-panel")!.contains(q("terminal-panel"))).toBe(true);
  expect(q("bottom-panel")).toBeNull();
});

const moveFromMenu = async (area: "side" | "bottom") => {
  await clickId(`dock-menu-${area}`);
  menuItem("dock-move").click(); await settleDom();
};
const paneTab = (area: string, p: string) => q(area)!.querySelector<HTMLElement>(`[data-pane-tab="${p}"]`);

it("the side panel docks left from its menu: DOM order side, resizer, session; kept across a reload; Reset layout restores right", async () => {
  const side = () => q("side-panel")!.parentElement!;
  const resizer = () => el.querySelector<HTMLElement>('[role="separator"][aria-label="Resize side panel"]')!;
  const session = () => el.querySelector("main > div.bg-card.flex-1")!;
  expect(q("dock-side-flip")).toBeNull();
  await clickId("dock-menu-side");
  expect(collapse(menuItem("dock-side-flip").textContent)).toBe("Move side panel to left");
  menuItem("dock-side-flip").click(); await settleDom();
  expect(layoutKey()!.side).toBe("left");
  const follows = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  expect(follows(side(), resizer())).toBe(true);
  expect(follows(resizer(), session())).toBe(true);
  expect(q("panel-toggle")!.querySelector("svg")!.getAttribute("class")).toContain("panel-left");
  // Arrow keys grow the panel to the right when it is on the left.
  const w = () => +resizer().getAttribute("aria-valuenow")!;
  const before = w();
  await press({ key: "ArrowRight" }, resizer());
  expect(w()).toBe(before + 32);
  await rerender();
  expect(follows(side(), session())).toBe(true);
  await clickId("dock-menu-side");
  expect(collapse(menuItem("dock-side-flip").textContent)).toBe("Move side panel to right");
  menuItem("dock-reset").click(); await settleDom();
  expect(localStorage.getItem("claude-ui.layout")).toBeNull();
  expect(follows(session(), side())).toBe(true);
  expect(q("panel-toggle")!.querySelector("svg")!.getAttribute("class")).toContain("panel-right");
});

it("moving Files to the bottom keeps its content mounted (same host and child nodes)", async () => {
  const host = () => el.querySelector<HTMLElement>('[data-pane-host="files"]')!;
  const h = host();
  const child = h.firstElementChild;
  expect(q("side-panel")!.contains(h)).toBe(true);
  await clickId("pane-files");
  await moveFromMenu("side");
  expect(host()).toBe(h);
  expect(h.firstElementChild).toBe(child);
  expect(q("bottom-panel")!.contains(h)).toBe(true);
  expect(paneTab("bottom-panel", "files")!.getAttribute("aria-selected")).toBe("true");
  expect(paneTab("bottom-panel", "terminal")).not.toBeNull();
  expect(layoutKey()!.areas.bottom).toEqual(["terminal", "files"]);
});

it("an area without panes is hidden: terminal to the side hides the bottom, all side panes to the bottom hide the side", async () => {
  await clickId("terminal-toggle");
  await moveFromMenu("bottom");
  expect(q("bottom-panel")).toBeNull();
  await clickId("dock-menu-side");
  menuItem("dock-move").click(); await settleDom(); // terminal back
  expect(q("bottom-panel")).not.toBeNull();
  for (const p of ["changes", "files", "graph"]) {
    const tab = paneTab("side-panel", p);
    if (!tab) continue;
    tab.click(); await settleDom();
    await moveFromMenu("side");
  }
  expect(q("side-panel")!.parentElement!.className).toContain("lg:hidden");
  expect(el.querySelector('[aria-label="Resize side panel"]')).toBeNull();
});

it("each session tab remembers its pane per area", async () => {
  await clickId("terminal-toggle");
  await clickId("pane-terminal"); // tab = bottom's terminal
  await clickId("pane-changes");
  expect(paneTab("side-panel", "changes")!.getAttribute("aria-selected")).toBe("true");
  expect(paneTab("bottom-panel", "terminal")!.getAttribute("aria-selected")).toBe("true");
});

it("shortcuts follow the panes: Ctrl+` shows the terminal in the side panel, Ctrl+Shift+G changes in the bottom, Ctrl+Shift+R toggles the side panel", async () => {
  localStorage.setItem("claude-ui.layout", JSON.stringify({ side: "left", areas: { side: ["files", "graph", "terminal"], bottom: ["changes"] } }));
  await rerender();
  await press({ key: "`", ctrlKey: true });
  expect(q("side-panel")!.contains(q("terminal-panel"))).toBe(true);
  expect(q("terminal-toggle-titlebar")!.getAttribute("aria-pressed")).toBe("true");
  await press({ key: "`", ctrlKey: true });
  expect(q("terminal-panel")).toBeNull();
  expect(q("side-panel")!.parentElement!.className).toContain("lg:hidden");
  await press({ key: "G", ctrlKey: true, shiftKey: true });
  expect(q("bottom-panel")).not.toBeNull();
  expect(paneTab("bottom-panel", "changes")!.getAttribute("aria-selected")).toBe("true");
  await press({ key: "R", ctrlKey: true, shiftKey: true });
  expect(q("side-panel")!.parentElement!.className).not.toContain("lg:hidden");
  await press({ key: "\\", ctrlKey: true });
  expect(q("side-panel")!.parentElement!.className).not.toContain("lg:hidden");
});

it("a pane's context menu moves it and focus lands on its tab in the new area", async () => {
  const tab = paneTab("side-panel", "changes")!;
  tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })); await settleDom();
  expect(collapse(menuItem("pane-move").textContent)).toBe("Move to bottom panel");
  menuItem("pane-move").click(); await settleDom();
  await (new Promise((r) => setTimeout(r, 50))); await settleDom();
  expect(q("bottom-panel")!.contains(paneTab("bottom-panel", "changes"))).toBe(true);
  expect(document.activeElement).toBe(paneTab("bottom-panel", "changes"));
});

const dnd = (target: Element | null, type: string, data: Map<string, string>, types = ["application/x-claude-ui-pane"]) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { dataTransfer: { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? "", types, dropEffect: "", effectAllowed: "" } });
  return act(async () => void target!.dispatchEvent(e));
};

it("dragging a pane tab outlines the areas, shows the bottom drop strip when hidden; drop moves; dragend (Esc) changes nothing", async () => {
  const data = new Map<string, string>();
  expect(q("bottom-panel")).toBeNull();
  await dnd(paneTab("side-panel", "files"), "dragstart", data);
  expect(q("side-panel")!.className).toContain("outline-dashed");
  expect(collapse(q("drop-bottom")!.textContent)).toBe("Bottom panel");
  // Esc: the browser fires dragend without drop.
  await dnd(paneTab("side-panel", "files"), "dragend", data);
  expect(q("drop-bottom")).toBeNull();
  expect(q("side-panel")!.className).not.toContain("outline");
  expect(localStorage.getItem("claude-ui.layout")).toBeNull();
  await dnd(paneTab("side-panel", "files"), "dragstart", data);
  await dnd(q("drop-bottom"), "dragover", data);
  expect(q("drop-bottom")!.className).toContain("border-primary bg-primary/5");
  await dnd(q("drop-bottom"), "drop", data);
  expect(q("bottom-panel")!.contains(paneTab("bottom-panel", "files"))).toBe(true);
  expect(paneTab("bottom-panel", "files")!.getAttribute("aria-selected")).toBe("true");
  expect(layoutKey()!.areas.bottom).toEqual(["terminal", "files"]);
  // Drop on a tab inserts before it.
  await dnd(paneTab("bottom-panel", "files"), "dragstart", data);
  await dnd(paneTab("bottom-panel", "terminal"), "drop", data);
  expect(layoutKey()!.areas.bottom).toEqual(["files", "terminal"]);
});

it.each([
  [
    "the area body; a session tab drag is not a target",
    () => q("side-panel")!,
    async () => {
      await dnd(q("side-panel"), "dragover", new Map(), ["application/x-claude-ui-tab"]);
      expect(q("side-panel")!.hasAttribute("data-drop-target")).toBe(false);
    },
  ],
  [
    "an area's content (inside a pane host)",
    // The pane content is portaled: its React events do not reach the section, so the section listens natively.
    () => q("side-panel")!.querySelector('[data-pane-host="files"]')!.firstElementChild!,
    undefined,
  ],
] as [string, () => Element, (() => Promise<void>) | undefined][])("dropping a pane on %s appends it and fills the area", async (_name, target, notATarget) => {
  await clickId("terminal-toggle");
  const data = new Map<string, string>();
  await dnd(paneTab("bottom-panel", "terminal"), "dragstart", data);
  await dnd(target(), "dragover", data);
  expect(q("side-panel")!.hasAttribute("data-drop-target")).toBe(true);
  await dnd(target(), "drop", data);
  expect(layoutKey()!.areas.side).toEqual(["changes", "files", "graph", "plan", "artifacts", "terminal"]);
  await notATarget?.();
});

/** Terminal in the side panel, Files in a maximized bottom panel: the side panel is hidden behind the maximize. */
const maximizedBottomWithSideTerminal = async () => {
  localStorage.setItem("claude-ui.layout", JSON.stringify({ side: "right", areas: { side: ["graph", "terminal"], bottom: ["files", "changes"] } }));
  await rerender();
  await press({ key: "E", ctrlKey: true, shiftKey: true }); // shows Files: opens the bottom panel
  await clickId("dock-maximize");
  expect(mainHidden()).toBe(true);
};

it.each([
  [
    "New terminal with the terminal in the side panel restores a maximized bottom panel, even when the terminal was the shown side pane",
    async () => {
      await press({ key: "`", ctrlKey: true });
      await clickId("dock-maximize");
      expect(mainHidden()).toBe(true);
      await press({ key: "`", ctrlKey: true, shiftKey: true });
    },
    () => expect(mainHidden()).toBe(false),
  ],
  [
    "moving a pane from a maximized bottom panel to the side panel restores it",
    async () => {
      await clickId("dock-menu-bottom");
      expect(collapse(menuItem("dock-move").textContent)).toBe("Move Files to side panel");
      menuItem("dock-move").click(); await settleDom();
    },
    () => {
      expect(mainHidden()).toBe(false);
      expect(q("side-panel")!.contains(paneTab("side-panel", "files"))).toBe(true);
    },
  ],
  [
    "reordering tabs inside a maximized bottom panel keeps it maximized",
    async () => {
      const data = new Map<string, string>();
      await dnd(paneTab("bottom-panel", "changes"), "dragstart", data);
      await dnd(paneTab("bottom-panel", "files"), "drop", data);
    },
    () => {
      expect(layoutKey()!.areas.bottom).toEqual(["changes", "files"]);
      expect(mainHidden()).toBe(true);
    },
  ],
])("%s", async (_name, doIt, check) => {
  await maximizedBottomWithSideTerminal();
  await doIt();
  check();
});

it("Ctrl+` with the terminal in the side panel restores a maximized bottom panel and, with the terminal shown behind it, focuses the shell", async () => {
  await maximizedBottomWithSideTerminal();
  await press({ key: "`", ctrlKey: true }); // terminal now the shown side pane
  expect(mainHidden()).toBe(false);
  expect(q("side-panel")!.contains(q("terminal-panel"))).toBe(true);
  await clickId("dock-maximize");
  q("dock-maximize")!.focus();
  const g = globalThis as { __termFocused?: number };
  const before = g.__termFocused ?? 0;
  await press({ key: "`", ctrlKey: true });
  expect(mainHidden()).toBe(false);
  await vi.waitFor(() => expect(g.__termFocused ?? 0).toBeGreaterThan(before));
});

it("moving the last pane of the bottom panel from its ⋯ menu puts the focus on the moved tab, not on the prompt box", async () => {
  localStorage.setItem("claude-ui.layout", JSON.stringify({ side: "right", areas: { side: ["changes", "graph", "terminal"], bottom: ["files"] } }));
  await rerender();
  // The prompt box had the focus before: the menu's own focus return would fall back to it once the area unmounts.
  await press({ key: "E", ctrlKey: true, shiftKey: true });
  promptBox().focus();
  await clickId("dock-menu-bottom");
  expect(collapse(menuItem("dock-move").textContent)).toBe("Move Files to side panel");
  menuItem("dock-move").click(); await settleDom();
  await (new Promise((r) => setTimeout(r, 100))); await settleDom();
  expect(q("bottom-panel")).toBeNull();
  expect(document.activeElement).toBe(paneTab("side-panel", "files"));
});

it("moving a pane away from a terminal that then shows (or moving the terminal) keeps the focus on the moved tab, not the shell", async () => {
  localStorage.setItem("claude-ui.layout", JSON.stringify({ side: "right", areas: { side: ["changes", "files", "graph", "terminal"], bottom: [] } }));
  await rerender();
  await press({ key: "`", ctrlKey: true });
  await clickId("pane-files"); // the terminal stays mounted, hidden
  const g = globalThis as { __termFocused?: number };
  const before = g.__termFocused ?? 0;
  const tab = paneTab("side-panel", "files")!;
  tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })); await settleDom();
  menuItem("pane-move").click(); await settleDom();
  await (new Promise((r) => setTimeout(r, 300))); await settleDom();
  expect(q("terminal-panel")!.className).not.toContain("hidden");
  expect(document.activeElement).toBe(paneTab("bottom-panel", "files"));
  expect(g.__termFocused ?? 0).toBe(before);
  // The terminal itself moved: it shows in the bottom panel, its tab keeps the focus.
  const t = paneTab("side-panel", "terminal")!;
  t.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })); await settleDom();
  menuItem("pane-move").click(); await settleDom();
  await (new Promise((r) => setTimeout(r, 300))); await settleDom();
  expect(q("bottom-panel")!.contains(q("terminal-panel"))).toBe(true);
  expect(document.activeElement).toBe(paneTab("bottom-panel", "terminal"));
  expect(g.__termFocused ?? 0).toBe(before);
  // Revealing it on purpose still focuses the shell (no key or pointer press before: the move's quiet is still on).
  paneTab("bottom-panel", "files")!.click(); await settleDom();
  paneTab("bottom-panel", "terminal")!.click(); await settleDom();
  await vi.waitFor(() => expect(g.__termFocused ?? 0).toBeGreaterThan(before));
});

it.each([
  [
    "wide",
    async () => {
      await clickId("terminal-toggle");
      const tab = paneTab("bottom-panel", "terminal")!;
      expect(tab.getAttribute("aria-selected")).toBe("true");
      tab.focus();
      return () => act(async () => tab.click());
    },
  ],
  [
    "narrow",
    async () => {
      width = 800;
      await rerender();
      const g = globalThis as { __termFocused?: number };
      const start = g.__termFocused ?? 0;
      await clickId("pane-terminal");
      // The first reveal's own shell focus lands first, then the count settles.
      await vi.waitFor(() => expect(g.__termFocused ?? 0).toBeGreaterThan(start));
      await ((await new Promise((r) => setTimeout(r, 50)))); await settleDom();
      expect(q("pane-terminal")!.getAttribute("aria-selected")).toBe("true");
      return () => clickId("pane-terminal");
    },
  ],
])("%s screens: a click on the selected terminal pane tab focuses the shell (GH-374)", { tags: ["regression"] }, async (_name, setup) => {
  const g = globalThis as { __termFocused?: number };
  const click = await setup();
  const before = g.__termFocused ?? 0;
  await click();
  await vi.waitFor(() => expect(g.__termFocused ?? 0).toBeGreaterThan(before));
});

it("a kept-mounted terminal revealed by Ctrl+`, New terminal or its pane tab takes the shell focus; a move before does not keep it quiet", { tags: ["regression"] }, async () => {
  localStorage.setItem("claude-ui.layout", JSON.stringify({ side: "right", areas: { side: ["changes", "files", "graph", "terminal"], bottom: [] } }));
  await rerender();
  await press({ key: "`", ctrlKey: true });
  const g = globalThis as { __termFocused?: number };
  // A move first: the terminal stays quiet only until the user's next input.
  paneTab("side-panel", "changes")!.click(); await settleDom();
  const t = paneTab("side-panel", "changes")!;
  t.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })); await settleDom();
  menuItem("pane-move").click(); await settleDom();
  const panel = q("terminal-panel")!;
  for (const reveal of [() => press({ key: "`", ctrlKey: true }), () => press({ key: "`", ctrlKey: true, shiftKey: true }), () => act(async () => paneTab("side-panel", "terminal")!.click())]) {
    paneTab("side-panel", "files")!.click(); await settleDom();
    expect(panel.className).toContain("hidden");
    const before = g.__termFocused ?? 0;
    await reveal();
    expect(q("terminal-panel")).toBe(panel);
    expect(panel.className).not.toContain("hidden");
    await vi.waitFor(() => expect(g.__termFocused ?? 0).toBeGreaterThan(before));
  }
});

it("after a move the focus is not taken back: a button focused right after keeps it", async () => {
  await clickId("terminal-toggle");
  const tab = paneTab("side-panel", "changes")!;
  tab.focus();
  tab.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true })); await settleDom();
  tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 0, clientY: 0 })); await settleDom();
  await vi.waitFor(() => expect(document.activeElement).toBe(menuItem("pane-move")));
  menuItem("pane-move").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await settleDom();
  await vi.waitFor(() => expect(document.activeElement).toBe(paneTab("bottom-panel", "changes")));
  // The user tabs on at once (Tab from the moved tab reaches the bottom panel's buttons).
  q("dock-maximize")!.focus();
  await (new Promise((r) => setTimeout(r, 600))); await settleDom();
  expect(document.activeElement).toBe(q("dock-maximize"));
});

it("with no pane in the side panel the toggle is disabled with the reason, and Ctrl+Shift+R does nothing", async () => {
  localStorage.setItem("claude-ui.layout", JSON.stringify({ side: "right", areas: { side: [], bottom: ["changes", "files", "graph", "terminal"] } }));
  await rerender();
  const b = q("panel-toggle")!;
  expect(b.getAttribute("aria-label")).toBe("No panes in the side panel");
  expect(b.getAttribute("aria-disabled")).toBe("true");
  expect(b.getAttribute("aria-expanded")).toBe("false");
  b.click(); await settleDom();
  await press({ key: "R", ctrlKey: true, shiftKey: true });
  expect(q("panel-toggle")!.getAttribute("aria-expanded")).toBe("false");
});

it("the terminal stays mounted while another pane of its area is selected", async () => {
  localStorage.setItem("claude-ui.layout", JSON.stringify({ side: "right", areas: { side: ["changes", "files", "graph", "terminal"], bottom: [] } }));
  await rerender();
  await press({ key: "`", ctrlKey: true });
  const t = q("terminal-panel")!;
  await clickId("pane-files");
  expect(q("terminal-panel")).toBe(t);
  expect(t.className).toContain("hidden");
  await clickId("pane-terminal");
  expect(q("terminal-panel")).toBe(t);
  expect(t.className).not.toContain("hidden");
  // Hiding the area unmounts it as before.
  await press({ key: "`", ctrlKey: true });
  expect(q("terminal-panel")).toBeNull();
});

it("Hide bottom panel is not the terminal's command (no Ctrl+` tip)", async () => {
  await clickId("terminal-toggle");
  expect(q("dock-hide")!.hasAttribute("data-command")).toBe(false);
  expect(q("dock-hide")!.getAttribute("aria-label")).toBe("Hide bottom panel");
});

it("the sessions sidebar resizes with the arrow keys (200px to half the window) and keeps its width across a reload", async () => {
  const handle = () => el.querySelector<HTMLElement>('[data-testid="sidebar-resizer"]')!;
  const width = () => el.querySelector<HTMLElement>('[data-testid="sidebar"]')!.style.getPropertyValue("--sidebar-w");
  expect(handle().getAttribute("aria-valuenow")).toBe("288");
  await press({ key: "ArrowRight" }, handle());
  expect(width()).toBe("320px");
  for (let i = 0; i < 30; i++) await press({ key: "ArrowLeft" }, handle());
  expect(handle().getAttribute("aria-valuenow")).toBe("200");
  await press({ key: "ArrowRight" }, handle());
  await rerender();
  expect(width()).toBe("232px");
  el.querySelector<HTMLElement>('[data-testid="tab-home"]')!.click(); await settleDom();
  expect(handle()).toBeNull();
  el.querySelector<HTMLElement>('[data-testid="tab-home"]')!.click(); await settleDom();
  localStorage.clear();
});

const MODES = ["default", "acceptEdits", "plan", "auto", "dontAsk"] as const;
const AUTO_MODELS = [
  { value: "sonnet", displayName: "Sonnet 5.5", description: "", supportsAutoMode: true },
  { value: "haiku", displayName: "Haiku 4.5", description: "" },
];
/** Mounts the app again so the first replies carry `over`. */
async function remount(over: Record<string, unknown>) {
  const saved = Object.fromEntries(Object.keys(over).map((k) => [k, replies[k]]));
  Object.assign(replies, over);
  await rerender();
  return () => Object.assign(replies, saved);
}
const pickOption = async (trigger: string, name: string) => {
  el.querySelector<HTMLElement>(trigger)!.click(); await settleDom();
  // Only the open popup: a chooser popup closed just before is still in the document (data-closed) until its exit ends, with an option of the same name.
  const option = [...document.querySelectorAll<HTMLElement>("[role=option]")].find((o) => !o.closest("[data-closed]") && squash(o.textContent) === squash(name))!;
  // bits-ui selects on pointerup (a plain click does not).
  option.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
  option.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }));
  // A combobox (the project chip) selects on click.
  if (option.isConnected) option.click();
  await settleDom(); await settleDom();
};
const optionsOf = async (scope: string) => {
  el.querySelector<HTMLElement>(`${scope} [data-testid="mode-select"]`)!.click(); await settleDom();
  const names = [...document.querySelectorAll<HTMLElement>("[role=option]")].map((o) => o.textContent?.trim());
  await press({ key: "Escape" });
  return names;
};

it.each([
  ["a session in auto mode that gets a model without auto support is in Ask, and a toast says why", "auto", "Auto mode not available for Haiku 4.5; switched to Ask"],
  ["a model change in another mode shows no toast", "plan", null],
])("%s", async (_name, mode, toastText) => {
  const before = { ...session, model: "sonnet", permissionMode: mode, permissionModes: [...MODES] };
  const restore = await remount({
    "session.list": { sessions: [before], projects: ["/p/demo"] },
    "session.subscribe": { logEpoch: "e1", session: before },
    "models.list": { models: AUTO_MODELS },
    "session.setModel": { session: { ...before, model: "haiku", permissionMode: mode === "auto" ? "default" : mode, permissionModes: ["default", "acceptEdits", "plan", "dontAsk"] } },
  });
  try {
    expect(el.querySelector('[data-testid="toast"]')).toBeNull();
    await pickOption('[data-testid="session-model"]', "Haiku 4.5");
    if (toastText) {
      // The daemon's session_model and session_permission_mode events (the log tells every tab).
      await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "session_model", id: "session_model", model: "haiku" } }); await settleDom();
      await emit({ type: "event", sessionId: ID, seq: 2, part: { type: "session_permission_mode", id: "session_permission_mode", mode: "default" } }); await settleDom();
      expect(collapse(el.querySelector('[data-testid="toast"]')?.textContent)).toBe(toastText);
      expect(el.querySelector('[data-testid="mode-select"]')?.textContent).toContain("Ask");
    } else {
      expect(el.querySelector('[data-testid="toast"]')).toBeNull();
    }
  } finally {
    restore();
  }
});

it("the new-session tab offers Auto mode only while its model supports it, and leaving auto shows the toast", async () => {
  const restore = await remount({
    "session.list": { sessions: [session], projects: ["/p/demo"], permissionModes: ["default", "acceptEdits", "plan", "auto", "dontAsk"] },
    "models.list": { models: [{ ...AUTO_MODELS[0]!, value: "default", displayName: "Default (recommended)" }, AUTO_MODELS[1]!] },
  });
  try {
    await openNewTab();
    const tab = '[data-testid="new-session-tab"]';
    expect(await optionsOf(tab)).toEqual(["Ask before edits", "Edit automatically", "Plan mode", "Auto mode", "Don't ask (deny unapproved)"]);
    await pickOption(`${tab} [data-testid="mode-select"]`, "Auto mode");
    expect(el.querySelector(`${tab} [data-testid="mode-select"]`)?.textContent).toContain("Auto mode");
    expect(el.querySelector('[data-testid="toast"]')).toBeNull();
    await pickOption(`${tab} [data-testid="session-model"]`, "Haiku 4.5");
    expect(collapse(el.querySelector('[data-testid="toast"]')?.textContent)).toBe("Auto mode not available for Haiku 4.5; switched to Ask");
    expect(el.querySelector(`${tab} [data-testid="mode-select"]`)?.textContent).toContain("Ask");
    expect(await optionsOf(tab)).not.toContain("Auto mode");
  } finally {
    restore();
  }
});

it.each([
  ["preselects the mode the daemon reports for its project; a picked mode stays", { "session.defaultMode": { mode: "auto" } }, "Auto mode"],
  ["starts in Ask when the daemon reports no default mode", {}, "Ask"],
])("the new-session tab %s", async (_name, defaultMode, preselected) => {
  const restore = await remount({
    "session.list": { sessions: [session], projects: ["/p/demo"], permissionModes: ["default", "acceptEdits", "plan", "auto", "dontAsk"] },
    "models.list": { models: [{ ...AUTO_MODELS[0]!, value: "default", displayName: "Default (recommended)" }, AUTO_MODELS[1]!] },
    ...defaultMode,
  });
  try {
    sent.length = 0;
    await openNewTab();
    const select = '[data-testid="new-session-tab"] [data-testid="mode-select"]';
    expect(el.querySelector(select)?.textContent).toContain(preselected);
    if (!("session.defaultMode" in defaultMode)) return;
    expect(sent).toContainEqual({ type: "session.defaultMode", cwd: "/p/demo" });
    await pickOption(select, "Plan mode");
    expect(el.querySelector(select)?.textContent).toContain("Plan mode");
    await pickOption('[data-testid="new-session-tab"] [data-testid="session-model"]', "Haiku 4.5");
    // Picked Plan stays; the model change does not bring the settings mode back.
    expect(el.querySelector(select)?.textContent).toContain("Plan mode");
  } finally {
    restore();
  }
});

it("the new-session tab shows Ask when a project's default mode (auto) arrives for a model without auto", async () => {
  const restore = await remount({
    "session.list": { sessions: [session, { ...session, id: "other", cwd: "/p/other" }], projects: ["/p/demo", "/p/other"], permissionModes: ["default", "acceptEdits", "plan", "auto", "dontAsk"] },
    "models.list": { models: [{ ...AUTO_MODELS[0]!, value: "default", displayName: "Default (recommended)" }, AUTO_MODELS[1]!] },
    "session.defaultMode": (m: { cwd: string }) => ({ mode: m.cwd === "/p/other" ? "auto" : "default" }),
  });
  try {
    await openNewTab();
    const tab = '[data-testid="new-session-tab"]';
    await pickOption(`${tab} [data-testid="session-model"]`, "Haiku 4.5");
    await pickOption(`${tab} [data-testid="project-chip"]`, "Oother/p/other");
    await (new Promise((r) => setTimeout(r, 50))); await settleDom();
    expect(sent).toContainEqual({ type: "session.defaultMode", cwd: "/p/other" });
    expect(el.querySelector(`${tab} [data-testid="mode-select"]`)?.textContent).toContain("Ask");
  } finally {
    restore();
  }
});

it("another client that gets only the session_model part follows the model's permission modes", async () => {
  const sonnet = { ...session, model: "sonnet", permissionMode: "default", permissionModes: [...MODES] };
  const restore = await remount({
    "session.list": { sessions: [sonnet], projects: ["/p/demo"] },
    "session.subscribe": { logEpoch: "e1", session: sonnet },
    "models.list": { models: AUTO_MODELS },
  });
  try {
    expect(await optionsOf("*")).toContain("Auto mode");
    await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "session_model", id: "session_model", model: "haiku" } }); await settleDom();
    expect(await optionsOf("*")).not.toContain("Auto mode");
    await emit({ type: "event", sessionId: ID, seq: 2, part: { type: "session_model", id: "session_model", model: "sonnet" } }); await settleDom();
    expect(await optionsOf("*")).toContain("Auto mode");
  } finally {
    restore();
  }
});

it("with no added project: empty state, and the Open project dialog adds a recent project in one click", async () => {
  replies["session.list"] = { sessions: [], projects: [], recentProjects: [{ cwd: "/p/cli", sessionCount: 2, lastActivity: Date.now() }] };
  location.hash = "";
  try {
    await sessionsChanged({ type: "sessions.changed" }); await settleDom();
    await act(async () => {});
    expect(el.textContent).toContain("No projects yet");
    el.querySelector<HTMLElement>('[data-testid="open-project"]')!.click(); await settleDom();
    await act(async () => {});
    sent.length = 0;
    document.querySelector<HTMLElement>('[data-testid="recent-row"]')!.click(); await settleDom();
    expect(sent).toContainEqual(expect.objectContaining({ type: "project.open", cwd: "/p/cli" }));
  } finally {
    replies["session.list"] = { sessions: [session], projects: ["/p/demo"] };
  }
});

it("a page-load link does not re-add a removed project; opening the session (click, popstate, notification) does", async () => {
  const subscribes = () => sent.filter((m) => m.type === "session.subscribe");
  // Page load with the session in the hash: only subscribed, the project stays removed until the user opens the session.
  sent.length = 0;
  await (root.unmount(), (root = createRoot(el)), root.render(App, {})); await settleDom();
  await act(async () => {});
  expect(subscribes()).toContainEqual(expect.objectContaining({ sessionId: ID }));
  expect(subscribes().some((m) => "addProject" in m)).toBe(false);
  // Reconnect: every held view is subscribed again, without addProject either.
  sent.length = 0;
  await reconnect(); await settleDom();
  await act(async () => {});
  expect(subscribes()).toContainEqual(expect.objectContaining({ sessionId: ID }));
  expect(subscribes().some((m) => "addProject" in m)).toBe(false);
  // The user opens a session of a project that is not added (sidebar row): addProject.
  const other = { ...session, id: "99999999-2222-3333-4444-555555555555", cwd: "/p/other" };
  replies["session.list"] = { sessions: [session, other], projects: ["/p/demo", "/p/other"] };
  replies["session.subscribe"] = { logEpoch: "e1", session: other };
  sent.length = 0;
  await (location.hash = `#${other.id}`, window.dispatchEvent(new PopStateEvent("popstate"))); await settleDom();
  await act(async () => {});
  expect(subscribes()).toContainEqual(expect.objectContaining({ sessionId: other.id, addProject: true }));
  replies["session.list"] = { sessions: [session], projects: ["/p/demo"] };
  replies["session.subscribe"] = { logEpoch: "e1", session };
});

it("a reconnect subscribes the visible tab first, then the other open tabs (GH-767)", async () => {
  const subscribes = () => sent.filter((m) => m.type === "session.subscribe") as unknown as { sessionId: string; background?: boolean }[];
  const mk = (id: string) => ({ ...session, id, title: id });
  const [a, b, c] = ["aaaaaaaa-2222-3333-4444-555555555555", "bbbbbbbb-2222-3333-4444-555555555555", "cccccccc-2222-3333-4444-555555555555"].map(mk);
  const all = [session, a!, b!, c!];
  replies["session.list"] = { sessions: all, projects: ["/p/demo"] };
  replies["session.subscribe"] = (m: { sessionId: string }) => ({ logEpoch: "e1", session: all.find((x) => x.id === m.sessionId) });
  try {
    // Open a, b, c in that order, then show the first one again: the visible tab is the oldest view, not the last.
    for (const x of [a!, b!, c!, a!]) {
      await (location.hash = `#${x.id}`, window.dispatchEvent(new PopStateEvent("popstate"))); await settleDom();
      await act(async () => {});
    }
    sent.length = 0;
    await reconnect(); await settleDom();
    await act(async () => {});
    const ids = subscribes().filter((m) => !m.background).map((m) => m.sessionId);
    expect(new Set(ids)).toEqual(new Set([ID, a!.id, b!.id, c!.id]));
    expect(ids[0]).toBe(a!.id);
  } finally {
    replies["session.list"] = { sessions: [session], projects: ["/p/demo"] };
    replies["session.subscribe"] = { logEpoch: "e1", session };
  }
});

it("opening the page-load session of a removed project (popstate, tab click) adds the project, though its view exists", async () => {
  const subscribes = () => sent.filter((m) => m.type === "session.subscribe");
  // The session is in the hash but not in the list: its project is not added.
  sent.length = 0;
  const restore = await remount({ "session.list": { sessions: [], projects: [] } });
  try {
    expect(subscribes().some((m) => "addProject" in m)).toBe(false);
    sent.length = 0;
    await (location.hash = "#new", window.dispatchEvent(new PopStateEvent("popstate"))); await settleDom();
    await (location.hash = `#${ID}`, window.dispatchEvent(new PopStateEvent("popstate"))); await settleDom();
    await act(async () => {});
    expect(subscribes()).toContainEqual(expect.objectContaining({ sessionId: ID, addProject: true }));
  } finally {
    restore();
  }
});

it("a page-load link to a session of a removed project shows the session with its title from the subscribe reply, no 'no longer exists' error, when subscribe answers before the list", async () => {
  // The daemon answers subscribe at once; the list waits for models and transcripts, then omits the session (project not added).
  let release!: (r: unknown) => void;
  const restore = await remount({ "session.list": new Promise((r) => (release = r)), "session.subscribe": { logEpoch: "e1", session, title: "Fix the parser" } });
  try {
    // Before the list answers: the tab already has its title.
    expect(el.querySelector('[data-testid="tab-switcher"]')?.parentElement?.textContent).toContain("Fix the parser");
    await release({ sessions: [], projects: [] }); await settleDom();
    await act(async () => {});
    expect(el.textContent).not.toContain("That session no longer exists");
    expect(location.hash).toBe(`#${ID}`);
    expect(el.querySelector('[data-testid="tab-switcher"]')?.textContent).toContain("Fix the parser");
  } finally {
    restore();
  }
});

it("a session in a linked worktree shows '<project> · <branch>' in its tab tooltip and session header", async () => {
  const wt = { ...session, cwd: "/p/demo-wt" };
  const worktrees = { "/p/demo": [{ path: "/p/demo", branch: "main", main: true }, { path: "/p/demo-wt", branch: "feature-x", main: false }] };
  const restore = await remount({ "session.list": { sessions: [wt], projects: ["/p/demo"], worktrees }, "session.subscribe": { logEpoch: "e1", session: wt } });
  try {
    expect(el.querySelector(`[data-tab-id="${ID}"]`)!.getAttribute("title")).toContain("demo · feature-x");
    expect(collapse(el.querySelector('[data-testid="session-project"]')?.textContent)).toBe("demo · feature-x");
  } finally {
    restore();
  }
});

it("the Tab grouping setting drives the tab order and which tabs may move past each other (GH-135)", async () => {
  const A = "aaaaaaaa-2222-3333-4444-555555555555", B = "bbbbbbbb-2222-3333-4444-555555555555", C = "cccccccc-2222-3333-4444-555555555555";
  const sA = { ...session, id: A, title: "Alpha", cwd: "/p/demo" };
  const sB = { ...session, id: B, title: "Beta", cwd: "/p/demo-wt" };
  const sC = { ...session, id: C, title: "Gamma", cwd: "/p/other" };
  const worktrees = { "/p/demo": [{ path: "/p/demo", branch: "main", main: true }, { path: "/p/demo-wt", branch: "feature-x", main: false }] };
  const order = () => [...el.querySelectorAll<HTMLElement>("[data-tab-id]:not([data-testid=focus-tab])")].map((t) => t.dataset.tabId);
  const alt = (id: string, key: string) => press({ key, altKey: true, shiftKey: true }, el.querySelector(`[data-tab-id="${id}"] [role="tab"]`)!);
  const mount = async (grouping?: string) => {
    location.hash = `#${A}`;
    localStorage.setItem("claude-ui.tabs", JSON.stringify([A, C, B]));
    if (grouping) localStorage.setItem("claude-ui.tabGrouping", grouping);
    else localStorage.removeItem("claude-ui.tabGrouping");
    const back = await remount({ "session.list": { sessions: [sA, sB, sC], projects: ["/p/demo", "/p/other"], worktrees }, "session.subscribe": (m: { sessionId: string }) => ({ logEpoch: "e1", session: [sA, sB, sC].find((x) => x.id === m.sessionId) ?? sA }) });
    await (new Promise((r) => setTimeout(r, 50))); await settleDom();
    return back;
  };
  let restore = await mount();
  try {
    // By project: the worktree session joins its project's group, which may reorder inside it.
    expect(order()).toEqual([A, B, C]);
    await alt(A, "ArrowRight");
    expect(order()).toEqual([B, A, C]);
    restore();
    // By worktree: B is its own group, so the stored order stays and A cannot move past C.
    restore = await mount("worktree");
    expect(order()).toEqual([A, C, B]);
    await alt(A, "ArrowRight");
    expect(order()).toEqual([A, C, B]);
    restore();
    // None: one flat list, A moves past C.
    restore = await mount("none");
    expect(order()).toEqual([A, C, B]);
    await alt(A, "ArrowRight");
    expect(order()).toEqual([C, A, B]);
  } finally {
    restore();
    localStorage.removeItem("claude-ui.tabGrouping");
    localStorage.removeItem("claude-ui.tabs");
  }
});

describe("a reload keeps the stored tab order while the session list is late (GH-196)", () => {
  const mk = (id: string, cwd: string) => ({ ...session, id, title: id.slice(0, 1), cwd });
  const order = () => [...el.querySelectorAll<HTMLElement>("[data-tab-id]:not([data-testid=focus-tab])")].map((t) => t.dataset.tabId);
  const stored = () => JSON.parse(localStorage.getItem("claude-ui.tabs")!);
  const ids = { A: "aaaaaaaa-2222-3333-4444-555555555555", B: "bbbbbbbb-2222-3333-4444-555555555555", C: "cccccccc-2222-3333-4444-555555555555" };
  afterEach(() => {
    localStorage.removeItem("claude-ui.tabs");
    localStorage.removeItem("claude-ui.tabGrouping");
  });

  const A = ids.A, B = ids.B, C = ids.C;
  it.each([
    [
      "the subscribe reply before the list does not gather the unknown tabs",
      [mk(A, "/p/one"), mk(B, "/p/two"), mk(C, "/p/one")],
      { projects: ["/p/one", "/p/two"] },
      A,
      [B, A, C],
    ],
    [
      "a worktree session keeps its slot until the list brings the worktrees",
      [mk(A, "/p/one"), mk(B, "/p/one-wt"), mk(C, "/p/one")],
      { projects: ["/p/one"], worktrees: { "/p/one": [{ path: "/p/one", branch: "main", main: true }, { path: "/p/one-wt", branch: "f", main: false }] } },
      B,
      [A, B, C],
    ],
  ])("%s", async (_name, all, list, shown, tabs) => {
    location.hash = `#${shown}`;
    localStorage.setItem("claude-ui.tabs", JSON.stringify(tabs));
    let release!: (r: unknown) => void;
    const restore = await remount({ "session.list": new Promise((r) => (release = r)), "session.subscribe": (m: { sessionId: string }) => ({ logEpoch: "e1", session: all.find((x) => x.id === m.sessionId) ?? all[0] }) });
    try {
      expect(order()).toEqual(tabs);
      expect(stored()).toEqual(tabs);
      await release({ sessions: all, ...list }); await settleDom();
      await act(async () => {});
      expect(order()).toEqual(tabs);
      expect(stored()).toEqual(tabs);
    } finally {
      restore();
    }
  });
});

describe("a tab that never resolves, and moves while the list loads (GH-201)", () => {
  const mk = (id: string, cwd: string) => ({ ...session, id, title: id.slice(0, 1), cwd });
  const ids = { A: "aaaaaaaa-2222-3333-4444-555555555555", B: "bbbbbbbb-2222-3333-4444-555555555555", H: "dddddddd-2222-3333-4444-555555555555" };
  afterEach(() => localStorage.removeItem("claude-ui.tabs"));

  it("a tab whose subscribe fails with another code than unknown_session does not hide the group chips", async () => {
    const { A, B, H } = ids;
    const all = [mk(A, "/p/one"), mk(B, "/p/two")];
    location.hash = `#${H}`;
    localStorage.setItem("claude-ui.tabs", JSON.stringify([A, B, H]));
    const restore = await remount({
      "session.list": { sessions: all, projects: ["/p/one", "/p/two"] },
      "session.subscribe": (m: { sessionId: string }) => {
        if (m.sessionId === H) throw Object.assign(new Error("boom"), { code: "internal" });
        return { logEpoch: "e1", session: all.find((x) => x.id === m.sessionId) };
      },
    });
    try {
      await act(async () => {});
      expect(el.querySelectorAll("[data-group-chip]").length).toBe(2);
    } finally {
      restore();
    }
  });

  it("a session opened by link that needs the other OpenCode binary shows the daemon's message (GH-863)", async () => {
    const { A } = ids;
    // An OpenCode session id, not a UUID.
    const H = "ses_e05b93227ffeNKwoybf1RL1QK4";
    const all = [mk(A, "/p/one")];
    const message = "This session needs an OpenCode 1 binary. Set Settings › OpenCode › path to one.";
    location.hash = `#${H}`;
    localStorage.setItem("claude-ui.tabs", JSON.stringify([A]));
    const restore = await remount({
      "session.list": { sessions: all, projects: ["/p/one"] },
      "session.subscribe": (m: { sessionId: string }) => {
        if (m.sessionId === H) throw Object.assign(new Error(message), { code: "opencode_version_mismatch" });
        return { logEpoch: "e1", session: all.find((x) => x.id === m.sessionId) };
      },
    });
    try {
      await act(async () => {});
      await act(async () => {});
      expect(el.textContent).toContain(message);
    } finally {
      restore();
    }
  });

  it("a move while the session list is not in is applied, not refused silently", async () => {
    const { A, B } = ids;
    const C = "cccccccc-2222-3333-4444-555555555555";
    const all = [mk(A, "/p/one"), mk(B, "/p/two"), mk(C, "/p/one")];
    location.hash = `#${A}`;
    localStorage.setItem("claude-ui.tabs", JSON.stringify([A, B, C]));
    const restore = await remount({ "session.list": new Promise(() => {}), "session.subscribe": (m: { sessionId: string }) => ({ logEpoch: "e1", session: all.find((x) => x.id === m.sessionId) ?? all[0] }) });
    try {
      await press({ key: "ArrowRight", altKey: true, shiftKey: true }, el.querySelector(`[data-tab-id="${A}"] [role="tab"]`)!);
      expect(JSON.parse(localStorage.getItem("claude-ui.tabs")!)).toEqual([B, A, C]);
    } finally {
      restore();
    }
  });
});

describe("worktrees", () => {
  const main = { path: "/p/demo", branch: "main", main: true };
  const managed = "/p/demo/.claude/worktrees/x";
  const field = (name: string, value: string) =>
    act(async () => {
      const input = document.querySelector<HTMLInputElement>(`[data-testid="${name}"]`)!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

  it("Shift+click on Create worktree creates at once with a generated name: the new-session tab held, then in the new worktree", async () => {
    let done!: (r: unknown) => void;
    const listed = { sessions: [session], projects: ["/p/demo"], worktrees: { "/p/demo": [main] } };
    const restore = await remount({
      "session.list": listed,
      "worktree.create": () => new Promise((r) => (done = r)),
    });
    const from = sent.length;
    try {
      el.querySelector<HTMLElement>('[data-testid="project-new-worktree"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true })); await settleDom();
      expect(sent.slice(from).filter((m) => m.type === "worktree.create")).toEqual([{ type: "worktree.create", cwd: "/p/demo" }]);
      expect(collapse(el.querySelector('[data-testid="external-turn"]')?.textContent)).toBe("Creating worktree…");
      replies["session.list"] = { ...listed, worktrees: { "/p/demo": [main, { path: managed, branch: "worktree-x", main: false }] } };
      await done({ path: managed, branch: "worktree-x" }); await settleDom();
      await act(async () => {});
      expect(el.querySelector('[data-testid="worktree-chip"]')?.textContent).toContain("worktree-x");
      expect(el.querySelector('[data-testid="external-turn"]')).toBeNull();
    } finally {
      restore();
    }
  });

  it("Remove worktree asks with the counts and removes on confirm; Esc returns focus to the button", async () => {
    const listed = { sessions: [session], projects: ["/p/demo"], worktrees: { "/p/demo": [main, { path: managed, branch: "worktree-x", main: false }] } };
    const restore = await remount({ "session.list": listed, "worktree.status": { uncommitted: 2, commits: 1, ahead: 1, safety: "has_work", branch: "worktree-x" }, "worktree.remove": { ignoredDeleted: 3 } });
    const from = sent.length;
    const trash = () => el.querySelector<HTMLElement>('[data-testid="worktree-remove"]')!;
    try {
      // A real click focuses the button (jsdom's does not); the dialog returns focus to it.
      await (trash().focus(), trash().click()); await settleDom();
      expect(document.querySelector('[data-testid="remove-worktree-dialog"]')).not.toBeNull();
      await press({ key: "Escape" });
      await vi.waitFor(() => expect(document.querySelector('[data-testid="remove-worktree-dialog"]')).toBeNull());
      expect(document.activeElement).toBe(trash());
      trash().click(); await settleDom();
      document.querySelector<HTMLElement>('[data-testid="remove-worktree-confirm"]')!.click(); await settleDom();
      // Confirm sends the counts the dialog showed: the daemon checks again and refuses when there is more work now.
      expect(sent.slice(from).filter((m) => m.type === "worktree.remove")).toEqual([{ type: "worktree.remove", cwd: "/p/demo", path: managed, expectSafe: false, expect: { uncommitted: 2, ahead: 1 } }]);
      expect(document.body.textContent).toContain("3 ignored files deleted");
    } finally {
      restore();
    }
  });

  describe("Remove worktree dialog (GH-462)", () => {
    const dlg = () => document.querySelector<HTMLElement>('[data-testid="remove-worktree-dialog"]');
    const confirmBtn = () => document.querySelector<HTMLButtonElement>('[data-testid="remove-worktree-confirm"]');
    const stat = (o: object = {}) => ({ checkedAt: Date.now(), uncommitted: 0, untracked: 0, commits: 0, ahead: 0, branch: "worktree-x", branchMerged: false, running: 0, safety: "safe", ...o });
    const listed = { sessions: [session], projects: ["/p/demo"], worktrees: { "/p/demo": [main, { path: managed, branch: "worktree-x", main: false }] } };
    const trash = (path = managed) => el.querySelector<HTMLElement>(`[data-path="${path}"] [data-testid="worktree-remove"]`)!;
    const removing = () => [...el.querySelectorAll<HTMLElement>('[data-testid="worktree-removing"]')].map((e) => e.closest<HTMLElement>('[data-testid="worktree-row"]')!.dataset.path);

    it("the trash opens the remove dialog at once with Checking… and Remove worktree disabled", async () => {
      const restore = await remount({ "session.list": listed, "worktree.status": () => new Promise(() => {}) });
      try {
        trash().click(); await settleDom();
        expect(dlg()?.querySelector('[role="heading"], h2')?.textContent ?? dlg()!.textContent).toContain("Remove worktree worktree-x?");
        expect(dlg()!.textContent).toContain("Checking…");
        expect(confirmBtn()!.disabled).toBe(true);
      } finally {
        restore();
      }
    });

    it("the status fills the description and enables Remove; a blocked status shows the reason and no Remove button", async () => {
      let st: object = stat({ uncommitted: 2, commits: 1 });
      const restore = await remount({ "session.list": listed, "worktree.status": () => st });
      try {
        trash().click(); await settleDom();
        expect(dlg()!.textContent).toContain("You have 2 uncommitted files and 1 commit on worktree-x. All will be lost if you remove.");
        expect(confirmBtn()!.disabled).toBe(false);
        await press({ key: "Escape" });
        st = stat({ safety: "blocked", blocked: "sessions_running", running: 1 });
        trash().click(); await settleDom();
        expect(dlg()!.textContent).toContain("Worktree worktree-x cannot be removed: A session there is running or needs input");
        expect(confirmBtn()).toBeNull();
        expect(document.querySelector('[data-testid="remove-worktree-cancel"]')).not.toBeNull();
        await press({ key: "Escape" });
        // An error reply shows its message, also without Remove.
        st = Promise.reject(new Error("daemon says no")) as never;
        trash().click(); await settleDom();
        expect(dlg()!.textContent).toContain("daemon says no");
        expect(confirmBtn()).toBeNull();
      } finally {
        restore();
      }
    });

    it("Esc during Checking… closes the dialog and a late reply does not reopen it", async () => {
      let answer!: (r: unknown) => void;
      const restore = await remount({ "session.list": listed, "worktree.status": () => new Promise((r) => (answer = r)) });
      try {
        trash().click(); await settleDom();
        expect(dlg()).not.toBeNull();
        await press({ key: "Escape" });
        await vi.waitFor(() => expect(dlg()).toBeNull());
        await answer(stat()); await settleDom();
        expect(dlg()).toBeNull();
        expect(el.textContent).not.toContain("not removed");
      } finally {
        restore();
      }
    });

    it("a cached status shows at once with checked N min ago", async () => {
      let calls = 0;
      const restore = await remount({ "session.list": listed, "worktree.status": () => (++calls === 1 ? stat({ uncommitted: 3, checkedAt: Date.now() - 5 * 60_000 }) : new Promise(() => {})) });
      try {
        // Hover warms the status (the first call); the click then waits for a fresh one.
        trash().dispatchEvent(new PointerEvent("pointerenter")); await settleDom();
        trash().click(); await settleDom();
        expect(calls).toBe(2);
        expect(dlg()!.textContent).toContain("You have 3 uncommitted files on worktree-x. All will be lost if you remove.");
        expect(dlg()!.textContent).toContain("checked 5m");
        expect(dlg()!.textContent).toContain("Checking…");
        expect(confirmBtn()!.disabled).toBe(true);
      } finally {
        restore();
      }
    });

    it("Confirm closes at once; the row shows Removing… until the list refresh drops it; a failure restores it and shows the daemon message", async () => {
      let settle!: { ok: () => void; fail: (e: Error) => void };
      const restore = await remount({
        "session.list": listed,
        "worktree.status": stat(),
        "worktree.remove": () => new Promise((ok, fail) => (settle = { ok: () => ok({}), fail })),
      });
      try {
        trash().click(); await settleDom();
        // The removal runs through requests and timers: each step waits for its own condition, not for a fixed number of ticks.
        confirmBtn()!.click(); await settleDom();
        await vi.waitFor(() => expect(dlg()).toBeNull());
        await vi.waitFor(() => expect(removing()).toEqual([managed]));
        // Failure: the row is back and the message shows.
        await settle.fail(new Error("Changed since it was checked: 1 files, 0 commits")); await settleDom();
        await vi.waitFor(() => expect(removing()).toEqual([]));
        await vi.waitFor(() => expect(el.textContent).toContain("Worktree worktree-x not removed: Changed since it was checked: 1 files, 0 commits"));
        expect(el.querySelector(`[data-path="${managed}"]`)).not.toBeNull();
        // Success: the refreshed list drops the row.
        trash().click(); await settleDom();
        confirmBtn()!.click(); await settleDom();
        await vi.waitFor(() => expect(removing()).toEqual([managed]));
        replies["session.list"] = { ...listed, worktrees: { "/p/demo": [main] } };
        await settle.ok(); await settleDom();
        await act(async () => {});
        await vi.waitFor(() => expect(removing()).toEqual([]));
        await vi.waitFor(() => expect(el.querySelector(`[data-path="${managed}"]`)).toBeNull());
      } finally {
        restore();
      }
    });

    it("two removals run at once, each row with its own Removing…", async () => {
      const two = "/p/demo/.claude/worktrees/y";
      const both = { ...listed, worktrees: { "/p/demo": [main, { path: managed, branch: "worktree-x", main: false }, { path: two, branch: "worktree-y", main: false }] } };
      const done: Record<string, () => void> = {};
      const restore = await remount({
        "session.list": both,
        "worktree.status": (m: { path: string }) => stat({ branch: m.path === two ? "worktree-y" : "worktree-x" }),
        "worktree.remove": (m: { path: string }) => new Promise((ok) => (done[m.path] = () => ok({}))),
      });
      try {
        trash(managed).click(); await settleDom();
        confirmBtn()!.click(); await settleDom();
        trash(two).click(); await settleDom();
        confirmBtn()!.click(); await settleDom();
        expect(removing().sort()).toEqual([managed, two].sort());
        await done[managed]!(); await settleDom();
        await act(async () => {});
        expect(removing()).toEqual([two]);
      } finally {
        restore();
      }
    });
  });

  it("palette Clean up worktrees and workers… opens the Clean up dialog for all projects", async () => {
    const listed = { sessions: [session], projects: ["/p/demo"], worktrees: { "/p/demo": [main, { path: managed, branch: "worktree-x", main: false }] } };
    const restore = await remount({ "session.list": listed, "worktree.status": { uncommitted: 0, untracked: 0, commits: 0, ahead: 0, branch: "worktree-x", branchMerged: false, running: 0, safety: "safe" } });
    const from = sent.length;
    try {
      await press({ key: "k", code: "KeyK", ctrlKey: true });
      paletteRow("Clean up worktrees and workers…")!.click(); await settleDom();
      // The dialog is a lazy chunk (GH-775).
      await vi.waitFor(() => expect(document.querySelector('[data-testid="cleanup-dialog"]')).not.toBeNull(), { timeout: 10_000 });
      await act(async () => {});
      const d = document.querySelector('[data-testid="cleanup-dialog"]')!;
      expect(d.textContent).toContain("All projects");
      expect(sent.slice(from).filter((m) => m.type === "worktree.status")).toEqual([{ type: "worktree.status", cwd: "/p/demo", path: managed, scan: expect.any(String) }]);
      expect(d.textContent).toContain("Remove 1");
    } finally {
      restore();
    }
  });

  it("Create worktree: click opens the modal; Create sends the normalized branch and opens a new session tab in the worktree; Shift+click and the palette", async () => {
    const made = "/p/demo/.claude/worktrees/fix-login-u";
    const listed = { sessions: [session], projects: ["/p/demo"], worktrees: { "/p/demo": [main] } };
    const restore = await remount({
      "session.list": listed,
      "settings.get": { settings: { jira: { url: "", email: "", template: "{type}/{key}-{summary}" } }, jiraToken: false },
      "worktree.branches": { branches: [{ name: "main", local: true, worktree: "/p/demo" }], defaultBase: "HEAD" },
      "worktree.create": { path: made, branch: "fix-login-u" },
    });
    const from = sent.length;
    try {
      el.querySelector<HTMLElement>('[data-testid="project-new-worktree"]')!.click(); await settleDom();
      // The dialog is a lazy chunk (GH-775): it draws when the chunk has loaded.
      await vi.waitFor(() => expect(document.querySelector('[data-testid="create-worktree"]')).not.toBeNull(), { timeout: 10_000 });
      expect(document.querySelector('[data-testid="create-worktree"]')).not.toBeNull();
      expect(sent.slice(from).filter((m) => m.type === "worktree.create")).toEqual([]);
      await field("create-worktree-name", "Fix Login Ü");
      replies["session.list"] = { ...listed, worktrees: { "/p/demo": [main, { path: made, branch: "fix-login-u", main: false }] } };
      document.querySelector<HTMLElement>('[data-testid="create-worktree-confirm"]')!.click(); await settleDom();
      await act(async () => {});
      await act(async () => {});
      expect(sent.slice(from).filter((m) => m.type === "worktree.create")).toEqual([{ type: "worktree.create", cwd: "/p/demo", branch: "fix-login-u" }]);
      expect(document.querySelector('[data-testid="create-worktree"]')).toBeNull();
      expect(el.querySelector('[data-testid="worktree-chip"]')?.textContent).toContain("fix-login-u");
      // The palette opens the same modal.
      await press({ key: "k", code: "KeyK", ctrlKey: true });
      paletteRow("New worktree…")!.click(); await settleDom();
      await act(async () => {});
      expect(document.querySelector('[data-testid="create-worktree"]')).not.toBeNull();
    } finally {
      restore();
    }
  });
});

it("a session without transcript gets its title during the first turn: its events refresh the list, throttled", async () => {
  const fresh = { ...session, title: "New session", transcript: false };
  const restore = await remount({ "session.list": { sessions: [fresh], projects: ["/p/demo"] }, "session.subscribe": { logEpoch: "e1", session: fresh } });
  const lists = () => sent.filter((m) => m.type === "session.list").length;
  const event = (seq: number) => act(async () => emit({ type: "event", sessionId: ID, seq, part: { type: "user_text", id: `u${seq}`, text: "hi", images: [] } }));
  try {
    expect(el.querySelector('[data-testid="tab-switcher"]')?.textContent).toContain("New session");
    const before = lists();
    await event(1);
    await event(2);
    expect(lists()).toBe(before + 1);
    // Its transcript exists now: the title is the SDK's, and further events do not refresh the list.
    replies["session.list"] = { sessions: [{ ...fresh, title: "hi", transcript: true }], projects: ["/p/demo"] };
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 5_000 });
    await event(3);
    vi.useRealTimers();
    await act(async () => {});
    expect(el.textContent).toContain("hi");
    const after = lists();
    await event(4);
    expect(lists()).toBe(after);
  } finally {
    vi.useRealTimers();
    restore();
  }
});

it("a link to an open session opens it at the bottom: the timeline remounts, like a notification click", async () => {
  const log = () => el.querySelector('[role="log"]');
  const before = log();
  expect(before).not.toBeNull();
  window.dispatchEvent(new PopStateEvent("popstate")); await settleDom();
  expect(log()).not.toBeNull();
  expect(log()).not.toBe(before);
});

it("a session opened in Don't ask that goes to Auto mode with Shift+Tab and then gets a model without auto support ends in Ask: the picker sends no mode the user did not pick", async () => {
  const dontAsk = { ...session, model: "sonnet", permissionMode: "dontAsk", permissionModes: [...MODES] };
  const restore = await remount({
    "session.list": { sessions: [dontAsk], projects: ["/p/demo"] },
    "session.subscribe": { logEpoch: "e1", session: dontAsk },
    "models.list": { models: AUTO_MODELS },
    "session.setPermissionMode": { session: dontAsk },
    "session.setModel": { session: { ...dontAsk, model: "haiku", permissionMode: "default", permissionModes: ["default", "acceptEdits", "plan", "dontAsk"] } },
  });
  let seq = 0;
  const event = (part: unknown) => act(async () => emit({ type: "event", sessionId: ID, seq: ++seq, part }));
  try {
    // Opened once: the picker's items are registered (development-docs/GH-37 proposals: the tester picked Don't ask first).
    await pickOption('[data-testid="mode-select"]', "Don't ask (deny unapproved)");
    for (const mode of ["default", "acceptEdits", "plan", "auto"]) {
      await press({ key: "Tab", shiftKey: true }, el.querySelector("textarea")!);
      await event({ type: "session_permission_mode", id: "session_permission_mode", mode });
    }
    sent.length = 0;
    await pickOption('[data-testid="session-model"]', "Haiku 4.5");
    await event({ type: "session_model", id: "session_model", model: "haiku" });
    await event({ type: "session_permission_mode", id: "session_permission_mode", mode: "default" });
    expect(sent.filter((m) => m.type.startsWith("session.set"))).toEqual([{ type: "session.setModel", sessionId: ID, model: "haiku" }]);
    expect(el.querySelector('[data-testid="mode-select"]')?.textContent).toContain("Ask");
  } finally {
    restore();
  }
});

it("a pending permission request keeps the Permission mode picker; changing the mode sends setPermissionMode and leaves the request pending (GH-145)", { tags: ["regression"] }, async () => {
  const s = { ...session, model: "sonnet", permissionMode: "default", permissionModes: [...MODES] };
  const restore = await remount({
    "session.list": { sessions: [s], projects: ["/p/demo"] },
    "session.subscribe": { logEpoch: "e1", session: s },
    "models.list": { models: AUTO_MODELS },
    "session.setPermissionMode": { session: { ...s, permissionMode: "auto" } },
  });
  try {
    await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "permission_request", id: "p1", requestId: "r1", toolUseId: "t1", tool: "Bash", input: { command: "touch x" }, suggestions: [], settled: false } }); await settleDom();
    expect(el.querySelector('[data-testid="permission-panel"] [data-testid="mode-select"]')).not.toBeNull();
    sent.length = 0;
    await pickOption('[data-testid="permission-panel"] [data-testid="mode-select"]', "Auto mode");
    expect(sent.filter((m) => m.type.startsWith("session.set"))).toEqual([{ type: "session.setPermissionMode", sessionId: ID, mode: "auto" }]);
    expect(sent.some((m) => m.type === "permission.respond")).toBe(false);
    expect(el.querySelector('[data-testid="permission-panel"]')).not.toBeNull();
  } finally {
    restore();
  }
});

const say = (seq: number, part: object) => act(async () => emit({ type: "event", sessionId: ID, seq, part }));

afterEach(() => void delete (Range.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect);

/** Selects the "Alpha beta" paragraph until the floating Quote button shows. The markdown renders late and a re-render drops the selection: select again only then, as each selection change restarts the button's delay. */
const selectUntilQuoteButton = (paragraph: () => Element | null | undefined) =>
  vi.waitFor(() => {
    const p = paragraph()!;
    expect(p?.textContent).toBe("Alpha beta");
    const selection = document.getSelection()!;
    if (selection.anchorNode !== p || selection.isCollapsed) {
      selection.selectAllChildren(p);
      document.dispatchEvent(new Event("selectionchange"));
    }
    const button = document.querySelector<HTMLElement>('[data-testid="quote-button"]');
    expect(button).not.toBeNull();
    return button!;
  }, { timeout: 10_000 });

it("Quote: selecting assistant text and clicking the floating Quote puts it in the prompt box as a blockquote, focused, caret at the end", async () => {
  Range.prototype.getBoundingClientRect = () => new DOMRect(100, 200, 80, 20);
  await say(1, { type: "assistant_text", id: "a1", text: "Alpha beta", streaming: false });
  const button = await selectUntilQuoteButton(() => el.querySelector('[data-testid="assistant-text"] p'));
  button.click(); await settleDom();
  const box = el.querySelector("textarea")!;
  expect(box.value).toBe("> Alpha beta\n\n");
  expect(box.selectionStart).toBe(box.value.length);
  expect(document.activeElement).toBe(box);
});

it("hover Quote on an assistant message quotes the whole message; on a user message it quotes the selection in it, and a selection in another message is ignored", async () => {
  Range.prototype.getBoundingClientRect = () => new DOMRect(100, 200, 80, 20);
  await say(1, { type: "user_text", id: "u1", text: "Gamma delta", images: [] });
  await say(2, { type: "assistant_text", id: "a1", text: "Alpha beta", streaming: false });
  const quote = (row: string) => el.querySelector<HTMLElement>(`[data-testid="${row}"] button[title="Quote"]`)!;
  quote("assistant-text").click(); await settleDom();
  const box = el.querySelector("textarea")!;
  expect(box.value).toBe("> Alpha beta\n\n");
  const bubble = el.querySelector('[data-testid="user-message"] [class*="rounded"]')!;
  const text = [...bubble.querySelectorAll("*"), bubble].flatMap((n) => [...n.childNodes]).find((n) => n.nodeType === 3 && n.textContent!.includes("Gamma delta"))!;
  document.getSelection()!.setBaseAndExtent(text, 6, text, 11);
  quote("user-message").click(); await settleDom();
  expect(box.value).toBe("> Alpha beta\n\n> delta\n\n");
  // A selection in the user message does not narrow the hover Quote of the assistant message.
  quote("assistant-text").click(); await settleDom();
  expect(box.value).toBe("> Alpha beta\n\n> delta\n\n> Alpha beta\n\n");
});

const paletteRows = () => [...document.querySelectorAll('[data-testid="palette"] [role="option"]')].map((o) => o.textContent?.trim() ?? "");

it("an orchestration notice and a keep-warm message show as chips in a coordinator session, and as plain user messages elsewhere; neither is in the Rewind list", async () => {
  const notice = "[claude-ui orchestration notice] Worker a: turn end. Call worker_wait to read the events.";
  const keepWarm = "[claude-ui keep-warm] Keeping the cache warm while work runs. Nothing to do.";
  const send = async () => {
    await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "user_text", id: "n1", text: notice, images: [] } }); await settleDom();
    await emit({ type: "event", sessionId: ID, seq: 2, part: { type: "user_text", id: "u2", text: "hello", images: [] } }); await settleDom();
    await emit({ type: "event", sessionId: ID, seq: 3, part: { type: "user_text", id: "k1", text: keepWarm, images: [] } }); await settleDom();
  };
  await send();
  expect(el.querySelectorAll('[data-testid="orchestration-notice"]')).toHaveLength(0);
  expect(el.querySelectorAll('[data-testid="user-message"]')).toHaveLength(3);
  const coord = { ...session, coordinator: true as const };
  const restore = await remount({ "session.list": { sessions: [coord], projects: ["/p/demo"] }, "session.subscribe": { logEpoch: "e1", session: coord } });
  try {
    await send();
    const chips = el.querySelectorAll('[data-testid="orchestration-notice"]');
    expect(chips).toHaveLength(2);
    expect(chips[0]!.textContent).toContain("Worker a: turn end.");
    expect(chips[1]!.textContent).toContain("Keeping the cache warm while work runs.");
    for (const chip of chips) expect(chip.textContent).not.toContain("[claude-ui");
    expect(el.querySelectorAll('[data-testid="user-message"]')).toHaveLength(1);
    // The Rewind list of the palette has the user's prompt, not the notices.
    await press({ key: "k", code: "KeyK", ctrlKey: true });
    paletteRow("Rewind")!.click(); await settleDom();
    const rewind = paletteRows().join("|");
    expect(rewind).toContain("hello");
    expect(rewind).not.toContain("orchestration notice");
    expect(rewind).not.toContain("keep-warm");
  } finally {
    restore();
  }
});

const gitList = { sessions: [session], projects: ["/p/demo"], worktrees: { "/p/demo": [{ path: "/p/demo", branch: "main", main: true }] } };

const gitStatus = { status: { branch: "main", added: 0, removed: 0 } };
const sidePaneGraph = () => el.querySelector<HTMLElement>('[data-testid="side-panel"] [data-testid="pane-graph"]');
it.each([
  ["the Graph tab is hidden while neither git.status nor a repos list says it is a repository", {}, false],
  [
    "the Graph tab shows when git.status answers; narrow tabs list it too, and a click shows it",
    { "git.status": gitStatus },
    true,
    async () => {
      // Narrow tabs (one more list, outside the side panel).
      expect(el.querySelectorAll('[data-testid="pane-graph"]').length).toBe(2);
      sidePaneGraph()!.click(); await settleDom();
      expect(sideTab()).toBe("graph");
    },
  ],
  ["the Graph tab shows at once for a project with a session.list worktrees entry, before git.status replies", { "session.list": gitList, "git.status": () => new Promise(() => {}) }, true],
  ["git.repos [] hides the Graph tab even when git.status would answer", { "git.repos": { repos: [] }, "git.status": gitStatus }, false],
  ["without a repos array git.status decides", { "git.repos": {}, "git.status": gitStatus }, true],
] as [string, Record<string, unknown>, boolean, (() => Promise<void>)?][])("%s", async (_name, over, shown, after) => {
  const restore = await remount(over);
  try {
    expect(sidePaneGraph() !== null).toBe(shown);
    await after?.();
  } finally {
    restore();
    for (const k of Object.keys(over)) if (k !== "session.list") delete replies[k];
  }
});

it("leaving and coming back to the graph tab keeps the panel mounted", { tags: ["regression"] }, async () => {
  const restore = await remount({ "session.list": gitList, "git.status": { status: { branch: "main", added: 0, removed: 0, refs: "s1" } }, "git.refs": { refs: "s1" }, "git.log": { log: { commits: [], more: false, branches: ["refs/heads/main"], refs: "s1", head: "refs/heads/main" } } });
  try {
    const gitLogs = () => sent.filter((m) => m.type === "git.log").length;
    const before = gitLogs();
    el.querySelector<HTMLElement>('[data-testid="side-panel"] [data-testid="pane-graph"]')!.click(); await settleDom();
    await ((await new Promise((r) => setTimeout(r, 50)))); await settleDom();
    expect(sideTab()).toBe("graph");
    expect(gitLogs() - before).toBe(1);
    await pickSide(/changes/i);
    const panel = el.querySelector('[data-testid="graph-panel"]');
    expect(panel).not.toBeNull();
    expect(panel!.className).toContain("hidden");
    el.querySelector<HTMLElement>('[data-testid="side-panel"] [data-testid="pane-graph"]')!.click(); await settleDom();
    expect(el.querySelector('[data-testid="graph-panel"]')!.className).not.toContain("hidden");
    expect(gitLogs() - before).toBe(1);
  } finally {
    restore();
    delete replies["git.status"];
    delete replies["git.log"];
    delete replies["git.refs"];
  }
});

const api = { path: "/p/demo/api", rel: "api", kind: "nested", branch: "main" };
const web = { path: "/p/demo/web", rel: "web", kind: "nested", branch: "main" };
const reposOf = () => (sent as { type: string; cwd?: string; exact?: boolean; openFiles?: string[]; fresh?: boolean }[]).filter((m) => m.type === "git.repos");

it("a workspace folder that holds repositories shows the Graph tab; the graph reads the first repository with exact", async () => {
  const restore = await remount({ "git.repos": { repos: [api, web] }, "git.status": { status: null }, "git.refs": { refs: "s1" }, "git.log": { log: { commits: [], more: false, branches: ["refs/heads/main"], refs: "s1", head: "refs/heads/main" } } });
  try {
    expect(el.querySelector('[data-testid="side-panel"] [data-testid="pane-graph"]')).not.toBeNull();
    sent.length = 0;
    el.querySelector<HTMLElement>('[data-testid="side-panel"] [data-testid="pane-graph"]')!.click(); await settleDom();
    await ((await new Promise((r) => setTimeout(r, 50)))); await settleDom();
    expect((sent as { type: string; cwd?: string; exact?: boolean }[]).filter((m) => m.type === "git.log")).toMatchObject([{ cwd: "/p/demo/api", exact: true }]);
  } finally {
    restore();
    for (const k of ["git.status", "git.refs", "git.log", "git.repos"]) delete replies[k];
  }
});

it("Changes and Graph show the repository chosen for the project; a pick in either switches both", async () => {
  localStorage.setItem("claude-ui.diffMode", "uncommitted");
  localStorage.setItem("claude-ui.repoChoice", JSON.stringify({ "/p/demo": "web" }));
  const restore = await remount({ "git.repos": { repos: [api, web] }, "git.status": { status: null }, "git.diff": { diff: { prefix: "", base: "b".repeat(40), files: [] } }, "git.refs": { refs: "s1" }, "git.log": { log: { commits: [], more: false, branches: ["refs/heads/main"], refs: "s1", head: "refs/heads/main" } } });
  try {
    const wait = () => act(async () => void (await new Promise((r) => setTimeout(r, 50))));
    const gits = sent as { type: string; cwd?: string; exact?: boolean }[];
    const last = (t: string) => gits.filter((m) => m.type === t).at(-1);
    const selectors = () => [...el.querySelectorAll<HTMLElement>('[data-testid="side-panel"] [data-testid=repo-selector]')];
    const pick = async (trigger: HTMLElement, rel: string) => {
      trigger.click(); await settleDom();
      document.querySelector<HTMLElement>(`[role=treeitem][data-rel="${rel}"]`)!.click(); await settleDom();
      await wait();
    };
    // The Files tree reads one git.diff per repository for its marks while it is shown (a slow start sends them before the switch): only what follows the switch is the Changes read.
    gits.length = 0;
    await pickSide(/changes/i);
    await wait();
    expect(gits.filter((m) => m.type === "git.diff")).toMatchObject([{ cwd: "/p/demo/web", exact: true }]);
    expect(el.querySelector("[data-testid=repo-selector]")!.getAttribute("aria-label")).toBe("Repository: web, branch main");
    gits.length = 0;
    el.querySelector<HTMLElement>('[data-testid="side-panel"] [data-testid="pane-graph"]')!.click(); await settleDom();
    // The graph chunk loads lazily.
    for (let i = 0; i < 40 && !gits.some((m) => m.type === "git.log"); i++) await wait();
    expect(gits.filter((m) => m.type === "git.log").length).toBeGreaterThan(0);
    for (const l of gits.filter((m) => m.type === "git.log")) expect(l).toMatchObject({ cwd: "/p/demo/web", exact: true });
    const graphSel = () => el.querySelector<HTMLElement>("[data-testid=graph-panel] [data-testid=repo-selector]")!;
    expect(graphSel().getAttribute("aria-label")).toBe("Repository: web, branch main");
    await pick(graphSel(), "api");
    expect(last("git.log")).toMatchObject({ cwd: "/p/demo/api", exact: true });
    el.querySelector<HTMLElement>('[data-testid="side-panel"] [data-testid="pane-changes"]')!.click(); await settleDom();
    await wait();
    expect(selectors().some((s) => s.getAttribute("aria-label") === "Repository: api, branch main")).toBe(true);
    expect(last("git.diff")).toMatchObject({ cwd: "/p/demo/api", exact: true });
    const changesSel = selectors().find((s) => !s.closest("[data-testid=graph-panel]"))!;
    await pick(changesSel, "web");
    el.querySelector<HTMLElement>('[data-testid="side-panel"] [data-testid="pane-graph"]')!.click(); await settleDom();
    await wait();
    expect(last("git.log")).toMatchObject({ cwd: "/p/demo/web", exact: true });
  } finally {
    restore();
    localStorage.removeItem("claude-ui.diffMode");
    localStorage.removeItem("claude-ui.repoChoice");
    for (const k of ["git.status", "git.refs", "git.log", "git.repos", "git.diff"]) delete replies[k];
  }
});

it("settings ignoreSubmodules from settings.get and settings_changed reach ChangesPanel", async () => {
  localStorage.setItem("claude-ui.diffMode", "uncommitted");
  const own = { path: "/p/demo", rel: "", kind: "main", branch: "main" };
  const lib = { path: "/p/demo/libs/lib", rel: "libs/lib", kind: "submodule", parent: "/p/demo", branch: "x" };
  const probes = () => (sent as { type: string; cwd?: string; exact?: boolean }[]).filter((m) => m.type === "git.status" && m.cwd === lib.path && m.exact);
  const restore = await remount({
    "settings.get": { settings: { orchestration: {}, git: { ignoreSubmodules: true } } },
    "git.repos": { repos: [own, lib] },
    "git.status": { status: { branch: "main", added: 0, removed: 0, files: 1 } },
    "git.diff": { diff: { prefix: "", base: "b".repeat(40), files: [] } },
  });
  try {
    await pickSide(/changes/i);
    await ((await new Promise((r) => setTimeout(r, 50)))); await settleDom();
    expect(probes()).toEqual([]);
    await settingsChanged({ settings: { orchestration: {}, git: { ignoreSubmodules: false } } }); await settleDom();
    await ((await new Promise((r) => setTimeout(r, 50)))); await settleDom();
    expect(probes().length).toBeGreaterThan(0);
  } finally {
    restore();
    localStorage.removeItem("claude-ui.diffMode");
    for (const k of ["settings.get", "git.status", "git.repos", "git.diff"]) delete replies[k];
  }
});

describe("idle close: holds and background follows", () => {
  const subscribes = () => sent.filter((m) => m.type === "session.subscribe") as { type: string; sessionId: string; background?: boolean }[];
  const other = { ...session, id: "99999999-2222-3333-4444-555555555555", cwd: "/p/other", title: "Other" };
  const closeActive = async () => {
    sent.length = 0;
    el.querySelector<HTMLElement>('[data-testid="tab-close-active"]')!.click(); await settleDom();
    await act(async () => {});
  };

  it("closing the tab of a live session follows it in the background", async () => {
    await closeActive();
    expect(subscribes()).toContainEqual(expect.objectContaining({ sessionId: ID, background: true }));
    expect(sent.some((m) => m.type === "session.unsubscribe")).toBe(false);
  });

  it("closing the tab of a closed session unsubscribes it and drops its view", async () => {
    const restore = await remount({ "session.list": { sessions: [{ ...session, state: "closed" }], projects: ["/p/demo"] } });
    try {
      await closeActive();
      expect(sent).toContainEqual({ type: "session.unsubscribe", sessionId: ID });
      expect(subscribes()).toEqual([]);
    } finally {
      restore();
    }
  });

  it("a closed tab of an error session drops its view; the next list refresh follows it in the background again (GH-305)", { tags: ["regression"] }, async () => {
    const restore = await remount({ "session.list": { sessions: [{ ...session, state: "error", live: false, lastActivity: Date.now() }], projects: ["/p/demo"] } });
    try {
      await closeActive();
      expect(sent).toContainEqual({ type: "session.unsubscribe", sessionId: ID });
      sent.length = 0;
      await sessionsChanged({ type: "sessions.changed" }); await settleDom();
      await act(async () => {});
      expect(subscribes()).toEqual([expect.objectContaining({ sessionId: ID, background: true })]);
    } finally {
      restore();
    }
  });

  it.each([
    ["an error session without a tab is followed in the background after a load, so its unread state and Focus row are known (GH-305)", { live: false as const, lastActivity: Date.now() }, true],
    ["an old error session (last activity over 24 h ago) without a tab is not followed (GH-305)", { lastActivity: Date.now() - 48 * 3_600_000 }, false],
  ])("%s", async (_name, over, followed) => {
    const errored = { ...other, state: "error" as const, ...over };
    const restore = await remount({ "session.list": { sessions: [session, errored], projects: ["/p/demo", "/p/other"] } });
    try {
      const own = subscribes().filter((m) => m.sessionId === errored.id);
      if (followed) expect(own).toContainEqual(expect.objectContaining({ sessionId: errored.id, background: true }));
      else expect(own).toEqual([]);
    } finally {
      sent.length = 0;
      restore();
    }
  });

  it("the list follows sessions without a tab in the background; opening one holds it", async () => {
    const restore = await remount({ "session.list": { sessions: [session, other], projects: ["/p/demo", "/p/other"] } });
    try {
      expect(subscribes()).toContainEqual(expect.objectContaining({ sessionId: other.id, background: true }));
      expect(subscribes().find((m) => m.sessionId === ID)).not.toHaveProperty("background");
      sent.length = 0;
      await (location.hash = `#${other.id}`, window.dispatchEvent(new PopStateEvent("popstate"))); await settleDom();
      await act(async () => {});
      expect(subscribes().find((m) => m.sessionId === other.id)).not.toHaveProperty("background");
    } finally {
      restore();
    }
  });

  it("an idle session that is not live (live: false) without a tab is not followed, after a load or a list change", async () => {
    const stale = { ...other, state: "idle" as const, live: false as const };
    sent.length = 0;
    const restore = await remount({ "session.list": { sessions: [session, stale], projects: ["/p/demo", "/p/other"] } });
    try {
      expect(subscribes().filter((m) => m.sessionId === stale.id)).toEqual([]);
      sent.length = 0;
      await sessionsChanged({ type: "sessions.changed" }); await settleDom();
      await act(async () => {});
      expect(subscribes().filter((m) => m.sessionId === stale.id)).toEqual([]);
    } finally {
      sent.length = 0;
      restore();
    }
  });

  it("a background follow that fails with side_not_ready is not asked again by every list change; it is when its side becomes ready", async () => {
    const running = { ...other, state: "running" as const };
    const sideOff = [{ id: "wsl:X", label: "WSL: X", state: "off" }];
    const subscribeReply = (m: { sessionId: string }) => {
      if (m.sessionId === running.id) throw Object.assign(new Error("side is not running"), { code: "side_not_ready" });
      return { logEpoch: "e1", session };
    };
    sent.length = 0;
    const restore = await remount({ "session.list": { sessions: [session, running], projects: ["/p/demo", "/p/other"], sides: sideOff }, "session.subscribe": subscribeReply });
    const toasts = () => document.querySelectorAll('[data-testid="toast"]').length;
    try {
      for (let i = 0; i < 3; i++) {
        await sessionsChanged({ type: "sessions.changed" }); await settleDom();
        await act(async () => {});
      }
      expect(subscribes().filter((m) => m.sessionId === running.id)).toHaveLength(1);
      expect(toasts()).toBeLessThanOrEqual(1);
      replies["session.list"] = { sessions: [session, running], projects: ["/p/demo", "/p/other"], sides: [{ ...sideOff[0], state: "ready" }] };
      await sessionsChanged({ type: "sessions.changed" }); await settleDom();
      await act(async () => {});
      expect(subscribes().filter((m) => m.sessionId === running.id)).toHaveLength(2);
      // A Side that attached again names what to subscribe again (GH-1342).
      const shownBefore = subscribes().filter((m) => m.sessionId === session.id).length;
      await sessionsChanged({ type: "sessions.changed", resubscribe: [session.id] }); await settleDom();
      await act(async () => {});
      expect(subscribes().filter((m) => m.sessionId === session.id)).toHaveLength(shownBefore + 1);
    } finally {
      sent.length = 0;
      restore();
    }
  });

  it("reconnect (GH-760): background resubscribes and repos wait until the list replied and the shown session resubscribed", { tags: ["regression"] }, async () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ ...other, id: `${String(i).padStart(8, "0")}-2222-3333-4444-555555555555`, cwd: "/p/other", state: "running" as const }));
    sent.length = 0;
    const restore = await remount({ "session.list": { sessions: [session, ...many], projects: ["/p/demo", "/p/other"] } });
    try {
      expect(new Set(subscribes().map((m) => m.sessionId)).size).toBe(7);
      sent.length = 0;
      let listReply!: () => void;
      let shownReply!: () => void;
      const listDone = new Promise<void>((r) => (listReply = r));
      const shownDone = new Promise<void>((r) => (shownReply = r));
      const listed = { sessions: [session, ...many], projects: ["/p/demo", "/p/other"] };
      replies["session.list"] = async () => (await listDone, listed);
      replies["session.subscribe"] = async (m: { sessionId: string }) => (m.sessionId === ID && (await shownDone), { logEpoch: "e1", session });
      await reconnect(); await settleDom();
      await act(async () => {});
      // Nothing but the shown session, while neither reply is in.
      expect(subscribes().map((m) => (m as { sessionId?: string }).sessionId)).toEqual([ID]);
      await listReply(); await settleDom();
      await act(async () => {});
      expect(subscribes()).toHaveLength(1);
      expect(sent.filter((m) => m.type === "git.repos")).toEqual([]);
      await shownReply(); await settleDom();
      await act(async () => {});
      await act(async () => {});
      expect(new Set(subscribes().map((m) => (m as { sessionId?: string }).sessionId)).size).toBe(7);
    } finally {
      restoreSubscribe();
      replies["session.list"] = { sessions: [session], projects: ["/p/demo"] };
      sent.length = 0;
      restore();
    }
  });

  it("a background view of a session that is no longer live is dropped at a reconnect; the list follows it again once it runs", async () => {
    const restore = await remount({ "session.list": { sessions: [session, { ...other, state: "running" as const }], projects: ["/p/demo", "/p/other"] } });
    try {
      expect(subscribes().filter((m) => m.sessionId === other.id)).toHaveLength(1);
      replies["session.list"] = { sessions: [session, { ...other, state: "idle" as const, live: false as const }], projects: ["/p/demo", "/p/other"] };
      await sessionsChanged({ type: "sessions.changed" }); await settleDom();
      await act(async () => {});
      sent.length = 0;
      await reconnect(); await settleDom();
      await act(async () => {});
      expect(subscribes().filter((m) => m.sessionId === other.id)).toEqual([]);
      replies["session.list"] = { sessions: [session, { ...other, state: "running" as const }], projects: ["/p/demo", "/p/other"] };
      await sessionsChanged({ type: "sessions.changed" }); await settleDom();
      await act(async () => {});
      expect(subscribes().filter((m) => m.sessionId === other.id)).toHaveLength(1);
    } finally {
      sent.length = 0;
      restore();
    }
  });

  it("reconnect: a background view of an idle not-live session is kept when it is unread, so its marker survives", async () => {
    sent.length = 0;
    const restore = await remount({ "session.list": { sessions: [session, { ...other, state: "running" as const }], projects: ["/p/demo", "/p/other"] } });
    try {
      expect(subscribes().filter((m) => m.sessionId === other.id)).toHaveLength(1);
      // The turn ends while the session is in the background (attention it has not seen), and its CLI closes: idle, not live.
      replies["session.list"] = { sessions: [session, { ...other, state: "idle" as const, live: false as const }], projects: ["/p/demo", "/p/other"] };
      await emit({ type: "event", sessionId: other.id, seq: 1, part: { type: "session_state", id: "session_state", state: "running" } }); await settleDom();
      await emit({ type: "event", sessionId: other.id, seq: 2, part: { type: "session_state", id: "session_state", state: "idle" } }); await settleDom();
      await act(async () => {});
      sent.length = 0;
      await reconnect(); await settleDom();
      await act(async () => {});
      expect(subscribes().filter((m) => m.sessionId === other.id)).toEqual([expect.objectContaining({ background: true })]);
    } finally {
      sent.length = 0;
      restore();
    }
  });
});

it("a daemon that rejects this browser shows the pairing form in place of the session", async () => {
  await setStatus("unauthorized"); await settleDom();
  // The pairing form is a lazy chunk (GH-775).
  await vi.waitFor(() => expect(el.querySelector('[data-testid="pairing-needed"]')).not.toBeNull(), { timeout: 10_000 });
  expect(el.querySelector('[data-testid="pairing-needed"]')!.textContent).toContain("it is not paired");
  expect(el.querySelector('[data-testid="pairing-input"]')).not.toBeNull();
  await setStatus("connected"); await settleDom();
  expect(el.querySelector('[data-testid="pairing-needed"]')).toBeNull();
});

it("unpairing clears the prompt drafts, the saved editor tabs and the editor drafts of this browser (GH-366)", async () => {
  localStorage.setItem("claude-ui.draft." + ID, "unsent");
  localStorage.setItem("claude-ui.drafts", JSON.stringify({ [ID]: 1 }));
  localStorage.setItem("claude-ui.editorTabs", JSON.stringify({ v: 1, tabs: [{ path: "/p/a.ts" }], recent: [] }));
  sessionStorage.setItem("claude-ui.editorDrafts", JSON.stringify({ "/p/a.ts": { draft: "d", mtime: 1 } }));
  await setStatus("unauthorized"); await settleDom();
  expect(localStorage.getItem("claude-ui.draft." + ID)).toBeNull();
  expect(localStorage.getItem("claude-ui.editorTabs")).toBeNull();
  expect(sessionStorage.getItem("claude-ui.editorDrafts")).toBeNull();
  // A later pagehide must not write the cleared keys back.
  window.dispatchEvent(new Event("pagehide"));
  expect(localStorage.getItem("claude-ui.editorTabs")).toBeNull();
  expect(sessionStorage.getItem("claude-ui.editorDrafts")).toBeNull();
});

describe("key promoter (GH-234)", () => {
  const mouseClick = (sel: string) =>
    act(async () => {
      const b = el.querySelector(sel)!;
      b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
      b.dispatchEvent(new PointerEvent("click", { bubbles: true, pointerType: "mouse", detail: 1 }));
    });
  const tipToast = () => document.querySelector<HTMLElement>('[data-testid="toast"]');
  const gone = () => act(async () => void (await new Promise((r) => setTimeout(r, 320))));

  it("a 2nd mouse click on New session shows its key; after Ctrl+Shift+S the tips for it end", async () => {
    await mouseClick('[data-testid="tab-new"]');
    await mouseClick('[data-testid="tab-new"]');
    expect(tipToast()?.textContent).toContain("New session: Ctrl+Shift+S");
    document.querySelector<HTMLElement>('[data-testid="toast"] [aria-label="Dismiss"]')!.click(); await settleDom();
    await gone();
    await press({ key: "S", code: "KeyS", ctrlKey: true, shiftKey: true });
    for (let i = 0; i < 3; i++) await mouseClick('[data-testid="tab-new"]');
    expect(tipToast()?.textContent ?? "").not.toContain("New session:");
  });

  it("the prefix key and a command key end the tips of that command (Alt+A, c: New session)", async () => {
    await press({ key: "a", code: "KeyA", altKey: true });
    await press({ key: "c", code: "KeyC" });
    for (let i = 0; i < 3; i++) await mouseClick('[data-testid="tab-new"]');
    expect(tipToast()?.textContent ?? "").not.toContain("New session:");
  });

  it("Assign a shortcut… opens Keyboard shortcuts recording that command", async () => {
    const target = el.querySelector('[data-testid="focus-tab"] button') ? '[data-testid="focus-tab"] button' : '[data-testid="focus-row-sidebar"]';
    await mouseClick(target);
    await mouseClick(target);
    expect(tipToast()?.textContent).toContain("Open Focus has no shortcut.");
    const assign = [...document.querySelectorAll<HTMLElement>('[data-testid="toast"] button')].find((b) => b.textContent?.trim() === "Assign a shortcut…")!;
    assign.click(); await settleDom();
    expect(document.querySelector('[data-testid="shortcuts-dialog"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="shortcut-row-focus.open"] [data-testid="shortcut-recording"]')).not.toBeNull();
  });

  it("Reset shortcut tips from the palette turns the tips on again and forgets what was learned", async () => {
    localStorage.setItem("claude-ui.key-tips", JSON.stringify({ v: 1, off: true, counts: { "session.new": 5 }, learned: ["session.new"] }));
    await press({ key: "k", code: "KeyK", ctrlKey: true });
    const input = document.querySelector<HTMLInputElement>('[data-testid="palette-input"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Reset shortcut tips");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    document.querySelector<HTMLElement>('[data-id="tips.reset"]')!.click(); await settleDom();
    expect(tipToast()?.textContent).toContain("Shortcut tips reset.");
    document.querySelector<HTMLElement>('[data-testid="toast"] [aria-label="Dismiss"]')!.click(); await settleDom();
    await gone();
    // The tips are on again and the command is not learned: the 2nd mouse click shows its key.
    await mouseClick('[data-testid="tab-new"]');
    await mouseClick('[data-testid="tab-new"]');
    expect(tipToast()?.textContent).toContain("New session: Ctrl+Shift+S");
  });
});

describe("GH-359 tab menu commands", () => {
  const S2 = "22222222-2222-3333-4444-555555555555";
  const S3 = "33333333-2222-3333-4444-555555555555";
  const sessions = [session, { ...session, id: S2, title: "Second" }, { ...session, id: S3, title: "Third" }];
  const menu = async (id: string) => {
    el.querySelector(`[data-tab-id="${id}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
    return (label: string) => act(async () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.trim() === label)!.click());
  };
  async function remount() {
    root.unmount(); await settleDom();
    replies["session.list"] = { sessions, projects: ["/p/demo"] };
    localStorage.setItem("claude-ui.tabs", JSON.stringify([ID, S2, S3]));
    location.hash = `#${S2}`;
    root = createRoot(el);
    root.render(App, {}); await settleDom();
    await act(async () => {});
  }
  afterEach(() => void (replies["session.list"] = { sessions: [session], projects: ["/p/demo"] }));

  

  

  it("Pin tab pins it first in the strip; Close all keeps pinned tabs; the pin survives a reload; Close tab drops it", async () => {
    await remount();
    const click = await menu(S3);
    await click("Pin tab");
    expect(tabIds()).toEqual([S3, ID, S2]);
    expect(JSON.parse(localStorage.getItem("claude-ui.pinned-tabs")!)).toEqual([S3]);
    const all = await menu(S2);
    await all("Close all");
    expect(tabIds()).toEqual([S3]);
    expect(toast()?.textContent).toContain("Closed 2 tabs");
    await rerender();
    expect(tabIds()).toEqual([S3]);
    expect(el.querySelector<HTMLElement>(`[data-tab-id="${S3}"]`)!.dataset.pinned).toBe("true");
    const close = await menu(S3);
    await close("Close tab");
    await act(async () => {});
    expect(JSON.parse(localStorage.getItem("claude-ui.pinned-tabs")!)).toEqual([]);
  });

  it("Copy session ID writes the id to the clipboard and toasts; without a clipboard the toast says why", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const click = await menu(ID);
    await click("Copy session ID");
    expect(writeText).toHaveBeenCalledWith(ID);
    expect(collapse(toast()?.textContent)).toBe("Copied session ID");
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    const again = await menu(ID);
    await again("Copy session ID");
    expect(toast()?.textContent).toContain("Copy failed");
  });
});

describe("GH-358 sidebar menus", () => {
  const DAY = 86_400_000;
  const W1 = "aaaaaaaa-2222-3333-4444-555555555555";
  const W2 = "bbbbbbbb-2222-3333-4444-555555555555";
  const O1 = "cccccccc-2222-3333-4444-555555555555";
  const O2 = "dddddddd-2222-3333-4444-555555555555";
  const main = { path: "/p/demo", branch: "main", main: true };
  const managed = "/p/demo/.claude/worktrees/x";
  const rowOf = (id: string) => el.querySelector(`[data-session-id="${id}"]`)!;
  const tid = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
  const click = (id: string) => act(async () => tid(id).click());
  const flush = () => act(async () => {});
  const coord = { ...session, coordinator: true as const };
  const worker = (id: string, name: string, o: Partial<SessionListItem> = {}): SessionListItem => ({ ...session, id, title: name, workerName: name, coordinatorId: ID, lastActivity: Date.now() - DAY, ...o });
  const saved = { list: replies["session.list"] };
  afterEach(() => {
    replies["session.list"] = saved.list;
    delete replies["worker.close"];
    delete replies["worker.remove"];
    delete replies["worktree.status"];
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
  });
  const mount = async (sessions: SessionListItem[], worktrees: Record<string, unknown[]> = {}) => {
    replies["session.list"] = { sessions, projects: ["/p/demo"], worktrees };
    localStorage.setItem("claude-ui.expandedWorkers", JSON.stringify([`coordinator:${ID}`]));
    await rerender();
  };
  const bodies = (type: string, from: number) => sent.slice(from).filter((m) => m.type === type);

  it("Copy session ID from the sidebar writes the clipboard and toasts; Close tab from the sidebar menu closes the tab and the session stays listed", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await ctx(rowOf(ID));
    await click("action-copy-id");
    expect(writeText).toHaveBeenCalledWith(ID);
    expect(collapse(toast()?.textContent)).toBe("Copied session ID");
    await ctx(rowOf(ID));
    expect(tid("action-close-tab")).not.toBeNull();
    await click("action-close-tab");
    expect(el.querySelector(`[data-tab-id="${ID}"]`)).toBeNull();
    expect(rowOf(ID)).not.toBeNull();
    await ctx(rowOf(ID));
    expect(document.querySelector('[data-testid="action-close-tab"]')).toBeNull();
  });

  it("Close finished workers sends one worker.close per idle worker, no dialog, then toasts", async () => {
    await mount([coord, worker(W1, "one"), worker(W2, "two", { live: false })]);
    const from = sent.length;
    await ctx(el.querySelector('[data-testid="worker-group-toggle"]')!);
    await click("workers-menu-close-finished");
    expect(bodies("worker.close", from)).toEqual([{ type: "worker.close", sessionId: W1 }]);
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(collapse(toast()?.textContent)).toBe("Closed 1 worker");
  });

  it("Remove closed workers confirms with the count and names, then one worker.remove each; a failure shows '1 of 2 …'", async () => {
    await mount([coord, worker(W1, "one", { live: false }), worker(W2, "two", { live: false })]);
    replies["worker.remove"] = (m: { sessionId: string }) => (m.sessionId === W2 ? Promise.reject(new Error("The worker is running or waiting for input: close it first")) : {});
    const from = sent.length;
    await ctx(rowOf(ID));
    await click("action-remove-closed");
    const dialog = tid("remove-workers-dialog");
    expect(dialog.textContent).toContain("Remove 2 closed workers?");
    expect(dialog.textContent).toContain("one, two");
    expect(bodies("worker.remove", from)).toEqual([]);
    await click("remove-workers-confirm");
    await flush();
    expect(bodies("worker.remove", from).map((m) => (m as unknown as { sessionId: string }).sessionId).sort()).toEqual([W1, W2]);
    expect(el.textContent).toContain("1 of 2 workers removed: The worker is running or waiting for input: close it first");
  });

  it("Close worker from the row sends worker.close", async () => {
    await mount([coord, worker(W1, "one")]);
    const from = sent.length;
    await ctx(rowOf(W1));
    await click("action-close-worker");
    expect(bodies("worker.close", from)).toEqual([{ type: "worker.close", sessionId: W1 }]);
  });

  it("Remove worker asks first and sends worker.remove; the worktree option is absent for a worker in a plain folder", async () => {
    await mount([coord, worker(W1, "one", { live: false })]);
    const from = sent.length;
    await ctx(rowOf(W1));
    await click("action-remove-worker");
    expect(tid("remove-worker-dialog").textContent).toContain("Remove worker one?");
    expect(document.querySelector('[data-testid="remove-worker-worktree"]')).toBeNull();
    await click("remove-worker-confirm");
    await flush();
    expect(bodies("worker.remove", from)).toEqual([{ type: "worker.remove", sessionId: W1 }]);
    expect(bodies("worktree.remove", from)).toEqual([]);
    expect(collapse(toast()?.textContent)).toBe("Removed worker one");
  });

  it("Remove worker with 'Also remove worktree' ticked fetches the worktree status on open, then removes the worker and the worktree", async () => {
    replies["worktree.status"] = { uncommitted: 1, commits: 0, ahead: 0, safety: "has_work", branch: "worktree-x" };
    await mount([coord, worker(W1, "one", { live: false, cwd: managed }), { ...session, id: O1, title: "Other", cwd: managed }], { "/p/demo": [main, { path: managed, branch: "worktree-x", main: false }] });
    const from = sent.length;
    await ctx(rowOf(W1));
    await click("action-remove-worker");
    await flush();
    expect(bodies("worktree.status", from)).toEqual([{ type: "worktree.status", cwd: "/p/demo", path: managed }]);
    expect(tid("remove-worker-worktree").textContent ?? "").toBe("");
    expect(tid("remove-worker-dialog").textContent).toContain("Also remove worktree worktree-x");
    expect(tid("remove-worker-worktree-text").textContent).toContain("1 uncommitted file");
    expect(tid("remove-worker-worktree-text").textContent).toContain("1 other session there; their transcripts stay.");
    tid("remove-worker-worktree").click(); await settleDom();
    await click("remove-worker-confirm");
    await flush();
    expect(bodies("worker.remove", from)).toEqual([{ type: "worker.remove", sessionId: W1 }]);
    // The shown status goes along: the daemon refuses (stale) when there is more work by now.
    expect(bodies("worktree.remove", from)).toEqual([{ type: "worktree.remove", cwd: "/p/demo", path: managed, expectSafe: false, expect: { uncommitted: 1, ahead: 0 } }]);
  });

  it("unticked, Remove worker leaves the worktree alone", async () => {
    replies["worktree.status"] = { uncommitted: 0, commits: 0, branch: "worktree-x" };
    await mount([coord, worker(W1, "one", { live: false, cwd: managed })], { "/p/demo": [main, { path: managed, branch: "worktree-x", main: false }] });
    const from = sent.length;
    await ctx(rowOf(W1));
    await click("action-remove-worker");
    await flush();
    await click("remove-worker-confirm");
    await flush();
    expect(bodies("worker.remove", from)).toHaveLength(1);
    expect(bodies("worktree.remove", from)).toEqual([]);
  });

  it("Archive idle sessions confirms with the count, archives each at once, and a failure refreshes with the error; the rows leave the list at once and a toast says so", async () => {
    const old = (id: string, title: string, days: number): SessionListItem => ({ ...session, id, title, lastActivity: Date.now() - days * DAY });
    await mount([old(O1, "Old one", 40), old(O2, "Old two", 20), { ...session, lastActivity: Date.now() }]);
    replies["session.archive"] = (m: { sessionId: string }) => (m.sessionId === O2 ? Promise.reject(new Error("no transcript")) : {});
    const from = sent.length;
    await ctx(el.querySelector('[data-testid="group-toggle"]')!);
    expect(collapse(tid("group-menu-archive-7").textContent)).toBe("7 days (2)…");
    await click("group-menu-archive-7");
    expect(tid("archive-idle-dialog").textContent).toContain("Archive 2 sessions?");
    expect(tid("archive-idle-dialog").textContent).toContain("idle for more than 7 days");
    expect(bodies("session.archive", from)).toEqual([]);
    await click("archive-idle-confirm");
    await flush();
    expect(bodies("session.archive", from).map((m) => (m as unknown as { sessionId: string; archived: boolean }).archived)).toEqual([true, true]);
    expect(el.textContent).toContain("1 of 2 sessions archived: no transcript");
    delete replies["session.archive"];
    // Success: the rows leave the list at once.
    await mount([old(O1, "Old one", 40), { ...session, lastActivity: Date.now() }]);
    await ctx(el.querySelector('[data-testid="group-toggle"]')!);
    await click("group-menu-archive-30");
    await click("archive-idle-confirm");
    await flush();
    expect(rowOf(O1)).toBeNull();
    expect(collapse(toast()?.textContent)).toBe("Archived 1 session");
  });

  it("Rename from the row context menu opens the title editor with the title selected and keeps it: Enter saves, Escape cancels", async () => {
    const input = () => el.querySelector<HTMLInputElement>('[data-testid="rename-input"]');
    await ctx(rowOf(ID));
    await click("action-rename");
    await new Promise((r) => setTimeout(r, 400));
    await flush();
    expect(input()).not.toBeNull();
    expect(document.activeElement).toBe(input());
    expect(input()!.selectionStart).toBe(0);
    expect(input()!.selectionEnd).toBe(input()!.value.length);
    const from = sent.length;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input()!, "Renamed");
      input()!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    input()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await settleDom();
    expect(bodies("session.rename", from)).toEqual([{ type: "session.rename", sessionId: ID, title: "Renamed" }]);
    await ctx(rowOf(ID));
    await click("action-rename");
    await new Promise((r) => setTimeout(r, 400));
    await flush();
    expect(input()).not.toBeNull();
    input()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settleDom();
    expect(input()).toBeNull();
  });

  it("Rename from the row context menu survives the closing menu taking the focus back", async () => {
    await ctx(rowOf(ID));
    await click("action-rename");
    const input = () => el.querySelector<HTMLInputElement>('[data-testid="rename-input"]');
    // The menu's focus return, as a real browser does it while the popup fades out.
    input()!.blur(); await settleDom();
    await new Promise((r) => setTimeout(r, 50));
    await flush();
    expect(input()).not.toBeNull();
    expect(document.activeElement).toBe(input());
    // A blur after the grace period still ends the edit.
    await new Promise((r) => setTimeout(r, 600));
    input()!.blur(); await settleDom();
    expect(input()).toBeNull();
  });
});

describe("GH-356 split view", () => {
  const S2 = "22222222-2222-3333-4444-555555555555";
  const S3 = "33333333-2222-3333-4444-555555555555";
  const sessions = [session, { ...session, id: S2, title: "Second", cwd: "/p/other" }, { ...session, id: S3, title: "Third" }];
  const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetParent")!;
  const splits = () => [...el.querySelectorAll<HTMLElement>('[data-testid="split"]')];
  const activeSplit = () => el.querySelector<HTMLElement>('[data-testid="split"][data-active]');
  const labels = () => splits().sort((a, b) => +a.style.order - +b.style.order).map((s) => s.getAttribute("aria-label"));
  const menu = async (id: string) => {
    el.querySelector(`[data-tab-id="${id}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
    return (label: string) => act(async () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.trim() === label)!.click());
  };
  async function remount(hash = S2, tabs = [ID, S2, S3]) {
    root.unmount(); await settleDom();
    replies["session.list"] = { sessions, projects: ["/p/demo", "/p/other"] };
    replies["session.subscribe"] = (m: { sessionId: string }) => ({ logEpoch: "e1", session: sessions.find((s) => s.id === m.sessionId) ?? session });
    localStorage.setItem("claude-ui.tabs", JSON.stringify(tabs));
    location.hash = `#${hash}`;
    root = createRoot(el);
    root.render(App, {}); await settleDom();
    await act(async () => {});
  }
  const splitRight = async (id = S2) => (await menu(id))("Split right");
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, "offsetParent", { configurable: true, get(this: HTMLElement) { return this.closest('[style*="display: none"]') ? null : document.body; } });
  });
  afterEach(() => {
    Object.defineProperty(HTMLElement.prototype, "offsetParent", offsetParent);
    replies["session.list"] = { sessions: [session], projects: ["/p/demo"] };
    replies["session.subscribe"] = { logEpoch: "e1", session };
    sent.length = 0;
  });

  // GH-398: a session and one of its panes.
  const PLAN = `plan:${ID}`;
  const TERM = `terminal:${ID}`;
  const FILES = `files:${ID}`;
  const GRAPH = `graph:${ID}`;
  const MAIN = (...main: string[]) => localStorage.setItem("claude-ui.layout", JSON.stringify({ side: "right", areas: { side: ["changes"], bottom: [], main } }));
  const paletteItems = async () => {
    await press({ key: "k", code: "KeyK", ctrlKey: true });
    return [...document.querySelectorAll<HTMLElement>('[data-testid="palette"] [role="option"]')];
  };
  const overlay = () => el.querySelector<HTMLElement>('[data-testid="split-drop"]');

  it("GH-398 Split right on a Plan tab shows the session and its plan side by side; the plan split is active and the side panel shows its owner", async () => {
    MAIN("plan", "files", "terminal", "graph");
    await remount(ID, [ID, S2, PLAN]);
    await (await menu(PLAN))("Split right");
    expect(labels()).toEqual(["Demo, split 1 of 2", "Plan · Demo, split 2 of 2, active"]);
    expect(el.querySelector(`[data-testid="split"][data-pane-tab-body="${PLAN}"]`)).not.toBeNull();
    expect(location.hash).toBe(`#${encodeURIComponent(PLAN)}`);
    expect(el.querySelector(`[data-tab-id="${ID}"] [data-testid="tab-split-mark"]`)).not.toBeNull();
  });

  it("GH-398 activating a Terminal tab while split with Plan replaces the Plan split, the session stays", async () => {
    MAIN("plan", "files", "terminal", "graph");
    await remount(ID, [ID, S2, PLAN, TERM]);
    await (await menu(PLAN))("Split right");
    el.querySelector<HTMLElement>(`[data-tab-id="${TERM}"] [role="tab"]`)!.click(); await settleDom();
    expect(labels()).toEqual(["Demo, split 1 of 2", "Terminal · demo, split 2 of 2, active"]);
    // The session split active: the pane still never replaces the only session.
    splits()[0]!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); await settleDom();
    el.querySelector<HTMLElement>(`[data-tab-id="${PLAN}"] [role="tab"]`)!.click(); await settleDom();
    expect(labels()).toEqual(["Demo, split 1 of 2", "Plan · Demo, split 2 of 2, active"]);
  });

  it("GH-398 the Git graph tab menu has Split right / down disabled with the reason; activating it shows it alone", async () => {
    MAIN("plan", "files", "terminal", "graph");
    await remount(ID, [ID, S2, GRAPH]);
    await (await menu(S2))("Split right");
    await menu(GRAPH);
    for (const l of ["Split right", "Split down", "Git graph needs the whole area"]) expect([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.trim() === l)!.hasAttribute("data-disabled")).toBe(true);
    expect(collapse(document.querySelector('[data-testid="tab-menu-splitNote"]')!.textContent)).toBe("Git graph needs the whole area");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settleDom();
    el.querySelector<HTMLElement>(`[data-tab-id="${GRAPH}"] [role="tab"]`)!.click(); await settleDom();
    expect(splits()).toHaveLength(0);
  });

  it("GH-398 dragging Git graph over the session area shows the refusal and the drop does nothing", async () => {
    MAIN("plan", "files", "terminal", "graph");
    await remount(ID, [ID, S2, GRAPH]);
    await drag(area(), "dragover", 880, 300, GRAPH);
    expect(overlay()?.dataset.refused).toBe("whole");
    expect(collapse(overlay()!.textContent)).toBe("Git graph needs the whole area");
    await drag(area(), "drop", 880, 300, GRAPH);
    expect(splits()).toHaveLength(0);
    expect(location.hash).toBe(`#${ID}`);
  });

  it("GH-398 dropping a pane on the centre of the only session's split is refused; dropping it at an edge splits", async () => {
    MAIN("plan", "files", "terminal", "graph");
    localStorage.setItem("claude-ui.split", JSON.stringify({ dir: "row", ids: [ID, PLAN], at: 1, ratio: 0.5 }));
    await remount(PLAN, [ID, PLAN, FILES]);
    for (const sp of splits()) sp.getBoundingClientRect = () => ({ left: sp.style.order === "0" ? 0 : 450, top: 0, width: 450, height: 600, right: sp.style.order === "0" ? 450 : 900, bottom: 600, x: 0, y: 0, toJSON() {} });
    await drag(area(), "dragover", 380, 300, FILES);
    expect(overlay()?.dataset.refused).toBe("session");
    expect(collapse(overlay()!.textContent)).toBe("A split needs a session");
    await drag(area(), "dragover", 880, 300, FILES);
    expect(overlay()?.dataset.refused).toBeUndefined();
    await drag(area(), "drop", 880, 300, FILES);
    expect(labels()).toContain("Files · demo, split 2 of 2, active");
  });

  it("GH-398 Focus prompt from a pane split focuses the session split's prompt and makes it active", async () => {
    MAIN("plan", "files", "terminal", "graph");
    localStorage.setItem("claude-ui.split", JSON.stringify({ dir: "row", ids: [S2, PLAN], at: 1, ratio: 0.5 }));
    await remount(PLAN, [ID, S2, PLAN]);
    const o = (await paletteItems()).find((x) => x.textContent?.trim().startsWith("Focus prompt"))!;
    o.click(); await settleDom();
    await vi.waitFor(() => expect(document.activeElement).toBe(el.querySelector(`#split-${S2} textarea[aria-label="Prompt"]`)));
    expect(el.querySelector(`#split-${S2}`)!.hasAttribute("data-active")).toBe(true);
  });

  it("GH-398 palette session commands follow the owner only while its session is in the split", async () => {
    MAIN("plan", "files", "terminal", "graph");
    localStorage.setItem("claude-ui.split", JSON.stringify({ dir: "row", ids: [S2, PLAN], at: 1, ratio: 0.5 }));
    await remount(PLAN, [ID, S2, PLAN]);
    const names = async () => (await paletteItems()).map((x) => x.textContent?.trim() ?? "");
    const without = await names();
    expect(without.some((n) => n.startsWith("Focus prompt"))).toBe(true);
    expect(without.some((n) => n.startsWith("Change permission mode"))).toBe(false);
    await press({ key: "Escape" });
    localStorage.setItem("claude-ui.split", JSON.stringify({ dir: "row", ids: [ID, PLAN], at: 1, ratio: 0.5 }));
    await remount(PLAN, [ID, S2, PLAN]);
    expect((await names()).some((n) => n.startsWith("Change permission mode"))).toBe(true);
  });

  it("GH-378 the session in the other split pane gets its shown record (list lastActivity) too", async () => {
    localStorage.setItem("claude-ui.shown-activity", "{}");
    await remount(ID);
    await splitRight(S2);
    window.dispatchEvent(new Event("focus")); await settleDom();
    // ID is on screen but not active; its session's lastActivity moves.
    replies["session.list"] = { sessions: [{ ...sessions[0]!, lastActivity: 500 }, ...sessions.slice(1)], projects: ["/p/demo", "/p/other"] };
    await sessionsChanged({}); await settleDom();
    await act(async () => {});
    expect(JSON.parse(localStorage.getItem("claude-ui.shown-activity")!)[ID]).toBe(500);
    localStorage.removeItem("claude-ui.shown-activity");
  });

  it("GH-378 Clean up tabs keeps the tab shown in the other split like the active tab", async () => {
    localStorage.setItem("claude-ui.shown-activity", JSON.stringify({ [ID]: 1e15, [S2]: 1e15, [S3]: 1e15 }));
    await remount(ID);
    await splitRight(S2);
    await (await menu(S3))("Clean up tabs");
    document.querySelector<HTMLElement>('[data-testid="tab-cleanup-idle"]')!.click(); await settleDom();
    expect(tabIds()).toEqual([ID, S2]);
    expect(labels()).toHaveLength(2);
    localStorage.removeItem("claude-ui.shown-activity");
  });

  it("Split right from the tab menu shows both sessions side by side, focuses the new split's prompt and puts it in the hash", async () => {
    await remount(ID);
    expect(splits()).toHaveLength(0);
    await splitRight(S2);
    expect(labels()).toEqual(["Demo, split 1 of 2", "Second, split 2 of 2, active"]);
    expect(el.querySelector('[data-testid="session-area"]')!.getAttribute("data-split")).toBe("row");
    expect(activeSplit()).toBe(splits()[1]);
    expect(location.hash).toBe(`#${S2}`);
    await vi.waitFor(() => expect(document.activeElement).toBe(activeSplit()!.querySelector('textarea[aria-label="Prompt"]')));
    expect(splits().map((s) => s.style.order)).toEqual(["0", "2"]);
  });

  it("the tab shown in the other split is marked with an icon and text, not by color; clicking the other split makes it active: hash, side panel and tab follow", async () => {
    await remount(ID);
    await splitRight(S2);
    const mark = el.querySelector(`[data-tab-id="${ID}"] [data-testid="tab-split-mark"]`);
    expect(mark).not.toBeNull();
    expect(el.querySelector(`[data-tab-id="${ID}"] [role="tab"]`)!.getAttribute("aria-label")).toContain("shown in split 1");
    expect(el.querySelector(`[data-tab-id="${S2}"] [data-testid="tab-split-mark"]`)).toBeNull();
    splits()[0]!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); await settleDom();
    expect(activeSplit()).toBe(splits()[0]);
    expect(location.hash).toBe(`#${ID}`);
    expect(el.querySelector(`[data-tab-id="${ID}"]`)!.getAttribute("data-active")).not.toBeNull();
    expect(labels()).toEqual(["Demo, split 1 of 2, active", "Second, split 2 of 2"]);
  });

  it("Split down stacks the sessions with a horizontal resizer", async () => {
    await remount(ID);
    await (await menu(S2))("Split down");
    expect(el.querySelector('[data-testid="session-area"]')!.getAttribute("data-split")).toBe("col");
    expect(el.querySelector('[data-testid="split-resizer"]')!.getAttribute("aria-orientation")).toBe("horizontal");
  });

  it("Esc stops only the active split's turn", async () => {
    await remount(ID);
    await splitRight(S2);
    for (const [i, id] of [ID, S2].entries()) { await emit({ type: "event", sessionId: id, seq: 1 + i, part: { type: "session_state", id: "session_state", state: "running" } }); await settleDom(); }
    sent.length = 0;
    await press({ key: "Escape" });
    const stops = sent.filter((m) => m.type === "session.interrupt") as unknown as { sessionId: string }[];
    expect(stops.map((m) => m.sessionId)).toEqual([S2]);
  });

  it("Esc stops only the shown tab's turn, not a running tab hidden behind it", { tags: ["regression"] }, async () => {
    await remount(S2);
    // Hidden tabs mount a frame later and stay mounted (display: none).
    await act(async () => void (await new Promise((r) => requestAnimationFrame(r))));
    expect(el.querySelector(`[data-session-id="${ID}"]`)).not.toBeNull();
    for (const [i, id] of [ID, S2].entries()) { await emit({ type: "event", sessionId: id, seq: 1 + i, part: { type: "session_state", id: "session_state", state: "running" } }); await settleDom(); }
    sent.length = 0;
    await press({ key: "Escape" });
    const stops = sent.filter((m) => m.type === "session.interrupt") as unknown as { sessionId: string }[];
    expect(stops.map((m) => m.sessionId)).toEqual([S2]);
  });

  it("Focus next split (Ctrl+Alt+ArrowUp) and the prefix key o move the focus between the splits' prompts", async () => {
    await remount(ID);
    await splitRight(S2);
    const focusIn = (i: number) => vi.waitFor(() => expect(document.activeElement).toBe(splits()[i]!.querySelector('textarea[aria-label="Prompt"]')));
    await press({ key: "ArrowUp", code: "ArrowUp", ctrlKey: true, altKey: true });
    await focusIn(0);
    expect(activeSplit()).toBe(splits()[0]);
    await press({ key: "a", code: "KeyA", altKey: true });
    await press({ key: "o", code: "KeyO" });
    await focusIn(1);
    expect(activeSplit()).toBe(splits()[1]);
  });

  it("closing the other split's tab ends the split; closing the active split's tab shows the next tab outside the splits, or leaves the other split's tab when there is none", async () => {
    await remount(ID);
    await splitRight(S2);
    el.querySelector<HTMLElement>(`[data-tab-id="${ID}"] button[aria-label^="Close"]`)!.click(); await settleDom();
    expect(splits()).toHaveLength(0);
    expect(location.hash).toBe(`#${S2}`);
    await splitRight(S2);
    expect(splits()).toHaveLength(2);
    el.querySelector<HTMLElement>(`[data-tab-id="${S2}"] button[aria-label^="Close"]`)!.click(); await settleDom();
    expect(splits()).toHaveLength(0);
    expect(tabIds()).toEqual([S3]);
    expect(location.hash).toBe(`#${S3}`);
    // With no tab outside the splits, closing the active split's tab leaves the other split's tab.
    await remount(ID, [ID, S2]);
    await splitRight(S2);
    el.querySelector<HTMLElement>(`[data-tab-id="${S2}"] button[aria-label^="Close"]`)!.click(); await settleDom();
    expect(splits()).toHaveLength(0);
    expect(location.hash).toBe(`#${ID}`);
  });

  it("the split survives a remount", async () => {
    await remount(ID);
    await splitRight(S2);
    await rerender();
    expect(labels()).toEqual(["Demo, split 1 of 2", "Second, split 2 of 2, active"]);
  });

  it("narrow screens show one session; the split comes back on a wide screen", async () => {
    await remount(ID);
    await splitRight(S2);
    width = 800;
    window.dispatchEvent(new Event("resize")); await settleDom();
    await rerender();
    expect(splits()).toHaveLength(0);
    expect(el.querySelector(`[data-tab-id="${S2}"]`)).not.toBeNull();
    expect(localStorage.getItem("claude-ui.split")).not.toBeNull();
    el.querySelector(`[data-tab-id="${ID}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 })); await settleDom();
    expect([...document.querySelectorAll('[role="menuitem"]')].some((i) => i.textContent?.trim() === "Split right")).toBe(false);
  });

  it("the resizer: arrow keys change the ratio, Home and End stop at the limits, Enter resets, and it persists", async () => {
    await remount(ID);
    await splitRight(S2);
    const bar = () => el.querySelector<HTMLElement>('[data-testid="split-resizer"]')!;
    expect(bar().getAttribute("aria-valuenow")).toBe("50");
    expect(splits()[0]!.style.flex).toBe("0.5 1 0%");
    // 1000px area, 8px gap: each split keeps 320px.
    bar().parentElement!.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 600, right: 1000, bottom: 600, x: 0, y: 0, toJSON() {} });
    await press({ key: "Home" }, bar());
    expect(bar().getAttribute("aria-valuenow")).toBe("32");
    await press({ key: "End" }, bar());
    expect(bar().getAttribute("aria-valuenow")).toBe("68");
    expect(JSON.parse(localStorage.getItem("claude-ui.split")!).ratio).toBeCloseTo(0.677, 2);
    await press({ key: "Enter" }, bar());
    expect(bar().getAttribute("aria-valuenow")).toBe("50");
  });

  it("the New session tab suspends the split; the next session tab brings it back; Join splits (palette) shows the active session alone", async () => {
    await remount(ID);
    await splitRight(S2);
    el.querySelector<HTMLElement>('[data-testid="tab-new"]')!.click(); await settleDom();
    expect(location.hash).toBe("#new");
    expect(splits()).toHaveLength(0);
    el.querySelector<HTMLElement>(`[data-tab-id="${ID}"] [role="tab"]`)!.click(); await settleDom();
    expect(labels()).toEqual(["Demo, split 1 of 2, active", "Second, split 2 of 2"]);
    el.querySelector<HTMLElement>(`[data-tab-id="${S2}"] [role="tab"]`)!.click(); await settleDom();
    await press({ key: "k", code: "KeyK", ctrlKey: true });
    paletteRow("Join splits")!.click(); await settleDom();
    expect(splits()).toHaveLength(0);
    expect(location.hash).toBe(`#${S2}`);
    expect(localStorage.getItem("claude-ui.split")).toBeNull();
  });

  it("Split right is disabled with one session tab and the palette does not list it", async () => {
    await remount(ID, [ID]);
    await menu(ID);
    expect(document.querySelector<HTMLElement>('[data-testid="tab-menu-splitRight"]')!.hasAttribute("data-disabled")).toBe(true);
    await press({ key: "Escape" });
    await press({ key: "k", code: "KeyK", ctrlKey: true });
    expect(paletteRows().length).toBeGreaterThan(0);
    expect(paletteRows().some((r) => r.startsWith("Split right"))).toBe(false);
  });

  // Slice 2: dragging a tab onto the session area.
  const drag = (area: HTMLElement, type: string, x: number, y: number, id = S3) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(e, { clientX: x, clientY: y, dataTransfer: { types: ["application/x-claude-ui-tab"], getData: () => id, dropEffect: "none" } });
    return act(async () => void area.dispatchEvent(e));
  };
  const area = () => {
    const a = el.querySelector<HTMLElement>('[data-testid="session-area"]')!;
    a.getBoundingClientRect = () => ({ left: 0, top: 0, width: 900, height: 600, right: 900, bottom: 600, x: 0, y: 0, toJSON() {} });
    return a;
  };

  // GH-402: the App wiring of dock and strip drags (dropTab, runMain, mainRefusal).
  const dockDrag = (target: Element, type: string, types: string[], data: string, x = 0, y = 0) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(e, { clientX: x, clientY: y, dataTransfer: { types, getData: () => data, setData() {}, effectAllowed: "", dropEffect: "none" } });
    return act(async () => void target.dispatchEvent(e));
  };

  it("GH-402 a session strip tab dropped on the side panel docks it (Move to side panel)", async () => {
    await remount(ID, [ID, S2, S3]);
    const tab = el.querySelector(`[data-tab-id="${S3}"]`)!;
    await dockDrag(tab, "dragstart", [], "");
    const side = el.querySelector('[data-testid="side-panel"]')!;
    await dockDrag(side, "dragover", ["application/x-claude-ui-tab"], S3);
    expect(side.hasAttribute("data-drop-target")).toBe(true);
    await dockDrag(side, "drop", ["application/x-claude-ui-tab"], S3);
    expect(JSON.parse(localStorage.getItem("claude-ui.dockedSessions")!)).toEqual({ [S3]: "side" });
    expect(side.querySelector(`[data-docked-tab="${S3}"]`)).not.toBeNull();
  });

  it("GH-402 the Files dock tab dropped on the right edge moves it to the main area and splits there; Changes is refused", async () => {
    await remount(ID, [ID, S2]);
    const side = el.querySelector('[data-testid="side-panel"]')!;
    await dockDrag(side.querySelector('[data-pane-tab="changes"]')!, "dragstart", [], "");
    await dockDrag(area(), "dragover", ["application/x-claude-ui-pane"], "changes", 880, 300);
    expect(overlay()?.dataset.refused).toBe("changes");
    expect(collapse(overlay()!.textContent)).toBe("Changes stays in a panel");
    await dockDrag(side.querySelector('[data-pane-tab="changes"]')!, "dragend", [], "");
    await dockDrag(side.querySelector('[data-pane-tab="files"]')!, "dragstart", [], "");
    await dockDrag(area(), "dragover", ["application/x-claude-ui-pane"], "files", 880, 300);
    expect(overlay()?.dataset.refused).toBeUndefined();
    await dockDrag(area(), "drop", ["application/x-claude-ui-pane"], "files", 880, 300);
    expect(JSON.parse(localStorage.getItem("claude-ui.layout")!).areas.main).toEqual(["files"]);
    expect(labels()).toEqual(["Demo, split 1 of 2", "Files · demo, split 2 of 2, active"]);
    expect(el.querySelector('[data-testid="side-panel"] [data-pane-tab="files"]')).toBeNull();
    // The split's content has the focus, not the strip tab.
    for (let i = 0; i < 5; i++) { await ((await new Promise((r) => requestAnimationFrame(r)))); await settleDom(); }
    expect(document.activeElement?.closest(`[data-pane-tab-body="files:${ID}"]`)).not.toBeNull();
  });

  it.each([
    ["right", 880, 300, S3, (o: HTMLElement | null) => (expect(o!.style.left).toBe("450px"), expect(o!.style.width).toBe("450px")), () => expect(labels()).toEqual(["Demo, split 1 of 2", "Third, split 2 of 2, active"])],
    ["left", 10, 300, S3, undefined, () => expect(labels()).toEqual(["Third, split 1 of 2, active", "Demo, split 2 of 2"])],
    ["bottom", 450, 590, S2, undefined, () => expect(el.querySelector('[data-testid="session-area"]')!.getAttribute("data-split")).toBe("col")],
  ] as const)("dragging a tab over the %s edge shows the overlay there; dropping splits with that tab; dragleave clears", async (zone, x, y, id, geometry, dropped) => {
    await remount(ID);
    const o = () => el.querySelector<HTMLElement>('[data-testid="split-drop"]');
    await drag(area(), "dragover", x, y, id);
    expect(o()?.dataset.zone).toBe(zone);
    geometry?.(o());
    await drag(area(), "dragleave", x, y, id);
    expect(o()).toBeNull();
    await drag(area(), "dragover", x, y, id);
    await drag(area(), "drop", x, y, id);
    expect(o()).toBeNull();
    dropped();
  });

  it("dropping on the middle of a split shows the tab there; with no split it just shows the tab", async () => {
    await remount(ID);
    await drag(area(), "drop", 450, 300, S2);
    expect(splits()).toHaveLength(0);
    expect(location.hash).toBe(`#${S2}`);
    await splitRight(S2);
    for (const s of splits()) s.getBoundingClientRect = () => ({ left: s === splits()[0] ? 0 : 450, top: 0, width: 440, height: 600, right: s === splits()[0] ? 440 : 890, bottom: 600, x: 0, y: 0, toJSON() {} });
    await drag(area(), "dragover", 350, 300);
    expect(el.querySelector<HTMLElement>('[data-testid="split-drop"]')!.style.width).toBe("440px");
    await drag(area(), "drop", 350, 300, S3);
    expect(labels()).toEqual(["Third, split 1 of 2, active", "Second, split 2 of 2"]);
  });

  it("Remove project returns the focus to the active split's prompt, not the other split's", async () => {
    await remount(ID, [ID, S3]);
    replies["session.list"] = { sessions: [session, sessions[2]!], projects: ["/p/other"] };
    await sessionsChanged({}); await settleDom();
    await splitRight(S3);
    // The last project (no next row) has no tab open: the dialog hands the focus to the prompt box.
    el.querySelector<HTMLElement>('[data-cwd="/p/other"] [data-testid="project-remove"]')!.click(); await settleDom();
    document.querySelector<HTMLElement>('[data-testid="remove-project-confirm"]')!.click(); await settleDom();
    await (new Promise((r) => setTimeout(r, 50))); await settleDom();
    expect(document.activeElement).toBe(activeSplit()!.querySelector('textarea[aria-label="Prompt"]'));
    expect(activeSplit()!.getAttribute("aria-label")).toContain("Third");
  });

  it("the resizer's aria-controls names the first split's element", async () => {
    await remount(ID);
    await splitRight(S2);
    const id = el.querySelector('[data-testid="split-resizer"]')!.getAttribute("aria-controls")!;
    expect(document.getElementById(id)).toBe(splits().find((s) => s.getAttribute("aria-label")!.includes("split 1 of 2")));
  });

  it("a centre drop overlay matches the target split when the ratio is not 50%, in screen order", async () => {
    await remount(ID);
    await splitRight(S2); // ids [ID, S2]
    el.querySelector<HTMLElement>('[data-testid="split-resizer"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true })); await settleDom();
    const r = (left: number, width: number) => () => ({ left, top: 0, width, height: 600, right: left + width, bottom: 600, x: 0, y: 0, toJSON() {} });
    const [a, b] = [...splits()].sort((x, y) => +x.style.order - +y.style.order);
    a!.getBoundingClientRect = r(0, 300);
    b!.getBoundingClientRect = r(308, 592);
    await drag(area(), "dragover", 500, 300);
    const o = el.querySelector<HTMLElement>('[data-testid="split-drop"]')!;
    expect([o.style.left, o.style.width]).toEqual(["308px", "592px"]);
    await drag(area(), "drop", 500, 300, S3);
    expect(labels()).toEqual(["Demo, split 1 of 2", "Third, split 2 of 2, active"]);
  });

  it("a saved ratio that would leave a split under the minimum is clamped when drawn only; the saved ratio returns with the space", async () => {
    const callbacks: { cb: ResizeObserverCallback; target?: Element }[] = [];
    const RO = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      rec: { cb: ResizeObserverCallback; target?: Element };
      constructor(cb: ResizeObserverCallback) {
        this.rec = { cb };
        callbacks.push(this.rec);
      }
      observe(t: Element) {
        this.rec.target = t;
      }
      unobserve() {}
      disconnect() {}
    } as never;
    try {
      localStorage.setItem("claude-ui.split", JSON.stringify({ dir: "row", ids: [ID, S2], at: 0, ratio: 0.3 }));
      await remount(ID);
      const size = (w: number) =>
        act(async () => callbacks.filter((c) => (c.target as HTMLElement | undefined)?.dataset?.testid === "session-area").forEach((c) => c.cb([{ contentRect: { width: w, height: 800 } } as ResizeObserverEntry], {} as ResizeObserver)));
      const saved = () => JSON.parse(localStorage.getItem("claude-ui.split")!).ratio as number;
      const drawn = () => parseFloat(splits().sort((a, b) => +a.style.order - +b.style.order)[0]!.style.flex);
      await size(3000);
      expect(drawn()).toBeCloseTo(0.3, 3);
      await size(1000);
      expect(drawn()).toBeCloseTo(320 / 992, 3);
      expect(saved()).toBe(0.3);
      await size(3000);
      expect(drawn()).toBeCloseTo(0.3, 3);
      expect(saved()).toBe(0.3);
    } finally {
      globalThis.ResizeObserver = RO;
    }
  });

  it("a session area narrower than two minimum splits shows the active split alone; the split returns with the space", async () => {
    const callbacks: { cb: ResizeObserverCallback; target?: Element }[] = [];
    const RO = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      rec: { cb: ResizeObserverCallback; target?: Element };
      constructor(cb: ResizeObserverCallback) {
        this.rec = { cb };
        callbacks.push(this.rec);
      }
      observe(t: Element) {
        this.rec.target = t;
      }
      unobserve() {}
      disconnect() {}
    } as never;
    try {
      await remount(ID);
      await splitRight(S2);
      const size = (w: number, h = 800) =>
        act(async () => callbacks.filter((c) => (c.target as HTMLElement | undefined)?.dataset?.testid === "session-area").forEach((c) => c.cb([{ contentRect: { width: w, height: h } } as ResizeObserverEntry], {} as ResizeObserver)));
      await size(1000);
      expect(splits()).toHaveLength(2);
      await size(600);
      expect(splits()).toHaveLength(0);
      expect(localStorage.getItem("claude-ui.split")).not.toBeNull();
      expect(el.querySelector('[data-testid="split-hint"]')!.textContent).toContain("Split hidden — widen the window or hide a panel");
      expect(el.querySelector(`[data-tab-id="${ID}"] [role="tab"]`)!.getAttribute("aria-label")).toBe("Demo (hidden: not enough room)");
      await size(900);
      expect(el.querySelector('[data-testid="split-hint"]')).toBeNull();
      await size(600);
      [...el.querySelectorAll<HTMLElement>('[data-testid="split-hint"] button')].find((b) => b.textContent?.trim() === "Close split")!.click(); await settleDom();
      expect(el.querySelector('[data-testid="split-hint"]')).toBeNull();
      expect(localStorage.getItem("claude-ui.split")).toBeNull();
      await splitRight(S2);
      await size(900);
      expect(labels()).toEqual(["Third, split 1 of 2", "Second, split 2 of 2, active"]);
    } finally {
      globalThis.ResizeObserver = RO;
    }
  });

  it("GH-501 Split right on a Terminal tab focuses its shell", async () => {
    MAIN("plan", "files", "terminal", "graph");
    const g = globalThis as { __termFocused?: number };
    await remount(ID, [ID, TERM]);
    el.querySelector<HTMLElement>(`[data-tab-id="${TERM}"] [role="tab"]`)!.click(); await settleDom();
    const before = g.__termFocused ?? 0;
    await (await menu(TERM))("Split right");
    expect(labels()).toHaveLength(2);
    await vi.waitFor(() => expect(g.__termFocused ?? 0).toBeGreaterThan(before));
    expect(document.activeElement).not.toBe(el.querySelector(`[data-pane-tab-body="${TERM}"]`));
  });

  it("GH-398/GH-501 a restored Terminal split mounts its terminal while not active; focus next split onto it focuses its shell", async () => {
    MAIN("plan", "files", "terminal", "graph");
    const g = globalThis as { __termFocused?: number };
    localStorage.setItem("claude-ui.split", JSON.stringify({ dir: "row", ids: [ID, TERM], at: 0, ratio: 0.5 }));
    await remount(ID, [ID, TERM]);
    expect(el.querySelector(`[data-testid="split"][data-pane-tab-body="${TERM}"] [data-pane-host]`)).not.toBeNull();
    const before = g.__termFocused ?? 0;
    await press({ key: "ArrowUp", code: "ArrowUp", ctrlKey: true, altKey: true });
    expect(activeSplit()!.dataset.paneTabBody).toBe(TERM);
    await vi.waitFor(() => expect(g.__termFocused ?? 0).toBeGreaterThan(before));
  });

  describe("GH-501 a cramped split with a pane as the active tab", () => {
    const callbacks: { cb: ResizeObserverCallback; target?: Element }[] = [];
    const RO = globalThis.ResizeObserver;
    beforeEach(() => {
      callbacks.length = 0;
      globalThis.ResizeObserver = class {
        rec: { cb: ResizeObserverCallback; target?: Element };
        constructor(cb: ResizeObserverCallback) {
          this.rec = { cb };
          callbacks.push(this.rec);
        }
        observe(t: Element) {
          this.rec.target = t;
        }
        unobserve() {}
        disconnect() {}
      } as never;
    });
    afterEach(() => {
      globalThis.ResizeObserver = RO;
    });
    const size = (w: number, h = 800) =>
      act(async () => callbacks.filter((c) => (c.target as HTMLElement | undefined)?.dataset?.testid === "session-area").forEach((c) => c.cb([{ contentRect: { width: w, height: h } } as ResizeObserverEntry], {} as ResizeObserver)));

    it.each([
      ["plan", PLAN],
      ["terminal", TERM],
    ])("%s: shows the pane alone with the hint; the split returns with the space", async (_k, ref) => {
      MAIN("plan", "files", "terminal", "graph");
      localStorage.setItem("claude-ui.split", JSON.stringify({ dir: "row", ids: [ID, ref], at: 1, ratio: 0.5 }));
      await remount(ref, [ID, ref]);
      await size(1000);
      expect(splits()).toHaveLength(2);
      expect(activeSplit()!.dataset.paneTabBody).toBe(ref);
      await size(600);
      expect(splits()).toHaveLength(0);
      expect(el.querySelector('[data-testid="split-hint"]')).not.toBeNull();
      expect(localStorage.getItem("claude-ui.split")).not.toBeNull();
      expect(el.querySelector(`[data-pane-tab-body="${ref}"]`)).not.toBeNull();
      if (ref === TERM) expect(el.querySelector(`[data-pane-tab-body="${ref}"] [data-pane-host]`)).not.toBeNull();
      await size(1000);
      expect(splits()).toHaveLength(2);
      expect(activeSplit()!.dataset.paneTabBody).toBe(ref);
      expect(el.querySelector('[data-testid="split-hint"]')).toBeNull();
    });
  });

  it("a drag that is no tab, or on a narrow screen, shows no overlay", async () => {
    await remount(ID);
    const e = new Event("dragover", { bubbles: true, cancelable: true });
    Object.assign(e, { clientX: 880, clientY: 300, dataTransfer: { types: ["Files"], getData: () => "" } });
    area().dispatchEvent(e); await settleDom();
    expect(el.querySelector('[data-testid="split-drop"]')).toBeNull();
    width = 800;
    await rerender();
    await drag(area(), "dragover", 880, 300);
    expect(el.querySelector('[data-testid="split-drop"]')).toBeNull();
  });

  it("Split right from the palette splits the active tab", async () => {
    await remount(S2);
    await press({ key: "k", code: "KeyK", ctrlKey: true });
    paletteRow("Split right")!.click(); await settleDom();
    expect(labels()).toHaveLength(2);
    expect(activeSplit()!.getAttribute("aria-label")).toContain("Second");
  });
});

describe("GH-378 clean up tabs", () => {
  const S = (n: number) => `${n}${n}${n}${n}${n}${n}${n}${n}-2222-3333-4444-555555555555`;
  const [S2, S3, S4, S5] = [S(2), S(3), S(4), S(5)];
  const mk = (id: string, title: string, over: Partial<SessionListItem> = {}): SessionListItem => ({ ...session, id, title, ...over });
  const undo = () => act(async () => [...toast()!.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Undo")!.click());
  const rule = async (from: string, r: string) => {
    el.querySelector(`[data-tab-id="${from}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.trim() === "Clean up tabs")!.click(); await settleDom();
    document.querySelector<HTMLElement>(`[data-testid="tab-cleanup-${r}"]`)!.click(); await settleDom();
  };
  async function remount(list: SessionListItem[], tabs: string[], active: string) {
    root.unmount(); await settleDom();
    replies["session.list"] = { sessions: list, projects: ["/p/demo"] };
    // An error session's state comes from its snapshot heads, as from the daemon.
    const errorSnapshot = (id: string) => ({ seq: 1, snapshot: { heads: [{ type: "event", sessionId: id, seq: 1, part: { type: "session_state", id: "session_state", state: "error" } }], attentionSeq: 0, page: { parts: [] }, aux: [] } });
    replies["session.subscribe"] = (m: { sessionId: string }) => {
      const s = list.find((x) => x.id === m.sessionId) ?? session;
      return { logEpoch: "e1", seq: 0, session: s, ...(s.state === "error" && errorSnapshot(s.id)) };
    };
    localStorage.setItem("claude-ui.tabs", JSON.stringify(tabs));
    location.hash = `#${active}`;
    root = createRoot(el);
    root.render(App, {}); await settleDom();
    await act(async () => {});
  }
  const draft = (id: string) => {
    localStorage.setItem(`claude-ui.draft.${id}`, "unsent");
    localStorage.setItem("claude-ui.drafts", JSON.stringify({ ...JSON.parse(localStorage.getItem("claude-ui.drafts") ?? "{}"), [id]: Date.now() }));
  };
  // This browser showed every session after its last output (tests that need otherwise set the record themselves).
  beforeEach(() => localStorage.setItem("claude-ui.shown-activity", JSON.stringify(Object.fromEntries([ID, S2, S3, S4, S5, S(6)].map((id) => [id, 1e15])))));
  afterEach(() => {
    vi.useRealTimers();
    replies["session.list"] = { sessions: [session], projects: ["/p/demo"] };
    replies["session.subscribe"] = { logEpoch: "e1", session };
    localStorage.clear();
  });

  it("Close idle tabs closes idle read tabs, keeps the active, a running and a draft one; toast 'Closed 2 tabs'; Undo restores tabs and order; no session is stopped", async () => {
    await remount([session, mk(S2, "Second"), mk(S3, "Third", { state: "running" }), mk(S4, "Fourth"), mk(S5, "Fifth")], [ID, S2, S3, S4, S5], S2);
    draft(S4);
    sent.length = 0;
    await rule(S2, "idle");
    expect(tabIds()).toEqual([S2, S3, S4]);
    expect(toast()?.textContent).toContain("Closed 2 tabs");
    await undo();
    expect(tabIds()).toEqual([ID, S2, S3, S4, S5]);
    expect(sent.filter((m) => ["session.interrupt", "session.close", "session.delete", "session.archive"].includes(m.type))).toEqual([]);
  });

  it("Close tabs of archived or deleted sessions closes an archived tab and a tab whose session is not listed", async () => {
    await remount([session, mk(S2, "Second"), mk(S3, "Third", { archived: true })], [ID, S2, S3, S4], S2);
    await rule(S2, "archived");
    expect(tabIds()).toEqual([ID, S2]);
  });

  it("Close tabs not used for 1 hour uses claude-ui.tab-used; switching tabs stamps both tabs", async () => {
    const old = Date.now() - 2 * 3_600_000;
    localStorage.setItem("claude-ui.tab-used", JSON.stringify({ [ID]: old, [S2]: old, [S3]: old }));
    await remount([session, mk(S2, "Second"), mk(S3, "Third")], [ID, S2, S3], S2);
    // The shown tab is stamped on load; ID and S3 are not shown.
    el.querySelector<HTMLElement>(`[data-tab-id="${S3}"] [role="tab"]`)!.click(); await settleDom();
    await act(async () => {});
    const used = JSON.parse(localStorage.getItem("claude-ui.tab-used")!) as Record<string, number>;
    expect(Date.now() - used[S2]!).toBeLessThan(60_000);
    expect(Date.now() - used[S3]!).toBeLessThan(60_000);
    expect(used[ID]).toBe(old);
    await rule(S3, "unused1h");
    expect(tabIds()).toEqual([S2, S3]);
  });

  it("pinned tabs and a tab with a draft are never closed by a rule", async () => {
    localStorage.setItem("claude-ui.pinned-tabs", JSON.stringify([S3]));
    await remount([session, mk(S2, "Second"), mk(S3, "Third"), mk(S4, "Fourth")], [ID, S2, S3, S4], S2);
    draft(ID);
    await rule(S2, "idle");
    expect(tabIds().sort()).toEqual([ID, S2, S3].sort());
  });

  it("auto-close 1 hour closes stale idle tabs once with one 'Auto-closed N idle tabs' toast and does not toast again within 15 minutes", async () => {
    const old = Date.now() - 3 * 3_600_000;
    localStorage.setItem("claude-ui.tab-used", JSON.stringify({ [ID]: old, [S2]: old, [S3]: old, [S4]: old }));
    localStorage.setItem("claude-ui.tabAutoClose", "1h");
    await remount([session, mk(S2, "Second"), mk(S3, "Third"), mk(S4, "Fourth", { state: "running" })], [ID, S2, S3, S4], S2);
    await act(async () => {});
    expect(tabIds()).toEqual([S2, S4]);
    expect(toast()?.textContent).toContain("Auto-closed 2 idle tabs");
    // Undo brings them back; the throttle keeps the next check from closing them again.
    const before = Date.now();
    await undo();
    expect(tabIds()).toEqual([ID, S2, S3, S4]);
    // Undo counts as use.
    const used = JSON.parse(localStorage.getItem("claude-ui.tab-used")!) as Record<string, number>;
    expect(used[ID]).toBeGreaterThanOrEqual(before);
    expect(used[S3]).toBeGreaterThanOrEqual(before);
    document.dispatchEvent(new Event("visibilitychange"));
    await act(async () => {});
    expect(tabIds()).toEqual([ID, S2, S3, S4]);
  });

  it("auto-close 1 hour closes a stale tab of a restored session (idle, not live) that is not followed, so it has no view", async () => {
    const old = Date.now() - 3 * 3_600_000;
    localStorage.setItem("claude-ui.tab-used", JSON.stringify({ [ID]: old, [S2]: old, [S3]: old }));
    localStorage.setItem("claude-ui.tabAutoClose", "1h");
    await remount([session, mk(S2, "Second"), mk(S3, "Third", { live: false })], [ID, S2, S3], S2);
    await act(async () => {});
    expect(tabIds()).toEqual([S2]);
  });

  it("the Clean up tabs counts, kept line and closed set are the same whichever tab opens the menu (not the active one, not a stale render)", async () => {
    await remount([session, mk(S2, "Second"), mk(S3, "Third"), mk(S4, "Fourth", { state: "running" }), mk(S5, "Fifth")], [ID, S2, S3, S4, S5], S2);
    // A draft appears without any prop of a tab changing: a memoized tab does not render again.
    draft(S3);
    const open = async (from: string) => {
      el.querySelector(`[data-tab-id="${from}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.trim() === "Clean up tabs")!.click(); await settleDom();
      return document.querySelector<HTMLElement>('[data-testid="tab-cleanup-menu"]')!;
    };
    const read = (m: HTMLElement) => [m.querySelector('[data-testid="tab-cleanup-idle"]')!.getAttribute("aria-label"), m.querySelector('[data-testid="tab-cleanup-kept"]')?.textContent];
    const seen: unknown[] = [];
    for (const from of [S5, ID, S4]) {
      seen.push(read(await open(from)));
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settleDom();
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settleDom();
    }
    // Idle and unprotected: ID and S5 (S3 has a draft, S4 runs, S2 is active).
    for (const r of seen) expect(r).toEqual(["Close idle tabs (2)", "2 kept: running/draft"]);
    await rule(S5, "idle");
    expect(tabIds()).toEqual([S2, S3, S4]);
    expect(toast()?.textContent).toContain("Closed 2 tabs");
  });

  it("a palette rule or a bound key with nothing to close shows 'No tabs to close'; the page lists the rule disabled", async () => {
    await remount([session], [ID], ID);
    await press({ key: "k", code: "KeyK", ctrlKey: true });
    const input = document.querySelector<HTMLInputElement>('[data-testid="palette-input"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Clean up tabs");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    paletteRow("Clean up tabs…")!.click(); await settleDom();
    const idle = paletteRow("Close idle tabs")!;
    expect(idle.getAttribute("aria-disabled")).toBe("true");
    idle.click(); await settleDom();
    expect(document.querySelector('[data-testid="palette"]')).not.toBeNull();
    await press({ key: "Escape", code: "Escape" });
    await press({ key: "k", code: "KeyK", ctrlKey: true });
    const again = document.querySelector<HTMLInputElement>('[data-testid="palette-input"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(again, "Close idle tabs");
      again.dispatchEvent(new Event("input", { bubbles: true }));
    });
    paletteRow("Close idle tabs")!.click(); await settleDom();
    expect(toast()?.textContent).toContain("No tabs to close");
  });

  it("a session tab whose view is still loading is kept by auto-close and by a manual rule until its view arrives", async () => {
    const old = Date.now() - 3 * 3_600_000;
    localStorage.setItem("claude-ui.tab-used", JSON.stringify({ [ID]: old, [S2]: old, [S3]: old }));
    localStorage.setItem("claude-ui.tabAutoClose", "1h");
    let release: (v: unknown) => void = () => {};
    const slow = new Promise((r) => (release = r));
    const list = [session, mk(S2, "Second"), mk(S3, "Third")];
    root.unmount(); await settleDom();
    replies["session.list"] = { sessions: list, projects: ["/p/demo"] };
    // The view of S3 arrives late.
    replies["session.subscribe"] = (m: { sessionId: string }) => (m.sessionId === S3 ? slow.then(() => ({ logEpoch: "e1", seq: 0, session: list[2] })) : { logEpoch: "e1", seq: 0, session: list.find((x) => x.id === m.sessionId) });
    localStorage.setItem("claude-ui.tabs", JSON.stringify([ID, S2, S3]));
    location.hash = `#${S2}`;
    root = createRoot(el);
    root.render(App, {}); await settleDom();
    await act(async () => {});
    await act(async () => {});
    // Auto-close ran once views were loaded: S3 (loading) stays, ID (view loaded) closed.
    expect(tabIds()).toEqual([S2, S3]);
    await rule(S2, "idle");
    expect(tabIds()).toEqual([S2, S3]);
    // The disabled item left its menu open: close it.
    for (let i = 0; i < 2; i++) { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settleDom(); }
    await release(undefined); await settleDom();
    for (let i = 0; i < 3; i++) { await ((await new Promise((r) => setTimeout(r, 30)))); await settleDom(); }
    await rule(S2, "idle");
    expect(tabIds()).toEqual([S2]);
  });

  it("a cleanup close while another cleanup toast shows joins it: one toast, Undo restores both sets", async () => {
    await remount([session, mk(S2, "Second"), mk(S3, "Third", { archived: true }), mk(S4, "Fourth", { coordinatorId: ID }), mk(S5, "Fifth", { state: "running" })], [ID, S2, S3, S4, S5], S2);
    await rule(S2, "archived");
    expect(tabIds()).toEqual([ID, S2, S4, S5]);
    expect(toast()?.textContent).toContain("Closed Third");
    await rule(S2, "workers");
    expect(tabIds()).toEqual([ID, S2, S5]);
    expect(toast()?.textContent).toContain("Closed 2 tabs");
    await undo();
    expect(tabIds()).toEqual([ID, S2, S3, S4, S5]);
  });

  it("a tab shown in another window (newer claude-ui.tab-used in storage) is not closed by a time rule or auto-close", async () => {
    const old = Date.now() - 3 * 3_600_000;
    localStorage.setItem("claude-ui.tab-used", JSON.stringify({ [ID]: old, [S2]: old, [S3]: old }));
    await remount([session, mk(S2, "Second"), mk(S3, "Third")], [ID, S2, S3], S2);
    // Window B shows S3 now.
    localStorage.setItem("claude-ui.tab-used", JSON.stringify({ [ID]: old, [S2]: old, [S3]: Date.now() }));
    await rule(S2, "unused1h");
    expect(tabIds()).toEqual([S2, S3]);
  });

  it.each(["closed", "idle-not-live"] as const)("a background tab of a %s session with output this browser never showed shows its unread marker", async (variant) => {
    localStorage.setItem("claude-ui.shown-activity", JSON.stringify({ [ID]: 100 }));
    const st = variant === "closed" ? { state: "closed" as const } : { state: "idle" as const, live: false as const };
    await remount([mk(ID, "First", { ...st, lastActivity: Date.now() - 60_000 }), mk(S2, "Second")], [ID, S2], S2);
    await act(async () => {});
    expect(el.querySelector(`[data-tab-id="${ID}"] [aria-label]`)?.getAttribute("aria-label")).toContain("unread");
  });

  it("after a reload, tabs of closed sessions (not loaded in this daemon run) are counted and closed by rules without a subscribe; one with output after this browser last showed it stays unread", async () => {
    const S6 = S(6);
    const old = Date.now() - 3 * 3_600_000;
    localStorage.setItem("claude-ui.tab-used", JSON.stringify({ [ID]: old, [S2]: old, [S3]: old, [S4]: old, [S5]: old, [S6]: old }));
    // lastActivity of each session's list item when this browser last showed it; S5 ran a turn after that.
    localStorage.setItem("claude-ui.shown-activity", JSON.stringify({ [ID]: 100, [S3]: 100, [S4]: 100, [S5]: 150, [S6]: 100 }));
    const closed = { state: "closed" as const, lastActivity: 100 };
    sent.length = 0;
    await remount(
      [mk(ID, "First", closed), mk(S2, "Second"), mk(S3, "Third", { ...closed, archived: true }), mk(S4, "Fourth", { ...closed, coordinatorId: S2 }), mk(S5, "Fifth", { ...closed, lastActivity: 200 }), mk(S6, "Sixth", { state: "error", lastActivity: 100 })],
      [ID, S2, S3, S4, S5, S6],
      S2,
    );
    el.querySelector(`[data-tab-id="${S2}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.trim() === "Clean up tabs")!.click(); await settleDom();
    expect(document.querySelector('[data-testid="tab-cleanup-menu"]')!.textContent).toContain("1 kept: unread");
    expect(document.querySelector('[data-testid="tab-cleanup-idle"]')!.textContent).toContain("3");
    // The error tab is followed in the background (not shown), so its unread state is known.
    expect(document.querySelector('[data-testid="tab-cleanup-unused1h"]')!.textContent).toContain("4");
    for (let i = 0; i < 2; i++) { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settleDom(); }
    // The unread one shows its marker in the strip.
    expect(el.querySelector(`[data-tab-id="${S5}"] [aria-label]`)?.getAttribute("aria-label")).toContain("unread");
    await rule(S2, "archived");
    expect(tabIds()).toEqual([ID, S2, S4, S5, S6]);
    await rule(S2, "workers");
    expect(tabIds()).toEqual([ID, S2, S5, S6]);
    await rule(S2, "unused1h");
    expect(tabIds()).toEqual([S2, S5]);
    // No transcript restore for the closed ones: only the shown tab and the error tab were subscribed.
    const subscribed = sent.filter((m) => m.type === "session.subscribe").map((m) => (m as unknown as { sessionId: string }).sessionId);
    for (const id of [ID, S3, S4, S5]) expect(subscribed).not.toContain(id);
    expect(subscribed).toContain(S6);
  });

  it("auto-close 1 hour after a reload closes read tabs of closed sessions; keeps one with unseen output and one this browser has no record of", async () => {
    const old = Date.now() - 3 * 3_600_000;
    localStorage.setItem("claude-ui.tab-used", JSON.stringify({ [ID]: old, [S2]: old, [S3]: old, [S4]: old, [S5]: old }));
    localStorage.setItem("claude-ui.shown-activity", JSON.stringify({ [ID]: 100, [S3]: 150, [S5]: 100 }));
    localStorage.setItem("claude-ui.tabAutoClose", "1h");
    const closed = { state: "closed" as const, lastActivity: 100 };
    await remount([mk(ID, "First", closed), mk(S2, "Second"), mk(S3, "Third", { ...closed, lastActivity: 200 }), mk(S4, "Fourth", closed), mk(S5, "Fifth", closed)], [ID, S2, S3, S4, S5], S2);
    await act(async () => {});
    expect(tabIds()).toEqual([S2, S3, S4]);
    expect(toast()?.textContent).toContain("Auto-closed 2 idle tabs");
    el.querySelector(`[data-tab-id="${S2}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.trim() === "Clean up tabs")!.click(); await settleDom();
    expect(document.querySelector('[data-testid="tab-cleanup-menu"]')!.textContent).toContain("2 kept: unknown/unread");
  });

  it("showing a tab records its session's list lastActivity, so a closed session read here is closable after the next reload", async () => {
    localStorage.removeItem("claude-ui.shown-activity");
    await remount([mk(ID, "First", { lastActivity: 100 }), mk(S2, "Second", { lastActivity: 300 })], [ID, S2], S2);
    el.querySelector<HTMLElement>(`[data-tab-id="${ID}"] [role="tab"]`)!.click(); await settleDom();
    await act(async () => {});
    expect(JSON.parse(localStorage.getItem("claude-ui.shown-activity")!)).toMatchObject({ [ID]: 100, [S2]: 300 });
  });

  it("a tab whose subscribe failed is kept as 'unknown' by every rule", async () => {
    const list = [session, mk(S2, "Second"), mk(S3, "Third")];
    root.unmount(); await settleDom();
    replies["session.list"] = { sessions: list, projects: ["/p/demo"] };
    replies["session.subscribe"] = (m: { sessionId: string }) => {
      if (m.sessionId === S3) throw new Error("boom");
      return { logEpoch: "e1", seq: 0, session: list.find((x) => x.id === m.sessionId) };
    };
    localStorage.setItem("claude-ui.tabs", JSON.stringify([ID, S2, S3]));
    location.hash = `#${S2}`;
    root = createRoot(el);
    root.render(App, {}); await settleDom();
    await act(async () => {});
    await rule(S2, "idle");
    expect(tabIds()).toEqual([S2, S3]);
    el.querySelector(`[data-tab-id="${S2}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.trim() === "Clean up tabs")!.click(); await settleDom();
    expect(document.querySelector('[data-testid="tab-cleanup-menu"]')!.textContent).toContain("1 kept: unknown");
  });

  it("page open across a daemon restart: a background tab with output this browser never showed keeps its unread marker and is not closed", async () => {
    localStorage.setItem("claude-ui.shown-activity", JSON.stringify({ [ID]: 100, [S2]: 100 }));
    await remount([mk(ID, "First", { lastActivity: 100 }), mk(S2, "Second", { lastActivity: 100 })], [ID, S2], S2);
    const st = (seq: number, state: string) => ({ type: "event", sessionId: ID, seq, part: { type: "session_state", id: "session_state", state } });
    await (emit(st(1, "running")), emit(st(2, "idle"))); await settleDom();
    expect(el.querySelector(`[data-tab-id="${ID}"] [aria-label]`)?.getAttribute("aria-label")).toContain("unread");
    // Daemon restart (new log epoch) while the page stays open: the replay has no attention, the list shows the new output time.
    replies["session.list"] = { sessions: [mk(ID, "First", { lastActivity: 200 }), mk(S2, "Second", { lastActivity: 100 })], projects: ["/p/demo"] };
    replies["session.subscribe"] = (m: { sessionId: string }) => ({ logEpoch: "e2", seq: 0, session: m.sessionId === ID ? mk(ID, "First", { lastActivity: 200 }) : mk(S2, "Second") });
    await reconnect(); await settleDom();
    await act(async () => {});
    expect(el.querySelector(`[data-tab-id="${ID}"] [aria-label]`)?.getAttribute("aria-label")).toContain("unread");
    await rule(S2, "idle");
    expect(tabIds()).toEqual([ID, S2]);
  });

  it("after a reconnect, every session tab is kept ('loading') until a session.list reply after it arrives; a failed list keeps them", async () => {
    localStorage.setItem("claude-ui.shown-activity", JSON.stringify({ [ID]: 100, [S2]: 100 }));
    await remount([mk(ID, "First", { lastActivity: 100 }), mk(S2, "Second", { lastActivity: 100 })], [ID, S2], S2);
    // Daemon restarted; a turn of ID ended while disconnected. The resubscribe replies first, the list is late.
    let release: (v: unknown) => void = () => {};
    const late = new Promise((r) => (release = r));
    replies["session.list"] = () => late;
    replies["session.subscribe"] = (m: { sessionId: string }) => ({ logEpoch: "e2", seq: 0, session: m.sessionId === ID ? mk(ID, "First", { lastActivity: 200 }) : mk(S2, "Second") });
    await reconnect(); await settleDom();
    await act(async () => {});
    await rule(S2, "idle");
    expect(tabIds()).toEqual([ID, S2]);
    for (let i = 0; i < 2; i++) { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settleDom(); }
    await release({ sessions: [mk(ID, "First", { lastActivity: 200 }), mk(S2, "Second", { lastActivity: 100 })], projects: ["/p/demo"] }); await settleDom();
    await act(async () => {});
    expect(el.querySelector(`[data-tab-id="${ID}"] [aria-label]`)?.getAttribute("aria-label")).toContain("unread");
    await rule(S2, "idle");
    expect(tabIds()).toEqual([ID, S2]);
    for (let i = 0; i < 2; i++) { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settleDom(); }
    // Another restart, the list request fails. ID is then shown in a focused page (read by its record): still kept, the list is not fresh.
    window.dispatchEvent(new Event("focus")); await settleDom();
    replies["session.list"] = () => {
      throw new Error("boom");
    };
    replies["session.subscribe"] = (m: { sessionId: string }) => ({ logEpoch: "e3", seq: 0, session: m.sessionId === ID ? mk(ID, "First", { lastActivity: 200 }) : mk(S2, "Second") });
    await reconnect(); await settleDom();
    await act(async () => {});
    el.querySelector<HTMLElement>(`[data-tab-id="${ID}"] [role="tab"]`)!.click(); await settleDom();
    el.querySelector<HTMLElement>(`[data-tab-id="${S2}"] [role="tab"]`)!.click(); await settleDom();
    await rule(S2, "idle");
    expect(tabIds()).toEqual([ID, S2]);
  });

  it("after a daemon restart, a tab with a replayed view and no shown record is kept as 'unknown'; with an older record it closes", async () => {
    localStorage.setItem("claude-ui.shown-activity", JSON.stringify({ [S2]: 100, [S3]: 100 }));
    localStorage.setItem("claude-ui.seen", JSON.stringify({ [ID]: { epoch: "e0", seq: 4 }, [S3]: { epoch: "e0", seq: 4 } }));
    await remount([mk(ID, "First", { lastActivity: 100 }), mk(S2, "Second", { lastActivity: 100 }), mk(S3, "Third", { lastActivity: 100 })], [ID, S2, S3], S2);
    await rule(S2, "idle");
    expect(tabIds()).toEqual([ID, S2]);
    el.querySelector(`[data-tab-id="${S2}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.trim() === "Clean up tabs")!.click(); await settleDom();
    expect(document.querySelector('[data-testid="tab-cleanup-menu"]')!.textContent).toContain("1 kept: unknown");
  });

  it("a tab whose resubscribe is in flight or failed after a reconnect is kept ('loading', then 'unknown'), its old view does not count as read", async () => {
    await remount([session, mk(S2, "Second"), mk(S3, "Third")], [ID, S2, S3], S2);
    let fail: (e: Error) => void = () => {};
    const slow = new Promise((_, r) => (fail = r));
    replies["session.subscribe"] = (m: { sessionId: string }) => (m.sessionId === ID ? slow : { logEpoch: "e2", seq: 0, session: m.sessionId === S2 ? mk(S2, "Second") : mk(S3, "Third") });
    await reconnect(); await settleDom();
    await act(async () => {});
    await rule(S2, "idle");
    expect(tabIds()).toEqual([ID, S2]);
    await undo();
    await fail(new Error("boom")); await settleDom();
    await act(async () => {});
    await rule(S2, "idle");
    expect(tabIds()).toEqual([ID, S2]);
  });

  it("showing a tab while the page is not focused writes no shown record", async () => {
    localStorage.setItem("claude-ui.shown-activity", "{}");
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    try {
      await remount([mk(ID, "First", { lastActivity: 100 }), mk(S2, "Second", { lastActivity: 300 })], [ID, S2], S2);
      el.querySelector<HTMLElement>(`[data-tab-id="${ID}"] [role="tab"]`)!.click(); await settleDom();
      await act(async () => {});
      expect(JSON.parse(localStorage.getItem("claude-ui.shown-activity")!)).toEqual({});
    } finally {
      hasFocus.mockRestore();
    }
  });

  it("a cleanup right after Undo (toast still leaving) does not join the undone toast", async () => {
    await remount([session, mk(S2, "Second"), mk(S3, "Third", { archived: true }), mk(S4, "Fourth", { coordinatorId: ID })], [ID, S2, S3, S4], S2);
    await rule(S2, "archived");
    await undo();
    await rule(S2, "workers");
    expect(tabIds()).toEqual([ID, S2, S3]);
    expect(toast()?.textContent).toContain("Closed Fourth");
  });

});

describe("GH-394: the file dialog", () => {
  // jsdom has no layout: CodeMirror measures through Range rects when it scrolls to a line.
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  const lines = Array.from({ length: 60 }, (_, i) => `l${i + 1}`).join("\n");
  const call = (id: string, tool: string, input: unknown) => ({ type: "tool_call", id, toolUseId: id, tool, input, status: "done" });
  const fileDialog = () => document.querySelector("[data-testid=file-dialog]");
  const popup = () => document.querySelector("[data-testid=viewer-dialog]");
  const cursorLine = async () => {
    const v = (await import("@codemirror/view")).EditorView.findFromDOM(document.querySelector<HTMLElement>("[data-testid=file-dialog] .cm-editor")!)!;
    return v.state.doc.lineAt(v.state.selection.main.head).number;
  };
  beforeEach(() => void (replies["fs.read"] = { content: lines, mtime: 1 }));
  afterEach(() => void (replies["fs.read"] = { content: "x", mtime: 1 }));

  it("a Read card's open button opens the file dialog at the read's offset, not the popup viewer", async () => {
    await emit({ type: "event", sessionId: ID, seq: 1, part: call("r1", "Read", { file_path: "/p/demo/a.ts", offset: 40 }) }); await settleDom();
    const open = el.querySelector<HTMLElement>("[data-testid=viewer-open]")!;
    expect(open.getAttribute("aria-label")).toBe("Open a.ts in file dialog");
    open.click(); await settleDom();
    await act(async () => {});
    expect(fileDialog()).not.toBeNull();
    expect(popup()).toBeNull();
    expect(await cursorLine()).toBe(40);
  });

  it("a file reference in assistant text opens the file dialog with the cursor on its line", async () => {
    replies["fs.search"] = { paths: ["a.ts"] }; // a bare name is looked up first
    await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "assistant_text", id: "a1", text: "See `/p/demo/a.ts:12` now.", streaming: false } }); await settleDom();
    const ref = el.querySelector<HTMLElement>("button[title='Open in file dialog']")!;
    ref.click(); await settleDom();
    await act(async () => {});
    expect(fileDialog()).not.toBeNull();
    expect(await cursorLine()).toBe(12);
    replies["fs.search"] = { paths: [] };
  });

  it("git.repos gets the open editor tab paths as openFiles", async () => {
    await emit({ type: "event", sessionId: ID, seq: 1, part: call("r1", "Read", { file_path: "/p/demo/a.ts" }) }); await settleDom();
    el.querySelector<HTMLElement>("[data-testid=viewer-open]")!.click(); await settleDom();
    await act(async () => {});
    await ((await new Promise((r) => setTimeout(r, 20)))); await settleDom();
    expect(reposOf().at(-1)!.openFiles).toEqual(["/p/demo/a.ts"]);
  });

  it("an Edit card still opens the diff popup, not the file dialog", async () => {
    await emit({ type: "event", sessionId: ID, seq: 1, part: call("e1", "Edit", { file_path: "/p/demo/a.ts", old_string: "a", new_string: "b" }) }); await settleDom();
    el.querySelector<HTMLElement>("[data-testid=viewer-open]")!.click(); await settleDom();
    await act(async () => {});
    expect(popup()).not.toBeNull();
    expect(fileDialog()).toBeNull();
  });

  it("the file dialog closes when another tab shows", async () => {
    await emit({ type: "event", sessionId: ID, seq: 1, part: call("r1", "Read", { file_path: "/p/demo/a.ts" }) }); await settleDom();
    el.querySelector<HTMLElement>("[data-testid=viewer-open]")!.click(); await settleDom();
    await act(async () => {});
    expect(fileDialog()).not.toBeNull();
    await ((location.hash = "#new")); await settleDom();
    await act(async () => {});
    await vi.waitFor(() => expect(fileDialog()).toBeNull());
  });
});

describe("GH-381: remembered dock tabs", () => {
  const tabsKey = () => JSON.parse(localStorage.getItem("claude-ui.paneTabs") ?? "null") as Record<string, string> | null;
  const selected = (area: string, p: string) => paneTab(area, p)?.getAttribute("aria-selected");

  it("the selected side and bottom tabs reopen after a reload", async () => {
    await clickId("terminal-toggle");
    await clickId("pane-files");
    await moveFromMenu("side");
    paneTab("bottom-panel", "terminal")!.click(); await settleDom();
    paneTab("side-panel", "changes")!.click(); await settleDom();
    expect(tabsKey()).toMatchObject({ side: "changes", bottom: "terminal" });
    await rerender();
    expect(selected("side-panel", "changes")).toBe("true");
    expect(selected("bottom-panel", "terminal")).toBe("true");
  });

  it("a remembered tab the area no longer holds falls back to the area's default", async () => {
    localStorage.setItem("claude-ui.paneTabs", JSON.stringify({ side: "terminal", bottom: "zzz" }));
    await rerender();
    expect(selected("side-panel", "files")).toBe("true");
    localStorage.setItem("claude-ui.paneTabs", JSON.stringify({ side: "graph" }));
    await rerender();
    expect(selected("side-panel", "files")).toBe("true");
  });

  it("Reset layout forgets the remembered side and bottom tabs", async () => {
    paneTab("side-panel", "changes")!.click(); await settleDom();
    expect(tabsKey()?.side).toBe("changes");
    await clickId("dock-menu-side");
    menuItem("dock-reset").click(); await settleDom();
    expect(localStorage.getItem("claude-ui.paneTabs")).toBeNull();
    await rerender();
    expect(selected("side-panel", "files")).toBe("true");
  });

  it("narrow: the pane switcher reopens on the last selected pane", async () => {
    width = 390;
    await rerender();
    await clickId("pane-files");
    await rerender();
    expect(q("pane-files")!.getAttribute("aria-selected")).toBe("true");
    expect(q("pane-session")!.getAttribute("aria-selected")).toBe("false");
    await clickId("pane-session");
    await rerender();
    expect(q("pane-session")!.getAttribute("aria-selected")).toBe("true");
    width = 1440;
  });

  it("a terminal restored as the remembered pane does not take the focus (narrow, and in the side panel)", async () => {
    const g = globalThis as { __termFocused?: number };
    width = 390;
    localStorage.setItem("claude-ui.paneTabs", JSON.stringify({ narrow: "terminal", bottom: "terminal" }));
    const before = g.__termFocused ?? 0;
    await rerender();
    await (new Promise((r) => setTimeout(r, 300))); await settleDom();
    expect(q("pane-terminal")!.getAttribute("aria-selected")).toBe("true");
    expect(q("terminal-panel")).not.toBeNull();
    expect(g.__termFocused ?? 0).toBe(before);
    width = 1440;
    localStorage.setItem("claude-ui.layout", JSON.stringify({ side: "right", areas: { side: ["changes", "files", "graph", "terminal"], bottom: [] } }));
    localStorage.setItem("claude-ui.paneTabs", JSON.stringify({ side: "terminal" }));
    await rerender();
    await (new Promise((r) => setTimeout(r, 300))); await settleDom();
    expect(selected("side-panel", "terminal")).toBe("true");
    expect(g.__termFocused ?? 0).toBe(before);
  });

  it("a bottom terminal shown by the page load does not take the focus; a Terminal tab click then does", async () => {
    const g = globalThis as { __termFocused?: number };
    localStorage.setItem("claude-ui.terminalOpen", "1");
    localStorage.setItem("claude-ui.paneTabs", JSON.stringify({ side: "changes" }));
    const before = g.__termFocused ?? 0;
    await rerender();
    await (new Promise((r) => setTimeout(r, 300))); await settleDom();
    expect(q("bottom-panel")!.contains(q("terminal-panel"))).toBe(true);
    expect(g.__termFocused ?? 0).toBe(before);
    // Also after the user's first key: the latch ends on an explicit request, not on input.
    await press({ key: "a" });
    await (new Promise((r) => setTimeout(r, 100))); await settleDom();
    expect(g.__termFocused ?? 0).toBe(before);
    paneTab("bottom-panel", "terminal")!.click(); await settleDom();
    await vi.waitFor(() => expect(g.__termFocused ?? 0).toBeGreaterThan(before));
  });

  it("another browser tab's pick (storage event) changes nothing shown here and focuses nothing", async () => {
    const g = globalThis as { __termFocused?: number };
    localStorage.setItem("claude-ui.layout", JSON.stringify({ side: "right", areas: { side: ["changes", "files", "graph", "terminal"], bottom: [] } }));
    await rerender();
    expect(selected("side-panel", "files")).toBe("true");
    const before = g.__termFocused ?? 0;
    localStorage.setItem("claude-ui.paneTabs", JSON.stringify({ side: "terminal", narrow: "terminal" }));
    window.dispatchEvent(new StorageEvent("storage", { key: "claude-ui.paneTabs" })); await settleDom();
    await (new Promise((r) => setTimeout(r, 200))); await settleDom();
    expect(selected("side-panel", "files")).toBe("true");
    expect(q("terminal-panel")).toBeNull();
    expect(g.__termFocused ?? 0).toBe(before);
  });

  it("narrow: the restore waits for the first session tab (a New session tab at load does not use it up)", async () => {
    width = 390;
    localStorage.setItem("claude-ui.paneTabs", JSON.stringify({ narrow: "files" }));
    location.hash = "#new";
    await rerender();
    await act(async () => {
      location.hash = `#${ID}`;
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    await act(async () => {});
    expect(q("pane-files")!.getAttribute("aria-selected")).toBe("true");
    width = 1440;
  });
});

// GH-430: the new-session tab shows the side and bottom panel of its project (wide screens), so nothing jumps when the first prompt is sent.
describe("GH-430: panels on the new-session tab", () => {
  const OTHER_ID = "99999999-2222-3333-4444-555555555555";
  const other: SessionListItem = { ...session, id: OTHER_ID, cwd: "/p/other", title: "Other" };
  const NEW_ID = "aaaaaaaa-2222-3333-4444-555555555555";
  const created: SessionListItem = { ...session, id: NEW_ID, title: "New session", transcript: false };
  const TWO = { sessions: [session, other], projects: ["/p/demo", "/p/other"] };
  /** An element is out of sight when it or an ancestor is `hidden` (not `hidden lg:flex`) or `lg:hidden`. */
  const hiddenBy = (n: Element | null) => {
    for (let e: Element | null = n; e; e = e.parentElement) {
      const c = (e.getAttribute("class") ?? "").split(/\s+/);
      if ((c.includes("hidden") && !c.includes("lg:flex")) || c.includes("lg:hidden")) return true;
    }
    return false;
  };
  const panelShown = (id: string) => !!q(id) && !hiddenBy(q(id));
  const callsSince = (n: number, type: string) => sent.slice(n).filter((m) => m.type === type) as Record<string, unknown>[];
  const sendFirst = async (text: string) => {
    const box = newPrompt() as HTMLTextAreaElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    await act(async () => {
      setValue.call(box, text);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    box.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" })); await settleDom();
    await (new Promise((r) => setTimeout(r, 50))); await settleDom();
  };
  const hashTo = async (id: string) => {
    await act(async () => {
      location.hash = `#${id}`;
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    await (new Promise((r) => setTimeout(r, 50))); await settleDom();
  };
  const bySession = (m: { sessionId: string }) => ({ logEpoch: "e1", session: [session, other, created].find((x) => x.id === m.sessionId) ?? session });

  it("AC1: the new-session tab shows the side panel and the remembered bottom terminal; after the first prompt the same panels and panes stay", async () => {
    localStorage.setItem("claude-ui.terminalOpen", "1");
    const restore = await remount({
      "session.list": () => ({ sessions: sent.some((m) => m.type === "session.create") ? [session, created] : [session], projects: ["/p/demo"] }),
      "session.subscribe": bySession,
      "session.create": { session: created },
      "session.prompt": {},
    });
    try {
      await openNewTab();
      expect(panelShown("side-panel")).toBe(true);
      expect(panelShown("bottom-panel")).toBe(true);
      expect(q("bottom-panel")!.querySelector('[data-testid="pane-terminal"]')!.getAttribute("aria-selected")).toBe("true");
      await pickSide(/changes/i);
      const side = q("side-panel")!;
      const term = q("terminal-panel")!;
      expect(term).not.toBeNull();
      expect(sideTab()).toMatch(/changes/i);
      await sendFirst("hello");
      expect(location.hash).toBe(`#${NEW_ID}`);
      expect(q("side-panel")).toBe(side);
      expect(q("terminal-panel")).toBe(term);
      expect(panelShown("bottom-panel")).toBe(true);
      expect(q("bottom-panel")!.querySelector('[data-testid="pane-terminal"]')!.getAttribute("aria-selected")).toBe("true");
      expect(sideTab()).toMatch(/changes/i);
    } finally {
      restore();
    }
  });

  it("AC2: on the new-session tab Files, Graph and Terminal ask with the draft project's cwd", async () => {
    const restore = await remount({
      "session.list": { ...TWO, worktrees: { "/p/other": [{ path: "/p/other", branch: "main", main: true }] } },
      "terminal.list": (m: { cwd: string }) => ({ terminals: m.cwd === "/p/other" ? [{ id: "t9", title: "Terminal 1" }] : [] }),
      "git.status": { status: { branch: "main", added: 0, removed: 0, refs: "s1" } },
      "git.log": { log: { commits: [], more: false, branches: ["refs/heads/main"], refs: "s1", head: "refs/heads/main" } },
      "git.refs": { refs: "s1" },
    });
    try {
      await openNewTab();
      const n = sent.length;
      await pickOption('[data-testid="new-session-tab"] [data-testid="project-chip"]', "Oother/p/other");
      await (new Promise((r) => setTimeout(r, 50))); await settleDom();
      expect(callsSince(n, "terminal.list")).toContainEqual({ type: "terminal.list", cwd: "/p/other" });
      expect(callsSince(n, "fs.list")).toContainEqual({ type: "fs.list", path: "/p/other" });
      // The terminal of that folder shows (it has a shell); the Graph tab is there (a git work tree) and asks for the draft's log.
      expect(panelShown("side-panel")).toBe(true);
      expect(q("terminal-panel")).toBeNull();
      await pickSide(/graph/i);
      await vi.waitFor(() => expect(callsSince(n, "git.log").some((m) => m.cwd === "/p/other")).toBe(true));
      expect(callsSince(n, "git.log").every((m) => m.cwd === "/p/other")).toBe(true);
    } finally {
      restore();
    }
  });

  it("GH-894: the new-session tab starts with the Project's model and effort, and a Project of another Side is not read", async () => {
    const overrides = { local: { "/p/demo": { model: "opus", effort: "max" } }, "wsl:Ubuntu": { "/p/demo": { model: "other" } } };
    const restore = await remount({
      "settings.get": { settings: { orchestration: {}, sessions: { engine: "claude", defaultMode: "default" }, projects: { overrides } } },
      "session.list": () => ({ sessions: sent.some((m) => m.type === "session.create") ? [session, created] : [session], projects: ["/p/demo"] }),
      "session.subscribe": bySession,
      "session.create": { session: created },
      "session.setModel": { session: created },
      "session.setEffort": { session: created },
      "session.setPermissionMode": { session: created },
      "session.prompt": {},
    });
    const n0 = sent.length;
    try {
      await openNewTab();
      await (new Promise((r) => setTimeout(r, 200))); await settleDom();
      await sendFirst("hello");
      await vi.waitFor(() => expect(sent.slice(n0).find((m) => m.type === "session.setEffort")).toMatchObject({ effort: "max" }));
      expect(sent.slice(n0).find((m) => m.type === "session.create")).toMatchObject({ cwd: "/p/demo", model: "opus" });
    } finally {
      restore();
    }
  });

  it("GH-894: picking a mode in the new-session tab does not pin the Project's model; switching the project follows the other Project", async () => {
    const overrides = { local: { "/p/demo": { model: "opus", effort: "max" } } };
    const restore = await remount({
      "settings.get": { settings: { orchestration: {}, sessions: { engine: "claude", defaultMode: "default" }, projects: { overrides } } },
      "session.list": () => ({ ...TWO, sessions: sent.some((m) => m.type === "session.create") ? [session, created] : [session] }),
      "session.subscribe": bySession,
      "session.create": { session: created },
      "session.setModel": { session: created },
      "session.setEffort": { session: created },
      "session.setPermissionMode": { session: created },
      "session.prompt": {},
    });
    const n0 = sent.length;
    try {
      await openNewTab();
      await (new Promise((r) => setTimeout(r, 200))); await settleDom();
      const n = sent.length;
      await pickOption('[data-testid="new-session-tab"] [data-testid="mode-select"]', "Plan mode");
      await pickOption('[data-testid="new-session-tab"] [data-testid="project-chip"]', "Oother/p/other");
      await (new Promise((r) => setTimeout(r, 50))); await settleDom();
      await sendFirst("hello");
      await vi.waitFor(() => expect(sent.slice(n0).find((m) => m.type === "session.create")).toMatchObject({ cwd: "/p/other", model: "default" }));
    } finally {
      restore();
    }
  });

  it("GH-894: a model picked in the new-session tab keeps its Engine when the project switches to one with another Engine", async () => {
    const overrides = { local: { "/p/other": { engine: "opencode" } } };
    const restore = await remount({
      "settings.get": { settings: { orchestration: {}, sessions: { engine: "claude", defaultMode: "default" }, projects: { overrides } } },
      "models.list": { models: AUTO_MODELS },
      "session.list": () => ({ ...TWO, sessions: sent.some((m) => m.type === "session.create") ? [session, created] : [session] }),
      "session.subscribe": bySession,
      "session.create": { session: created },
      "session.setModel": { session: created },
      "session.setEffort": { session: created },
      "session.setPermissionMode": { session: created },
      "session.prompt": {},
    });
    const n0 = sent.length;
    try {
      await openNewTab();
      await (new Promise((r) => setTimeout(r, 200))); await settleDom();
      const n = sent.length;
      await pickOption('[data-testid="new-session-tab"] [data-testid="session-model"]', "Haiku 4.5");
      await pickOption('[data-testid="new-session-tab"] [data-testid="project-chip"]', "Oother/p/other");
      await (new Promise((r) => setTimeout(r, 50))); await settleDom();
      await sendFirst("hello");
      await vi.waitFor(() => expect(sent.slice(n0).find((m) => m.type === "session.create")).toMatchObject({ cwd: "/p/other", engine: "claude", model: "haiku" }));
    } finally {
      restore();
    }
  });

  it("AC3: Changes on the new-session tab shows the empty state; Uncommitted asks git.diff for the draft cwd", async () => {
    saveDiffMode("session");
    await openNewTab();
    await pickSide(/changes/i);
    expect(collapse(q("changes-empty")!.textContent)).toBe("No changes yet. Claude's edits appear here.");
    // The session's own Changes keeps its message.
    await ((location.hash = `#${ID}`)); await settleDom();
    await (new Promise((r) => setTimeout(r, 50))); await settleDom();
    expect(collapse(q("changes-empty")!.textContent)).toBe("No changes in this session yet.");
    saveDiffMode("uncommitted");
    const restore = await remount({ "git.status": { status: { branch: "main", added: 0, removed: 0, refs: "s1" } }, "git.diff": { diff: { prefix: "", base: "b", files: [] } } });
    try {
      await openNewTab();
      await pickSide(/changes/i);
      await (new Promise((r) => setTimeout(r, 50))); await settleDom();
      expect(sent.filter((m) => m.type === "git.diff")).toContainEqual({ type: "git.diff", cwd: "/p/demo", base: "head" });
    } finally {
      restore();
    }
  });

  it("AC4: switching the draft's project chip moves the panels to the new project", async () => {
    const restore = await remount({ "session.list": TWO });
    try {
      await openNewTab();
      const chip = '[data-testid="new-session-tab"] [data-testid="project-chip"]';
      const n = sent.length;
      await pickOption(chip, "Oother/p/other");
      await (new Promise((r) => setTimeout(r, 50))); await settleDom();
      expect(callsSince(n, "fs.list")).toContainEqual({ type: "fs.list", path: "/p/other" });
      const m = sent.length;
      await pickOption(chip, "Ddemo/p/demo");
      await (new Promise((r) => setTimeout(r, 50))); await settleDom();
      expect(callsSince(m, "fs.list")).toContainEqual({ type: "fs.list", path: "/p/demo" });
      expect(callsSince(m, "terminal.list").every((c) => c.cwd === "/p/demo")).toBe(true);
    } finally {
      restore();
    }
  });

  it("AC5: on the new-session tab the titlebar side panel and terminal toggles show and work; the palette lists Toggle terminal and Toggle side panel; Ctrl+` toggles the terminal", async () => {
    await openNewTab();
    expect(q("panel-toggle")).not.toBeNull();
    expect(q("terminal-toggle-titlebar")).not.toBeNull();
    await clickId("terminal-toggle-titlebar");
    expect(q("terminal-toggle-titlebar")!.getAttribute("aria-pressed")).toBe("true");
    expect(panelShown("bottom-panel")).toBe(true);
    expect(q("terminal-panel")).not.toBeNull();
    await clickId("terminal-toggle-titlebar");
    expect(q("bottom-panel")).toBeNull();
    await press({ key: "`", code: "Backquote", ctrlKey: true });
    expect(panelShown("bottom-panel")).toBe(true);
    await press({ key: "`", code: "Backquote", ctrlKey: true });
    expect(q("bottom-panel")).toBeNull();
    expect(q("panel-toggle")!.getAttribute("aria-expanded")).toBe("true");
    await clickId("panel-toggle");
    expect(q("panel-toggle")!.getAttribute("aria-expanded")).toBe("false");
    await clickId("panel-toggle");
    await press({ key: "k", code: "KeyK", ctrlKey: true });
    expect(paletteRow("Toggle side panel")).toBeDefined();
    expect(paletteRow("Toggle terminal")).toBeDefined();
    expect(paletteRow("View changes in viewer dialog")).toBeUndefined();
  });

  it("AC6: a new-session tab in another project shows the draft's project, not the last shown session's", async () => {
    const restore = await remount({ "session.list": TWO });
    try {
      const n = sent.length;
      el.querySelector<HTMLElement>('[data-cwd="/p/other"] [data-testid="project-new-session"]')!.click(); await settleDom();
      await (new Promise((r) => setTimeout(r, 50))); await settleDom();
      expect(el.querySelector('[data-testid="new-session-tab"] [data-testid="project-chip"]')!.getAttribute("title")).toBe("/p/other");
      expect(callsSince(n, "fs.list")).toContainEqual({ type: "fs.list", path: "/p/other" });
      expect(callsSince(n, "terminal.list").at(-1)).toEqual({ type: "terminal.list", cwd: "/p/other" });
    } finally {
      restore();
    }
  });

  it("AC7: below 1024px the new-session tab shows no side or bottom panel and no titlebar toggles", async () => {
    width = 390;
    localStorage.setItem("claude-ui.terminalOpen", "1");
    await rerender();
    await openNewTab();
    expect(q("panel-toggle")).toBeNull();
    expect(q("terminal-toggle-titlebar")).toBeNull();
    expect(q("bottom-panel")).toBeNull();
    expect(panelShown("side-panel")).toBe(false);
    width = 1440;
  });

  /** terminal.list / terminal.create over a list of shells per folder, like the daemon. */
  const shellsFor = (initial: Record<string, number> = {}) => {
    const shells: Record<string, { id: string; title: string }[]> = {};
    for (const [cwd, n] of Object.entries(initial)) shells[cwd] = Array.from({ length: n }, (_, i) => ({ id: `t${i + 1}`, title: `Terminal ${i + 1}` }));
    return {
      "terminal.list": (m: { cwd: string }) => ({ terminals: [...(shells[m.cwd] ??= [])] }),
      "terminal.create": (m: { cwd: string }) => {
        const l = (shells[m.cwd] ??= []);
        const t = { id: `n${l.length + 1}`, title: `Terminal ${l.length + 1}` };
        l.push(t);
        return { terminal: t };
      },
      reset: () => Object.keys(shells).forEach((k) => delete shells[k]),
    };
  };
  const creates = () => sent.filter((m) => m.type === "terminal.create");

  it("AC9: a remembered-open bottom terminal stays hidden after a reload when the folder has no shells; no terminal.create", async () => {
    localStorage.setItem("claude-ui.terminalOpen", "1");
    const { reset: _r, ...rest } = shellsFor();
    const restore = await remount(rest);
    sent.length = 0;
    try {
      await (new Promise((r) => setTimeout(r, 50))); await settleDom();
      expect(q("bottom-panel")).toBeNull();
      expect(q("terminal-panel")).toBeNull();
      expect(creates()).toEqual([]);
      // The preference is kept: the folder gets shells and the terminal shows again.
      expect(localStorage.getItem("claude-ui.terminalOpen")).toBe("1");
    } finally {
      restore();
    }
  });

  it("AC9: with the terminal in the side panel and no shells the side panel shows another pane; its Terminal tab click spawns a shell", async () => {
    localStorage.setItem("claude-ui.layout", JSON.stringify({ side: "right", areas: { side: ["changes", "files", "graph", "terminal"], bottom: [] } }));
    const { reset: _r, ...rest } = shellsFor();
    const restore = await remount(rest);
    sent.length = 0;
    try {
      expect(panelShown("side-panel")).toBe(true);
      expect(paneTab("side-panel", "terminal")).not.toBeNull();
      expect(paneTab("side-panel", "terminal")!.getAttribute("aria-selected")).toBe("false");
      expect(q("terminal-panel")).toBeNull();
      expect(creates()).toEqual([]);
      paneTab("side-panel", "terminal")!.click(); await settleDom();
      await (new Promise((r) => setTimeout(r, 100))); await settleDom();
      expect(paneTab("side-panel", "terminal")!.getAttribute("aria-selected")).toBe("true");
      expect(q("terminal-panel")).not.toBeNull();
      expect(creates()).toHaveLength(1);
    } finally {
      restore();
    }
  });

  it("AC9: Toggle terminal, Ctrl+` and New terminal on a folder without shells open the terminal and send one terminal.create", async () => {
    const { reset, ...rest } = shellsFor();
    const restore = await remount(rest);
    sent.length = 0;
    try {
      await clickId("terminal-toggle-titlebar");
      await (new Promise((r) => setTimeout(r, 100))); await settleDom();
      expect(q("terminal-panel")).not.toBeNull();
      expect(creates()).toHaveLength(1);
      // Hidden and shown again with a shell running: no second shell.
      await clickId("terminal-toggle-titlebar");
      await clickId("terminal-toggle-titlebar");
      await (new Promise((r) => setTimeout(r, 100))); await settleDom();
      expect(creates()).toHaveLength(1);

      for (const open of [
        () => press({ key: "`", code: "Backquote", ctrlKey: true }),
        async () => {
          await press({ key: "k", code: "KeyK", ctrlKey: true });
          paletteRow("New terminal")!.click(); await settleDom();
        },
      ]) {
        reset();
        sent.length = 0;
        await rerender();
        await (new Promise((r) => setTimeout(r, 50))); await settleDom();
        expect(q("terminal-panel")).toBeNull();
        await open();
        await (new Promise((r) => setTimeout(r, 100))); await settleDom();
        expect(q("terminal-panel")).not.toBeNull();
        expect(creates()).toHaveLength(1);
      }
    } finally {
      restore();
    }
  }, 20000);

  it("AC9: switching to a session of a project without shells hides the bottom terminal; back to a project with shells shows it", async () => {
    localStorage.setItem("claude-ui.terminalOpen", "1");
    const { reset: _r, ...rest } = shellsFor({ "/p/demo": 1 });
    const restore = await remount({ ...rest, "session.list": TWO, "session.subscribe": bySession });
    sent.length = 0;
    try {
      expect(panelShown("bottom-panel")).toBe(true);
      await hashTo(OTHER_ID);
      expect(q("bottom-panel")).toBeNull();
      await hashTo(ID);
      expect(panelShown("bottom-panel")).toBe(true);
      expect(creates()).toEqual([]);
    } finally {
      restore();
    }
  });

  it("AC9: moving the Terminal pane on purpose with no shells shows its empty tab bar, no terminal.create", async () => {
    localStorage.setItem("claude-ui.layout", JSON.stringify({ side: "right", areas: { side: ["changes", "files", "graph", "terminal"], bottom: [] } }));
    const { reset: _r, ...rest } = shellsFor();
    const restore = await remount(rest);
    sent.length = 0;
    try {
      expect(q("bottom-panel")).toBeNull();
      const tab = paneTab("side-panel", "terminal")!;
      tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })); await settleDom();
      menuItem("pane-move").click(); await settleDom();
      await (new Promise((r) => setTimeout(r, 100))); await settleDom();
      expect(panelShown("bottom-panel")).toBe(true);
      expect(q("bottom-panel")!.querySelector('[data-testid="terminal-new"]')).not.toBeNull();
      expect(q("bottom-panel")!.querySelectorAll('[data-testid="terminal-tab"]')).toHaveLength(0);
      expect(creates()).toEqual([]);
    } finally {
      restore();
    }
  });

  // Review round 1: a remembered terminal never collapses, steals the focus or starts a shell when switching sessions or reloading.
  describe("review round 1", () => {
    const wait = (ms: number) => act(async () => new Promise((r) => setTimeout(r, ms)));
    const focusedN = () => (globalThis as { __termFocused?: number }).__termFocused ?? 0;
    const T1 = { id: "t1", title: "Terminal 1" };
    /** terminal.list per folder from `shells` (mutable); `gate` holds every reply back until released. */
    const lists = (shells: Record<string, { id: string; title: string }[]>) => {
      const gate: { p?: Promise<void>; release: () => void } = { release: () => {} };
      return {
        gate,
        hold: () => (gate.p = new Promise<void>((r) => (gate.release = () => (gate.p = undefined, r())))),
        replies: {
          "terminal.list": async (m: { cwd: string }) => (gate.p && (await gate.p), { terminals: [...(shells[m.cwd] ?? [])] }),
          "terminal.create": (m: { cwd: string }) => {
            const t = { id: `n${(shells[m.cwd] ??= []).length + 1}`, title: "Terminal" };
            shells[m.cwd]!.push(t);
            return { terminal: t };
          },
        },
      };
    };
    const hash = async (id: string) => {
      await act(async () => {
        location.hash = `#${id}`;
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      });
    };
    const both = { sessions: [session, other], projects: ["/p/demo", "/p/other"] };
    const bySess = (m: { sessionId: string }) => ({ logEpoch: "e1", session: m.sessionId === OTHER_ID ? other : session });

    it("a session switch to a project whose shells are not listed yet keeps the bottom panel mounted and the focus off the shell", async () => {
      localStorage.setItem("claude-ui.terminalOpen", "1");
      const l = lists({ "/p/demo": [T1], "/p/other": [T1] });
      const restore = await remount({ ...l.replies, "session.list": both, "session.subscribe": bySess });
      try {
        await wait(100);
        const panel = q("bottom-panel");
        expect(panel).not.toBeNull();
        const before = focusedN();
        l.hold();
        await hash(OTHER_ID);
        await wait(30);
        expect(q("bottom-panel")).toBe(panel);
        l.gate.release();
        await wait(300);
        expect(q("bottom-panel")).toBe(panel);
        expect(focusedN()).toBe(before);
      } finally {
        restore();
      }
    });

    it("a reload with a remembered terminal: input before terminal.list answers, then the shell shows without the focus", async () => {
      localStorage.setItem("claude-ui.terminalOpen", "1");
      const l = lists({ "/p/demo": [T1] });
      l.hold();
      const before = focusedN();
      const restore = await remount({ ...l.replies });
      try {
        await wait(50);
        expect(q("bottom-panel")).toBeNull();
        window.dispatchEvent(new PointerEvent("pointerdown")); await settleDom();
        await press({ key: "a" });
        l.gate.release();
        await wait(300);
        expect(q("bottom-panel")).not.toBeNull();
        expect(focusedN()).toBe(before);
      } finally {
        restore();
      }
    });

    it("New session while the bottom panel is maximized shows the draft", async () => {
      localStorage.setItem("claude-ui.terminalOpen", "1");
      await rerender();
      await wait(100);
      await clickId("dock-maximize");
      expect(el.querySelector("main")!.className.split(/\s+/)).toContain("hidden");
      el.querySelector<HTMLElement>('[data-testid="project-new-session"]')!.click(); await settleDom();
      await wait(100);
      expect(el.querySelector("main")!.className.split(/\s+/)).not.toContain("hidden");
    });

    it("Ctrl+` twice before the list answers leaves no pending spawn: reopening the side panel starts no shell", async () => {
      localStorage.setItem("claude-ui.layout", JSON.stringify({ side: "right", areas: { side: ["changes", "files", "graph", "terminal"], bottom: [] } }));
      const l = lists({});
      l.hold();
      const restore = await remount({ ...l.replies });
      sent.length = 0;
      try {
        await press({ key: "`", code: "Backquote", ctrlKey: true });
        await wait(50);
        await press({ key: "`", code: "Backquote", ctrlKey: true });
        l.gate.release();
        await wait(200);
        await clickId("panel-toggle");
        await wait(200);
        expect(sent.filter((m) => m.type === "terminal.create")).toEqual([]);
      } finally {
        restore();
      }
    });

    it("shells that ended while another folder showed: coming back hides the terminal instead of an empty tab bar", async () => {
      const shells: Record<string, { id: string; title: string }[]> = { "/p/demo": [T1], "/p/other": [] };
      const l = lists(shells);
      const restore = await remount({ ...l.replies, "session.list": both, "session.subscribe": bySess });
      try {
        await clickId("terminal-toggle");
        await wait(100);
        expect(q("bottom-panel")).not.toBeNull();
        await hash(OTHER_ID);
        await wait(100);
        expect(q("bottom-panel")).toBeNull();
        shells["/p/demo"] = [];
        await hash(ID);
        await wait(200);
        expect(q("bottom-panel")).toBeNull();
      } finally {
        restore();
      }
    });

    it("the draft's project chip and a reconnect start no shell", async () => {
      localStorage.setItem("claude-ui.terminalOpen", "1");
      const l = lists({});
      const restore = await remount({ ...l.replies, "session.list": both });
      sent.length = 0;
      try {
        await openNewTab();
        await pickOption('[data-testid="new-session-tab"] [data-testid="project-chip"]', "Oother/p/other");
        await wait(100);
        await setStatus("reconnecting"); await settleDom();
        await setStatus("connected"); await settleDom();
        await wait(100);
        expect(sent.filter((m) => m.type === "terminal.create")).toEqual([]);
      } finally {
        restore();
      }
    });
  });

  // GH-1278: the panel actions of the New session tab act for its project, not for the session shown before.
  describe("GH-1278: owner of the New session tab's panel actions", () => {
    const MAINTERM = JSON.stringify({ side: "right", areas: { side: ["changes", "files", "graph"], bottom: [], main: ["terminal"] } });
    const opened: string[] = [];
    const lists = { "git.repos": { repos: [] }, "fs.search": { paths: [] }, "fs.read": { content: "x", mtime: 1 }, "terminal.list": { terminals: [{ id: "t1", title: "Terminal 1" }] }, "terminal.create": { terminal: { id: "t2", title: "Terminal 2" } } };
    const withPopups = async (run: () => Promise<void>) => {
      opened.length = 0;
      const spy = vi.spyOn(window, "open").mockImplementation(((url?: string) => (url ? (opened.push(url), { focus() {}, close() {}, closed: false } as never) : null)) as never);
      try {
        await run();
      } finally {
        spy.mockRestore();
      }
    };
    const pickProject = (name: string) => pickOption('[data-testid="new-session-tab"] [data-testid="project-chip"]', name);
    const bySess = (m: { sessionId: string }) => ({ logEpoch: "e1", session: [session, other].find((x) => x.id === m.sessionId) ?? session });

    it("GH-1278 S2: after a session of another project, the New session tab's pop-out, Changes viewer and Ctrl+` act for the picked project", async () => {
      localStorage.setItem("claude-ui.layout", MAINTERM);
      localStorage.setItem("claude-ui.paneTabs", JSON.stringify({ side: "files" }));
      location.hash = `#${ID}`;
      const restore = await remount({ "session.list": TWO, "session.subscribe": bySess, ...lists });
      try {
        await withPopups(async () => {
          await openNewTab();
          await pickProject("Oother/p/other");
          await pickSide(/files/i);
          q("popup-open")!.click(); await settleDom();
          expect.soft(opened[0] ?? "", "pop-out Files").toContain(encodeURIComponent(OTHER_ID));
          expect.soft(opened[0] ?? "", "pop-out Files not the shown session").not.toContain(ID);
          await pickSide(/changes/i);
          expect.soft(q("popup-open"), "no Changes pop-out").toBeNull();
          expect.soft(q("changes-popout"), "Changes viewer button").not.toBeNull();
          q("changes-popout")?.click(); await settleDom(); await settle();
          expect.soft(document.body.textContent, "Changes viewer").toContain("No changes yet");
          await press({ key: "Escape" });
          await press({ key: "`", code: "Backquote", ctrlKey: true }); await settleDom();
          expect.soft(toastEl()?.textContent ?? "", "Ctrl+` no toast").not.toContain("Open a session");
          expect.soft(tabIds(), "Ctrl+` tab").toContain(`terminal:${OTHER_ID}`);
          expect.soft(tabIds(), "Ctrl+` not the shown session's").not.toContain(`terminal:${ID}`);
        });
      } finally {
        restore();
      }
    });

    it("GH-1278 S1: a fresh load on the New session tab acts for its project; a project without a session hides the actions", async () => {
      localStorage.setItem("claude-ui.layout", MAINTERM);
      localStorage.setItem("claude-ui.paneTabs", JSON.stringify({ side: "files" }));
      location.hash = "#new";
      const restore = await remount({ "session.list": { sessions: [session], projects: ["/p/demo", "/p/other"] }, "session.subscribe": bySess, ...lists });
      try {
        await withPopups(async () => {
          await openNewTab();
          await pickSide(/files/i);
          q("popup-open")!.click(); await settleDom();
          expect.soft(opened[0] ?? "", "pop-out Files").toContain(encodeURIComponent(ID));
          await press({ key: "`", code: "Backquote", ctrlKey: true }); await settleDom();
          expect.soft(tabIds(), "Ctrl+` tab").toContain(`terminal:${ID}`);
          await hashTo("new");
          await pickProject("Oother/p/other");
          expect.soft(q("popup-open"), "no pop-out without a session of the folder").toBeNull();
          expect.soft(q("open-in-tab"), "no Open in tab").toBeNull();
          await press({ key: "`", code: "Backquote", ctrlKey: true }); await settleDom();
          expect.soft(toastEl()?.textContent ?? "", "Ctrl+` toast").toContain("Open a session to show Terminal.");
          expect.soft(location.hash, "stays on New session").toBe("#new");
        });
      } finally {
        restore();
      }
    });
  });
});

describe("GH-395 Plan pane", () => {
  const OTHER = "99999999-8888-7777-6666-555555555555";
  const other: SessionListItem = { ...session, id: OTHER, cwd: "/p/demo", title: "Other" };
  const two = { sessions: [session, other], projects: ["/p/demo"] };
  const bySess = (m: { sessionId: string }) => ({ logEpoch: "e1", session: m.sessionId === OTHER ? other : session });
  const hashTo = async (id: string) => {
    await act(async () => {
      location.hash = `#${id}`;
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
  };
  const planPart = (id = "plan1", plan = "# Plan\n\n1. do **it**") => ({ type: "tool_call", id, toolUseId: id, tool: "ExitPlanMode", input: { plan }, status: "done" });
  const permPart = { type: "permission_request", id: "perm1", requestId: "r1", toolUseId: "plan1", tool: "ExitPlanMode", input: { plan: "# Plan" }, suggestions: [], settled: false };
  const sendPart = (sessionId: string, seq: number, part: unknown) => act(async () => emit({ type: "event", sessionId, seq, part }));
  const sideTabs = () => [...el.querySelectorAll<HTMLElement>('[data-testid="side-panel"] [data-testid^="pane-"]')].map((b) => b.getAttribute("data-testid"));

  it("the Plan tab appears in the side panel only while the current session has a plan, after Files", async () => {
    const restore = await remount({ "session.list": two, "session.subscribe": bySess });
    try {
      expect(sideTabs()).not.toContain("pane-plan");
      await sendPart(ID, 1, planPart());
      const tabs = sideTabs();
      expect(tabs).toContain("pane-plan");
      expect(tabs.indexOf("pane-plan")).toBeGreaterThan(tabs.indexOf("pane-files"));
      await hashTo(OTHER);
      expect(sideTabs()).not.toContain("pane-plan");
      await hashTo(ID);
      expect(sideTabs()).toContain("pane-plan");
    } finally {
      restore();
    }
  });

  it("the Plan tab appears for a plan only in the snapshot aux", async () => {
    const withAux = { logEpoch: "e1", session, seq: 1, snapshot: { heads: [], attentionSeq: 0, page: { parts: [] }, aux: [{ part: planPart("old", "# Old call"), pos: 1 }] } };
    const restore = await remount({ "session.subscribe": withAux });
    try {
      expect(sideTabs()).toContain("pane-plan");
      await pickSide(/plan/i);
      expect(q("plan-pane")!.textContent).toContain("Old call");
    } finally {
      restore();
    }
  });

  it("the Plan tab shows the plan the model wrote to its plan file when ExitPlanMode has an empty input (Claude Code 2.1.294)", async () => {
    await sendPart(ID, 1, { type: "tool_call", id: "w", toolUseId: "w", tool: "Write", input: { file_path: "/home/user/.claude/plans/p.md", content: "# Plan from the file" }, status: "done" });
    expect(sideTabs()).not.toContain("pane-plan");
    await sendPart(ID, 2, planPart("exit", ""));
    await sendPart(ID, 3, { ...planPart("exit", ""), input: {} });
    expect(sideTabs()).toContain("pane-plan");
    await pickSide(/plan/i);
    expect(q("plan-pane")!.textContent).toContain("Plan from the file");
  });

  it("Go to request in the Plan pane focuses the plan permission panel of the session", async () => {
    await sendPart(ID, 1, planPart());
    await sendPart(ID, 2, permPart);
    await pickSide(/plan/i);
    expect(q("plan-waiting")!.textContent).toContain("Waiting for your answer");
    // jsdom has no layout: every element counts as visible.
    const spy = vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as never);
    try {
      await clickId("plan-go-to-request");
      await (new Promise((r) => setTimeout(r, 50))); await settleDom();
      expect(q("permission-panel")!.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).toBe(q("plan-open"));
    } finally {
      spy.mockRestore();
    }
  });

  it("narrow: the pane switcher lists Plan while a plan exists and selecting it shows the plan", async () => {
    width = 800;
    await sendPart(ID, 1, planPart());
    expect(q("pane-plan")).not.toBeNull();
    await clickId("pane-plan");
    expect(q("plan-pane")!.textContent).toContain("Plan");
    expect(q("pane-plan")!.getAttribute("aria-selected")).toBe("true");
  });

  // --- the Plan tab in the main area ---
  const REF = `plan:${ID}`;
  const REF2 = `plan:${OTHER}`;
  const MAIN = JSON.stringify({ side: "right", areas: { side: ["changes", "files", "graph"], bottom: ["terminal"], main: ["plan"] } });
  const subs = (id: string) => sent.filter((m) => m.type === "session.subscribe" && (m as unknown as { sessionId: string }).sessionId === id) as unknown as { sessionId: string; background?: boolean }[];
  const unsubs = (id: string) => sent.filter((m) => m.type === "session.unsubscribe" && (m as unknown as { sessionId: string }).sessionId === id);
  const tabIds = () => [...el.querySelectorAll<HTMLElement>('[data-testid="tab"]')].map((t) => t.dataset.tabId);
  const stripTab = (id: string) => el.querySelector<HTMLElement>(`[data-tab-id="${id}"]`)!;
  const ctxMenu = (target: Element) => act(async () => void target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })));
  const menuItem = (id: string) => document.querySelector<HTMLElement>(`[data-testid="tab-menu-${id}"]`)!;
  const undoToast = () => act(async () => [...toastEl()!.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Undo")!.click());
  const layoutNow = () => JSON.parse(localStorage.getItem("claude-ui.layout") ?? "null") as { areas: { side: string[]; main: string[] } } | null;
  const bodyOf = (ref: string) => el.querySelector<HTMLElement>(`[data-pane-tab-body="${ref}"]`);
  /** Mounts with the stored layout, tabs and hash, and both sessions (the plan of `ID` and `OTHER` come as events). */
  async function mountMain(opts: { tabs: string[]; hash?: string; layout?: string; pinned?: string[]; list?: typeof two; extra?: Record<string, unknown> }) {
    localStorage.setItem("claude-ui.layout", opts.layout ?? MAIN);
    localStorage.setItem("claude-ui.tabs", JSON.stringify(opts.tabs));
    if (opts.pinned) localStorage.setItem("claude-ui.pinned-tabs", JSON.stringify(opts.pinned));
    location.hash = opts.hash ?? `#${encodeURIComponent(opts.tabs[0]!)}`;
    sent.length = 0;
    return remount({ "session.list": opts.list ?? two, "session.subscribe": bySess, ...opts.extra });
  }
  const visible = () => vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as never);

  it("Move to main area from the Plan tab menu opens \"Plan · <title>\" right of its session tab, focused; Open in tab again focuses the same tab", async () => {
    const restore = await mountMain({ tabs: [ID, OTHER], layout: JSON.stringify({ side: "right", areas: { side: ["changes", "files", "graph", "plan"], bottom: ["terminal"], main: [] } }) });
    const spy = visible();
    try {
      await sendPart(ID, 1, planPart());
      el.querySelector('[data-pane-tab="plan"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 4, clientY: 4 })); await settleDom();
      document.querySelector<HTMLElement>('[data-testid="pane-move-main"]')!.click(); await settleDom();
      await (new Promise((r) => setTimeout(r, 50))); await settleDom();
      expect(tabIds()).toEqual([ID, REF, OTHER]);
      expect(stripTab(REF).textContent).toContain("Plan · Demo");
      expect(location.hash).toBe(`#plan%3A${ID}`);
      expect(document.activeElement).toBe(stripTab(REF).querySelector('[role="tab"]'));
      expect(layoutNow()!.areas.main).toEqual(["plan"]);
      expect(sideTabs()).not.toContain("pane-plan");
      // The plan card's Open in tab: the same tab, no second one.
      await clickId("plan-open-tab");
      expect(tabIds().filter((t) => t === REF)).toHaveLength(1);
    } finally {
      spy.mockRestore();
      restore();
    }
  });

  it.each([
    ["the Plan dock tab", undefined],
    ["the plan tab in the main area, with home main", { tabs: [ID, OTHER] }],
  ] as [string, { tabs: string[] } | undefined][])("Open in tab on the ExitPlanMode card reveals %s", async (_name, main) => {
    const restore = main ? await mountMain(main) : undefined;
    try {
      await sendPart(ID, 1, planPart());
      if (main) expect(sideTabs()).not.toContain("pane-plan");
      else await pickSide(/changes/i);
      await clickId("plan-open-tab");
      if (main) {
        expect(tabIds()).toEqual([ID, REF, OTHER]);
        expect(bodyOf(REF)!.textContent).toContain("do it");
      } else expect(sideTab()).toMatch(/plan/i);
    } finally {
      restore?.();
    }
  });

  it("Activating a plan tab makes its session current: the side panel shows that session's changes; the plan takes the active split", async () => {
    localStorage.setItem("claude-ui.split", JSON.stringify({ dir: "row", ids: [ID, OTHER], at: 1, ratio: 0.5 }));
    saveDiffMode("session");
    const restore = await mountMain({ tabs: [ID, OTHER, REF2], hash: `#${ID}` });
    try {
      await sendPart(OTHER, 1, { type: "tool_call", id: "e1", toolUseId: "e1", tool: "Edit", input: { file_path: "/p/demo/a.ts", old_string: "a", new_string: "b" }, status: "done" });
      await sendPart(OTHER, 2, { type: "tool_result", id: "e1:result", toolUseId: "e1", output: "ok", isError: false });
      expect(q("pane-changes")!.textContent).not.toContain("1");
      await hashTo(`plan%3A${OTHER}`);
      expect(location.hash).toBe(`#plan%3A${OTHER}`);
      expect(q("pane-changes")!.textContent).toContain("1");
      expect(el.querySelectorAll('[data-testid="split"]')).toHaveLength(2);
      // The sidebar shows the owner's row as the current one.
      expect(el.querySelector('[data-testid="sidebar"] [aria-current="page"]')?.textContent).toContain("Other");
    } finally {
      restore();
    }
  });

  it("A plan tab keeps showing its own session's plan while another session is active", async () => {
    const restore = await mountMain({ tabs: [ID, OTHER, REF], hash: `#${OTHER}` });
    try {
      await sendPart(ID, 1, planPart("a", "# Plan of Demo"));
      await sendPart(OTHER, 1, planPart("b", "# Plan of Other"));
      expect(bodyOf(REF)!.textContent).toContain("Plan of Demo");
      expect(bodyOf(REF)!.textContent).not.toContain("Plan of Other");
      expect(sideTabs()).not.toContain("pane-plan");
      await press({ key: "k", code: "KeyK", ctrlKey: true });
      paletteRow("Reset layout")!.click(); await settleDom();
      expect(toastEl()!.textContent).toContain("Closed 1 Plan tab");
    } finally {
      restore();
    }
  });

  it("Move Plan to side panel from a plan tab closes all plan tabs with \"Closed 2 Plan tabs\"; Undo restores the main home and the tabs", async () => {
    const restore = await mountMain({ tabs: [ID, REF, OTHER, REF2], hash: `#plan%3A${ID}` });
    try {
      await sendPart(ID, 1, planPart());
      await sendPart(OTHER, 1, planPart("b"));
      await ctxMenu(stripTab(REF));
      menuItem("moveSide").click(); await settleDom();
      expect(toastEl()!.textContent).toContain("Closed 2 Plan tabs");
      expect(tabIds()).toEqual([ID, OTHER]);
      expect(layoutNow()?.areas.main ?? []).toEqual([]);
      expect(sideTabs()).toContain("pane-plan");
      await undoToast();
      expect(layoutNow()!.areas.main).toEqual(["plan"]);
      expect(tabIds()).toEqual([ID, REF, OTHER, REF2]);
      // No stray close after the Undo.
      await (new Promise((r) => setTimeout(r, 50))); await settleDom();
      expect(tabIds()).toEqual([ID, REF, OTHER, REF2]);
    } finally {
      restore();
    }
  });

  it("Reload restores plan tabs, order, pin and the active plan tab from the hash; its owner without a tab is subscribed once with background: true", async () => {
    const restore = await mountMain({ tabs: [REF], hash: `#plan%3A${ID}`, pinned: [REF] });
    try {
      await (new Promise((r) => setTimeout(r, 30))); await settleDom();
      expect(tabIds()).toEqual([REF]);
      expect(stripTab(REF).hasAttribute("data-pinned")).toBe(true);
      expect(stripTab(REF).querySelector('[role="tab"]')!.getAttribute("aria-selected")).toBe("true");
      expect(location.hash).toBe(`#plan%3A${ID}`);
      // Double subscribe guard: the owner is followed once, without a CLI hold.
      expect(subs(ID)).toHaveLength(1);
      expect(subs(ID)[0]!.background).toBe(true);
      await sendPart(ID, 1, planPart("a", "# Restored plan"));
      expect(bodyOf(REF)!.textContent).toContain("Restored plan");
      // A list refresh and a reconnect resubscribe the one view, still in the background.
      await sessionsChanged({}); await settleDom();
      await (new Promise((r) => setTimeout(r, 30))); await settleDom();
      expect(subs(ID).filter((m) => !m.background)).toEqual([]);
    } finally {
      restore();
    }
  });

  it.each([
    ["A subscribe error ends Loading plan… with a message", Object.assign(new Error("boom"), { code: "failed" }), true],
    ["A dropped subscription", new Error("disconnected"), false],
  ] as const)("%s of a plan tab's owner is asked again after a reconnect", async (_name, rejection, showsFailed) => {
    let broken = true;
    const restore = await mountMain({
      tabs: [REF],
      hash: `#plan%3A${ID}`,
      extra: { "session.subscribe": async (m: { sessionId: string }) => (broken ? Promise.reject(rejection) : bySess(m)) },
    });
    try {
      await (new Promise((r) => setTimeout(r, 30))); await settleDom();
      if (showsFailed) expect(bodyOf(REF)!.querySelector('[data-testid="plan-failed"]')).not.toBeNull();
      broken = false;
      await setStatus("reconnecting"); await settleDom();
      await setStatus("connected"); await settleDom();
      await (new Promise((r) => setTimeout(r, 30))); await settleDom();
      expect(subs(ID).length).toBeGreaterThanOrEqual(2);
      await sendPart(ID, 1, planPart());
      expect(bodyOf(REF)!.textContent).toContain("do it");
      if (showsFailed) expect(bodyOf(REF)!.querySelector('[data-testid="plan-failed"]')).toBeNull();
    } finally {
      restore();
    }
  });

  it("Move plan to main area from the palette without a plan says so in a toast", async () => {
    const restore = await mountMain({ tabs: [ID], layout: JSON.stringify({ side: "right", areas: { side: ["changes", "files", "graph", "plan"], bottom: ["terminal"], main: [] } }) });
    try {
      await press({ key: "k", code: "KeyK", ctrlKey: true });
      const row = paletteRow("Move plan to main area")!;
      row.click(); await settleDom();
      expect(toastEl()!.textContent).toContain("Plan moved to the main area");
      expect(layoutNow()!.areas.main).toEqual(["plan"]);
    } finally {
      restore();
    }
  });

  it("Closing the owner's session tab keeps the plan tab and follows the owner in the background; closing the plan tab then drops a closed owner", async () => {
    const closedList = { sessions: [{ ...session, state: "closed" as const }, other], projects: ["/p/demo"] };
    const restore = await mountMain({ tabs: [ID, REF], hash: `#${ID}`, list: closedList as never });
    try {
      await (new Promise((r) => setTimeout(r, 30))); await settleDom();
      sent.length = 0;
      stripTab(ID).querySelector<HTMLElement>('[data-testid="tab-close"]')!.click(); await settleDom();
      expect(tabIds()).toEqual([REF]);
      await (new Promise((r) => setTimeout(r, 30))); await settleDom();
      expect(unsubs(ID)).toHaveLength(0);
      expect(subs(ID).every((m) => m.background)).toBe(true);
      expect(subs(ID).length).toBeGreaterThan(0);
      stripTab(REF).querySelector<HTMLElement>('[data-testid="tab-close"]')!.click(); await settleDom();
      await (new Promise((r) => setTimeout(r, 30))); await settleDom();
      expect(tabIds()).toEqual([]);
      expect(unsubs(ID).length).toBeGreaterThan(0);
    } finally {
      restore();
    }
  });

  it("Deleting the session closes its plan tab; a session whose project was removed closes its plan tab", async () => {
    const restore = await mountMain({ tabs: [ID, REF, OTHER, REF2], hash: `#plan%3A${ID}` });
    try {
      await sessionsChanged({ deleted: ID }); await settleDom();
      expect(tabIds()).toEqual([OTHER, REF2]);
      expect(location.hash).not.toContain(ID);
      replies["session.list"] = { sessions: [], projects: [] };
      await sessionsChanged({}); await settleDom();
      await (new Promise((r) => setTimeout(r, 30))); await settleDom();
      expect(tabIds()).toEqual([]);
    } finally {
      restore();
    }
  });

  it("Plan tab menu: Close others, Pin, Go to session; Split right and down are enabled (GH-398)", async () => {
    const restore = await mountMain({ tabs: [ID, REF, OTHER], hash: `#plan%3A${ID}` });
    try {
      await ctxMenu(stripTab(REF));
      expect(menuItem("splitRight").hasAttribute("data-disabled")).toBe(false);
      expect(menuItem("splitDown").hasAttribute("data-disabled")).toBe(false);
      expect(document.querySelector('[data-testid="tab-menu-copyId"]')).toBeNull();
      menuItem("pin").click(); await settleDom();
      expect(stripTab(REF).hasAttribute("data-pinned")).toBe(true);
      await ctxMenu(stripTab(REF));
      menuItem("goToSession").click(); await settleDom();
      expect(location.hash).toBe(`#${ID}`);
      await ctxMenu(stripTab(REF));
      menuItem("closeOthers").click(); await settleDom();
      expect(tabIds()).toEqual([REF]);
    } finally {
      restore();
    }
  });

  it("Narrow: with home main the Plan switcher entry opens and focuses the plan tab; leaving it by Session returns to the session", async () => {
    width = 800;
    const restore = await mountMain({ tabs: [ID], hash: `#${ID}` });
    const spy = visible();
    try {
      await sendPart(ID, 1, planPart());
      expect(q("pane-plan")).not.toBeNull();
      await clickId("pane-plan");
      expect(location.hash).toBe(`#plan%3A${ID}`);
      expect(q("pane-plan")!.getAttribute("aria-selected")).toBe("true");
      await clickId("pane-session");
      expect(location.hash).toBe(`#${ID}`);
    } finally {
      spy.mockRestore();
      restore();
    }
  });

  it("Stored layout and tabs without plan or main load with the default; a stored plan tab while Plan's home is the side panel closes silently", async () => {
    const old = JSON.stringify({ side: "left", areas: { side: ["files", "changes", "graph"], bottom: ["terminal"] } });
    const restore = await mountMain({ tabs: [ID, REF], layout: old });
    try {
      await (new Promise((r) => setTimeout(r, 30))); await settleDom();
      expect(tabIds()).toEqual([ID]);
      expect(toastEl()).toBeNull();
      await sendPart(ID, 1, planPart());
      expect(sideTabs().at(-1)).toBe("pane-plan");
    } finally {
      restore();
    }
  });

  it("Clean up: the archived rule closes a plan tab of an archived owner; Close idle tabs does not", async () => {
    const archived = { sessions: [{ ...session, archived: true }, other], projects: ["/p/demo"] };
    const restore = await mountMain({ tabs: [REF, OTHER], hash: `#${OTHER}`, list: archived as never });
    try {
      await (new Promise((r) => setTimeout(r, 30))); await settleDom();
      await ctxMenu(stripTab(OTHER));
      document.querySelector<HTMLElement>('[data-testid="tab-menu-cleanup"]')!.click(); await settleDom();
      const items = () => [...document.querySelectorAll<HTMLElement>('[data-testid="tab-cleanup-menu"] [role="menuitem"]')];
      const idle = items().find((x) => /idle/i.test(x.textContent ?? ""))!;
      expect(idle.hasAttribute("data-disabled")).toBe(true);
      expect(tabIds()).toContain(REF);
      await ctxMenu(stripTab(OTHER));
      document.querySelector<HTMLElement>('[data-testid="tab-menu-cleanup"]')!.click(); await settleDom();
      const arch = items().find((x) => /archived/i.test(x.textContent ?? ""))!;
      arch.click(); await settleDom();
      expect(tabIds()).not.toContain(REF);
    } finally {
      restore();
    }
  });
});

describe("GH-396 Files and Git graph in the main area", () => {
  const SAME = "99999999-8888-7777-6666-555555555555";
  const OTHERP = "aaaaaaaa-8888-7777-6666-555555555555";
  const same: SessionListItem = { ...session, id: SAME, cwd: "/p/demo", title: "Same" };
  const elsewhere: SessionListItem = { ...session, id: OTHERP, cwd: "/p/other", title: "Elsewhere" };
  const list3 = { sessions: [session, same, elsewhere], projects: ["/p/demo", "/p/other"], worktrees: { "/p/demo": [{ path: "/p/demo", branch: "main", main: true }], "/p/other": [{ path: "/p/other", branch: "main", main: true }] } };
  const FILES = `files:${ID}`;
  const GRAPH = `graph:${ID}`;
  const FILES_O = `files:${OTHERP}`;
  const bySess = (m: { sessionId: string }) => ({ logEpoch: "e1", session: [session, same, elsewhere].find((s) => s.id === m.sessionId) ?? session });
  const gitReplies = { "git.repos": (m: { cwd: string }) => ({ repos: [{ path: m.cwd, rel: "", kind: "main", branch: "main" }] }), "git.status": { status: { branch: "main", added: 0, removed: 0, refs: "s1" } }, "git.refs": { refs: "s1" }, "git.log": { log: { commits: [], more: false, branches: ["refs/heads/main"], refs: "s1", head: "refs/heads/main" } } };
  const HOME_MAIN = JSON.stringify({ side: "right", areas: { side: ["changes"], bottom: ["terminal"], main: ["plan", "files", "graph"] } });
  const tabIds = () => [...el.querySelectorAll<HTMLElement>('[data-testid="tab"]')].map((t) => t.dataset.tabId);
  const stripTab = (id: string) => el.querySelector<HTMLElement>(`[data-tab-id="${id}"]`)!;
  const bodyOf = (ref: string) => el.querySelector<HTMLElement>(`[data-pane-tab-body="${ref}"]`);
  const sideTabs = () => [...el.querySelectorAll<HTMLElement>('[data-testid="side-panel"] [data-testid^="pane-"]')].map((b) => b.getAttribute("data-testid"));
  const undoToast = () => act(async () => [...toastEl()!.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Undo")!.click());
  const layoutNow = () => JSON.parse(localStorage.getItem("claude-ui.layout") ?? "null") as { areas: { side: string[]; main: string[] } } | null;
  const hashTo = async (id: string) =>
    act(async () => {
      location.hash = `#${id}`;
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
  const palette = async (title: string) => {
    await press({ key: "k", code: "KeyK", ctrlKey: true });
    const row = [...document.querySelectorAll<HTMLElement>('[data-testid="palette"] [role="option"]')].find((o) => o.textContent?.trim().startsWith(title));
    expect(row, title).toBeDefined();
    row!.click(); await settleDom();
  };
  const visible = () => vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as never);
  const E = { key: "E", code: "KeyE", ctrlKey: true, shiftKey: true };
  const H = { key: "H", code: "KeyH", ctrlKey: true, shiftKey: true };
  const fsLists = () => (sent as unknown as { type: string; path?: string }[]).filter((m) => m.type === "fs.list");
  async function mount(o: { tabs: string[]; hash?: string; layout?: string; git?: boolean; list?: unknown; pinned?: string[]; extra?: Record<string, unknown> }) {
    if (o.layout) localStorage.setItem("claude-ui.layout", o.layout);
    localStorage.setItem("claude-ui.tabs", JSON.stringify(o.tabs));
    if (o.pinned) localStorage.setItem("claude-ui.pinned-tabs", JSON.stringify(o.pinned));
    location.hash = `#${encodeURIComponent(o.hash ?? o.tabs[0]!)}`;
    sent.length = 0;
    const undo = await remount({ "session.list": o.list ?? { sessions: [session, same, elsewhere], projects: ["/p/demo", "/p/other"] }, "session.subscribe": bySess, ...(o.git ? gitReplies : {}), ...o.extra });
    return () => (undo(), void Object.keys(gitReplies).forEach((k) => delete replies[k]));
  }

  it("Move to main area from the Files dock tab menu opens \"Files · demo\" right of the session tab with the focus; the side panel has no Files tab", async () => {
    const restore = await mount({ tabs: [ID, SAME] });
    const spy = visible();
    try {
      await ctx(el.querySelector('[data-pane-tab="files"]')!);
      document.querySelector<HTMLElement>('[data-testid="pane-move-main"]')!.click(); await settleDom();
      await settle();
      expect(tabIds()).toEqual([ID, FILES, SAME]);
      expect(stripTab(FILES).textContent).toContain("Files · demo");
      expect(document.activeElement).toBe(stripTab(FILES).querySelector('[role="tab"]'));
      expect(sideTabs()).not.toContain("pane-files");
      expect(layoutNow()!.areas.main).toEqual(["files"]);
    } finally {
      spy.mockRestore();
      restore();
    }
  });

  it("Move git graph to main area from the palette opens \"Git graph · demo\"; the stored layout has files and graph in main", async () => {
    const restore = await mount({ tabs: [ID], git: true, list: list3 });
    try {
      await settle();
      await palette("Move git graph to main area");
      await settle();
      expect(tabIds()).toEqual([ID, GRAPH]);
      expect(stripTab(GRAPH).textContent).toContain("Git graph · demo");
      await palette("Move files to main area");
      await settle();
      expect(layoutNow()!.areas.main).toEqual(["graph", "files"]);
      expect(tabIds()).toEqual([ID, FILES, GRAPH]);
    } finally {
      restore();
    }
  });

  it("Ctrl+Shift+E with home main opens the current session's Files tab; again focuses the same tab; a second session in the same folder focuses it (one tab per folder); another folder opens a second tab", async () => {
    const restore = await mount({ tabs: [ID, SAME, OTHERP], layout: HOME_MAIN });
    try {
      await press(E);
      expect(tabIds()).toEqual([ID, FILES, SAME, OTHERP]);
      expect(location.hash).toBe(`#files%3A${ID}`);
      await press(E);
      expect(tabIds().filter((t) => t === FILES)).toHaveLength(1);
      await hashTo(SAME);
      await press(E);
      expect(tabIds().filter((t) => t?.startsWith("files:"))).toEqual([FILES]);
      expect(location.hash).toBe(`#files%3A${ID}`);
      await hashTo(OTHERP);
      await press(E);
      expect(tabIds().filter((t) => t?.startsWith("files:"))).toEqual([FILES, FILES_O]);
      expect(stripTab(FILES_O).textContent).toContain("Files · other");
    } finally {
      restore();
    }
  });

  it("Ctrl+Shift+H with home main opens or focuses the Git graph tab; Ctrl+\\ hides the tree of a Files tab that shows", async () => {
    const restore = await mount({ tabs: [ID], layout: HOME_MAIN, git: true, list: list3 });
    try {
      await settle();
      await press(H);
      await settle();
      expect(tabIds()).toEqual([ID, GRAPH]);
      await press(H);
      expect(tabIds().filter((t) => t === GRAPH)).toHaveLength(1);
      expect(bodyOf(GRAPH)!.querySelector('[data-testid="graph-panel"]')).not.toBeNull();
      await press(E);
      expect(location.hash).toBe(`#files%3A${ID}`);
      expect(bodyOf(FILES)!.querySelector('[data-testid="file-tree"]')).not.toBeNull();
      await press({ key: "\\", ctrlKey: true });
      expect(bodyOf(FILES)!.querySelector('[data-testid="file-tree"]')).toBeNull();
      await press({ key: "\\", ctrlKey: true });
      expect(bodyOf(FILES)!.querySelector('[data-testid="file-tree"]')).not.toBeNull();
    } finally {
      restore();
    }
  });

  it("Quick open and the file popup's Open in editor open the file in the current session's Files tab (openPath reaches only that tab)", async () => {
    const restore = await mount({ tabs: [ID, SAME, OTHERP], layout: HOME_MAIN });
    try {
      replies["fs.search"] = { paths: ["src/app.ts"] };
      await press({ key: "k", code: "KeyK", ctrlKey: true });
      const input = document.querySelector<HTMLInputElement>('[data-testid="palette-input"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "app");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => {});
      document.querySelector<HTMLElement>('[data-id="file:src/app.ts"]')!.click(); await settleDom();
      await settle();
      expect(tabIds()).toEqual([ID, FILES, SAME, OTHERP]);
      expect(location.hash).toBe(`#files%3A${ID}`);
      expect(sent.some((m) => (m as unknown as { path?: string }).path === "/p/demo/src/app.ts" && m.type === "fs.read")).toBe(true);
      expect(bodyOf(FILES)!.textContent).toContain("app.ts");
    } finally {
      replies["fs.search"] = { paths: [] };
      restore();
    }
  });

  it("Show changes from the Files tab reveals Changes of the tab's owner in the side panel", async () => {
    const restore = await mount({ tabs: [ID, FILES], layout: HOME_MAIN, hash: FILES });
    try {
      expect(location.hash).toBe(`#files%3A${ID}`);
      await press({ key: "G", code: "KeyG", ctrlKey: true, shiftKey: true });
      expect(sideTab()).toMatch(/changes/i);
      expect(sideTabs()).not.toContain("pane-files");
    } finally {
      restore();
    }
  });

  it("On New session and Focus, Ctrl+Shift+E opens the Files tab of the session shown last; with no session shown yet it toasts \"Open a session to show Files.\"", async () => {
    const restore = await mount({ tabs: [ID, "new"], layout: HOME_MAIN, hash: ID });
    try {
      await settle();
      await hashTo("new");
      await press(E);
      expect(tabIds()).toContain(FILES);
      expect(location.hash).toBe(`#files%3A${ID}`);
    } finally {
      restore();
    }
    const restore2 = await mount({ tabs: ["new"], layout: HOME_MAIN, hash: "new", list: { sessions: [], projects: ["/p/demo"] } });
    try {
      await press(E);
      expect(toastEl()!.textContent).toContain("Open a session to show Files.");
    } finally {
      restore2();
    }
  });

  it("A hidden Files tab keeps its tree and editor tabs: switching to another session's tab and back sends no new fs.list for the open folders and shows the same file", async () => {
    const restore = await mount({ tabs: [ID, FILES, OTHERP], layout: HOME_MAIN, hash: FILES });
    try {
      await settle();
      replies["fs.search"] = { paths: [] };
      // Open a file in the tab through the palette's file search.
      replies["fs.search"] = { paths: ["a.ts"] };
      await press({ key: "k", code: "KeyK", ctrlKey: true });
      const input = document.querySelector<HTMLInputElement>('[data-testid="palette-input"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "a");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => {});
      document.querySelector<HTMLElement>('[data-id="file:a.ts"]')!.click(); await settleDom();
      await settle();
      expect(bodyOf(FILES)!.textContent).toContain("a.ts");
      const before = fsLists().length;
      await hashTo(OTHERP);
      expect(bodyOf(FILES)!.className).toContain("hidden");
      await hashTo(FILES.replace(":", "%3A"));
      await settle();
      expect(bodyOf(FILES)!.className).not.toContain("hidden");
      expect(bodyOf(FILES)!.textContent).toContain("a.ts");
      expect(fsLists().length).toBe(before);
    } finally {
      replies["fs.search"] = { paths: [] };
      restore();
    }
  });

  it("A hidden Git graph tab keeps its loaded graph: no new git.log after a round trip when git.refs is unchanged", async () => {
    const restore = await mount({ tabs: [ID, GRAPH, SAME], layout: HOME_MAIN, hash: GRAPH, git: true, list: list3 });
    try {
      await settle();
      const logs = () => (sent as unknown as { type: string }[]).filter((m) => m.type === "git.log").length;
      const n = logs();
      expect(n).toBeGreaterThan(0);
      await hashTo(SAME);
      expect(bodyOf(GRAPH)!.className).toContain("hidden");
      await hashTo(GRAPH.replace(":", "%3A"));
      await settle();
      expect(bodyOf(GRAPH)!.className).not.toContain("hidden");
      expect(logs()).toBe(n);
    } finally {
      restore();
    }
  });

  it("While two sessions are split, activating a Git graph tab shows it alone (no split) and the next session tab brings the split back", async () => {
    localStorage.setItem("claude-ui.split", JSON.stringify({ dir: "row", ids: [ID, SAME], at: 1, ratio: 0.5 }));
    const restore = await mount({ tabs: [ID, SAME, GRAPH], layout: HOME_MAIN, hash: ID, git: true, list: list3 });
    try {
      await settle();
      expect(el.querySelectorAll("[data-split]")).toHaveLength(1);
      await hashTo(GRAPH.replace(":", "%3A"));
      expect(el.querySelectorAll("[data-split]")).toHaveLength(0);
      await hashTo(ID);
      expect(el.querySelectorAll("[data-split]")).toHaveLength(1);
    } finally {
      restore();
    }
  });

  it("Move Files to side panel from a files tab closes all files tabs with \"Closed 2 Files tabs\"; Undo restores the main home and the tabs", async () => {
    const restore = await mount({ tabs: [ID, FILES, OTHERP, FILES_O], layout: HOME_MAIN, hash: FILES });
    try {
      await ctx(stripTab(FILES));
      document.querySelector<HTMLElement>('[data-testid="tab-menu-moveSide"]')!.click(); await settleDom();
      expect(toastEl()!.textContent).toContain("Closed 2 Files tabs");
      expect(tabIds()).toEqual([ID, OTHERP]);
      expect(layoutNow()!.areas.main).not.toContain("files");
      expect(sideTabs()).toContain("pane-files");
      await undoToast();
      expect(layoutNow()!.areas.main).toContain("files");
      expect(tabIds()).toEqual([ID, FILES, OTHERP, FILES_O]);
      await settle();
      expect(tabIds()).toEqual([ID, FILES, OTHERP, FILES_O]);
    } finally {
      restore();
    }
  });

  it("Changes never reaches the main area: no Move to main area in its dock menus or the palette; a stored layout with changes in main keeps it in the side panel", async () => {
    const restore = await mount({ tabs: [ID], layout: JSON.stringify({ side: "right", areas: { side: [], bottom: ["terminal"], main: ["changes", "files"] } }) });
    try {
      expect(sideTabs()).toContain("pane-changes");
      await ctx(el.querySelector('[data-pane-tab="changes"]')!);
      expect(document.querySelector('[data-testid="pane-move-main"]')).toBeNull();
      await press({ key: "Escape" });
      await press({ key: "k", code: "KeyK", ctrlKey: true });
      const titles = [...document.querySelectorAll<HTMLElement>('[data-testid="palette"] [role="option"]')].map((o) => o.textContent?.trim() ?? "");
      expect(titles.some((t) => /move changes/i.test(t))).toBe(false);
      expect(titles.some((t) => t.startsWith("Move files to side panel"))).toBe(true);
    } finally {
      restore();
    }
  });

  it("Reset layout returns Plan, Files and Git graph to the side panel and closes plan, files and graph tabs with \"Closed 3 pane tabs\"; Undo brings them back", async () => {
    const PLAN = `plan:${ID}`;
    const restore = await mount({ tabs: [ID, PLAN, FILES, GRAPH], layout: HOME_MAIN, git: true, list: list3 });
    try {
      await settle();
      await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "tool_call", id: "plan1", toolUseId: "plan1", tool: "ExitPlanMode", input: { plan: "# Plan\n\n1. do **it**" }, status: "done" } }); await settleDom();
      await palette("Reset layout");
      expect(tabIds()).toEqual([ID]);
      expect(toastEl()!.textContent).toContain("Closed 3 pane tabs");
      expect(localStorage.getItem("claude-ui.layout")).toBeNull();
      expect(sideTabs()).toContain("pane-files");
      expect(sideTabs()).toContain("pane-plan");
      await undoToast();
      expect(tabIds()).toEqual([ID, PLAN, FILES, GRAPH]);
    } finally {
      restore();
    }
  });

  it("Reload restores files and graph tabs, order, pins and the active tab from the hash; a stored second files tab of the same folder closes silently", async () => {
    const FILES_S = `files:${SAME}`;
    const restore = await mount({ tabs: [ID, FILES, FILES_S, GRAPH], layout: HOME_MAIN, hash: GRAPH, pinned: [GRAPH], git: true, list: list3 });
    try {
      await settle();
      expect(tabIds()).toEqual([GRAPH, ID, FILES]);
      expect(stripTab(GRAPH).hasAttribute("data-pinned")).toBe(true);
      expect(stripTab(GRAPH).querySelector('[role="tab"]')!.getAttribute("aria-selected")).toBe("true");
      expect(location.hash).toBe(`#graph%3A${ID}`);
      expect(toastEl()).toBeNull();
    } finally {
      restore();
    }
  });

  it("Narrow: the pane switcher's Files with home main opens the files tab; Session returns to the session; a restored narrow \"files\" pane reads as session", async () => {
    width = 800;
    localStorage.setItem("claude-ui.pane-tabs", JSON.stringify({ narrow: "files" }));
    const restore = await mount({ tabs: [ID], layout: HOME_MAIN });
    const spy = visible();
    try {
      await settle();
      expect(q("pane-session")!.getAttribute("aria-selected")).toBe("true");
      await clickId("pane-files");
      expect(location.hash).toBe(`#files%3A${ID}`);
      expect(q("pane-files")!.getAttribute("aria-selected")).toBe("true");
      await clickId("pane-session");
      expect(location.hash).toBe(`#${ID}`);
    } finally {
      spy.mockRestore();
      restore();
    }
  });

  it.each([
    ["Plan · Demo", `plan:${ID}`],
    ["Files · demo", FILES],
    ["Git graph · demo", GRAPH],
  ])("Phone switcher lists the \"%s\" row; Delete on it toasts that it closed, with Undo", async (label, ref) => {
    width = 500;
    const all = [ID, `plan:${ID}`, FILES, GRAPH];
    const restore = await mount({ tabs: all, layout: HOME_MAIN, hash: ID, git: true, list: list3 });
    try {
      q("tab-switcher")!.click(); await settleDom();
      const row = [...document.querySelectorAll<HTMLElement>("[role=option]")].find((r) => r.textContent?.includes(label))!;
      expect(row).toBeDefined();
      row.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true })); await settleDom();
      expect(toastEl()!.textContent).toContain(`Closed ${label}`);
      expect(tabIds()).toEqual(all.filter((t) => t !== ref));
      await undoToast();
      expect(tabIds()).toEqual(all);
    } finally {
      restore();
    }
  });

  it("Deleting the owner closes its files and graph tabs; closing the owner's session tab keeps them", async () => {
    const restore = await mount({ tabs: [ID, FILES, GRAPH, OTHERP], layout: HOME_MAIN, hash: ID, git: true, list: list3 });
    try {
      await settle();
      stripTab(ID).querySelector<HTMLElement>('[data-testid="tab-close"]')!.click(); await settleDom();
      expect(tabIds()).toEqual([FILES, GRAPH, OTHERP]);
      await sessionsChanged({ deleted: ID }); await settleDom();
      expect(tabIds()).toEqual([OTHERP]);
    } finally {
      restore();
    }
  });

});

describe("Aside overlay (GH-465)", () => {
  const AS = "99999999-2222-3333-4444-555555555555";
  const asInfo = { ...session, id: AS, title: "which file?" };
  const typeInto = async (text: string) => {
    const box = el.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, text);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    box.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" })); await settleDom();
    await act(async () => {});
  };
  const popup = () => el.querySelector<HTMLElement>("[data-aside-overlay]");
  beforeEach(() => {
    sent.length = 0;
    replies["aside.open"] = { session: asInfo, title: "which file?", from: "q1" };
    replies["aside.close"] = {};
    replies["aside.keep"] = {};
    replies["session.subscribe"] = (m: { sessionId: string }) => ({ logEpoch: "e1", session: m.sessionId === AS ? asInfo : session });
  });
  afterEach(() => (delete replies["aside.open"], delete replies["aside.close"], delete replies["aside.keep"], (replies["session.subscribe"] = { logEpoch: "e1", session })));
  // GH-1264: on a wide screen /btw opens a Popup window; jsdom has none, so the overlay tests run the blocked path.
  let openSpy: ReturnType<typeof vi.spyOn>;
  const fakeWin = (o: { closed?: boolean } = {}) => ({ closed: o.closed ?? false, name: "", location: { replace: vi.fn() }, close: vi.fn(), focus: vi.fn() });
  beforeEach(() => void (openSpy = vi.spyOn(window, "open").mockReturnValue(null)));
  afterEach(() => openSpy.mockRestore());

  it("on a wide screen /btw opens the Aside's Popup window before aside.open is sent, then moves that window to the Aside's popup page; no overlay, no subscribe here", async () => {
    const win = fakeWin();
    let askedBefore: boolean | undefined;
    openSpy.mockImplementation(() => ((askedBefore = sent.some((m) => m.type === "aside.open")), win as never));
    await typeInto("/btw which file?");
    expect(askedBefore).toBe(false);
    expect(openSpy.mock.calls[0]![0]).toBe("/popup?pending=aside&n=which%20file%3F");
    expect(openSpy.mock.calls[0]![2]).toMatch(/^popup,width=\d+,height=\d+,left=\d+,top=\d+$/);
    expect(win.location.replace).toHaveBeenCalledWith(popupUrl(AS, "aside", { aside: { owner: ID, from: "q1", title: "which file?" } }));
    expect(win.name).toBe(`claude-ui-popup:${AS}`);
    expect(popup()).toBeNull();
    expect(sent.some((m) => m.type === "session.subscribe" && (m as { sessionId?: string }).sessionId === AS)).toBe(false);
  });

  it("/btw with the popup window blocked shows the Aside overlay and no blocked toast", async () => {
    await typeInto("/btw which file?");
    expect(openSpy).toHaveBeenCalled();
    expect(popup()?.getAttribute("aria-label")).toBe("Aside: which file?");
    expect(el.textContent).not.toContain("blocked the popup");
  });

  it("aside.open refused: the waiting window closes and the prompt box shows the error", async () => {
    const win = fakeWin();
    openSpy.mockReturnValue(win as never);
    replies["aside.open"] = () => {
      throw Object.assign(new Error("no reply yet"), { code: "aside_unavailable" });
    };
    await typeInto("/btw which file?");
    expect(win.close).toHaveBeenCalled();
    expect(el.querySelector('[data-testid="prompt-error"]')?.textContent).toContain("Aside not opened: no reply yet");
    expect(popup()).toBeNull();
  });

  it("the waiting window closed before aside.open answered: the Aside is discarded", async () => {
    const win = fakeWin({ closed: true });
    openSpy.mockReturnValue(win as never);
    await typeInto("/btw which file?");
    expect(sent.find((m) => m.type === "aside.close")).toMatchObject({ sessionId: AS });
    expect(win.location.replace).not.toHaveBeenCalled();
    expect(popup()).toBeNull();
  });

  it("/btw <question> forks the shown session into a popup that subscribes from the question; nothing is sent as a prompt", async () => {
    await typeInto("/btw which file?");
    expect(sent.find((m) => m.type === "aside.open")).toMatchObject({ sessionId: ID, text: "which file?" });
    expect(sent.some((m) => m.type === "session.prompt")).toBe(false);
    expect(sent.find((m) => m.type === "session.subscribe" && (m as { sessionId?: string }).sessionId === AS)).toMatchObject({ from: "q1" });
    expect(popup()?.getAttribute("aria-label")).toBe("Aside: which file?");
  });

  it("Close sends aside.close and removes the popup", async () => {
    await typeInto("/btw which file?");
    el.querySelector<HTMLElement>("[aria-label='Close aside']")!.click(); await settleDom();
    expect(sent.some((m) => m.type === "aside.close")).toBe(true);
    expect(popup()).toBeNull();
  });

  it("Keep as session sends aside.keep, removes the popup and opens the session as a tab", async () => {
    await typeInto("/btw which file?");
    [...el.querySelectorAll<HTMLElement>("[data-aside-overlay] button")].find((b) => b.textContent?.trim() === "Keep as session")!.click(); await settleDom();
    await act(async () => {});
    expect(sent.some((m) => m.type === "aside.keep")).toBe(true);
    expect(popup()).toBeNull();
    expect(location.hash).toBe(`#${AS}`);
  });

  it("after a reconnect the open popup's Aside resubscribes holding (else the daemon's idle cleanup deletes it); the popup is hidden while another tab is shown and is back with its owner", async () => {
    await typeInto("/btw which file?");
    sent.length = 0;
    await reconnect(); await settleDom();
    await act(async () => {});
    const sub = sent.find((m) => m.type === "session.subscribe" && (m as { sessionId?: string }).sessionId === AS);
    expect(sub).toBeDefined();
    expect(sub).not.toHaveProperty("background");
    await press({ key: "s", code: "KeyS", ctrlKey: true, shiftKey: true });
    expect(popup(), "while another tab shows").toBeNull();
    await press({ key: "1", code: "Digit1", altKey: true });
    expect(popup(), "back with its owner").not.toBeNull();
  });
  it("Quote of a selection in the aside's timeline goes into the aside's prompt box, not the main one", { tags: ["regression"] }, async () => {
    Range.prototype.getBoundingClientRect = () => new DOMRect(100, 200, 80, 20);
    await typeInto("/btw which file?");
    await emit({ type: "event", sessionId: AS, seq: 1, part: { type: "assistant_text", id: "a1", text: "Alpha beta", streaming: false } }); await settleDom();
    (await selectUntilQuoteButton(() => popup()?.querySelector('[data-testid="assistant-text"] p'))).click(); await settleDom();
    expect(popup()!.querySelector<HTMLTextAreaElement>('textarea[aria-label="Prompt"]')!.value).toBe("> Alpha beta\n\n");
    expect(el.querySelector<HTMLTextAreaElement>('[data-testid="session-area"] textarea[aria-label="Prompt"]')!.value).toBe("");
  });
});

describe("GH-397 Terminal in the main area", () => {
  const SAME = "99999999-8888-7777-6666-555555555555";
  const OTHERP = "aaaaaaaa-8888-7777-6666-555555555555";
  const same: SessionListItem = { ...session, id: SAME, cwd: "/p/demo", title: "Same" };
  const elsewhere: SessionListItem = { ...session, id: OTHERP, cwd: "/p/other", title: "Elsewhere" };
  const TERM = `terminal:${ID}`;
  const TERM_O = `terminal:${OTHERP}`;
  const HOME_MAIN = JSON.stringify({ side: "right", areas: { side: ["changes", "files", "graph", "plan"], bottom: [], main: ["terminal"] } });
  const g = globalThis as { __termFocused?: number; __termMade?: number; __termDisposed?: number };
  const tabIds = () => [...el.querySelectorAll<HTMLElement>('[data-testid="tab"]')].map((t) => t.dataset.tabId);
  const stripTab = (id: string) => el.querySelector<HTMLElement>(`[data-tab-id="${id}"]`)!;
  const views = () => [...el.querySelectorAll<HTMLElement>('[data-testid="terminal-view"]')];
  const reqs = (type: string) => (sent as unknown as { type: string }[]).filter((m) => m.type === type);
  const visible = () => vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as never);
  const hashTo = async (id: string) =>
    act(async () => {
      location.hash = `#${id}`;
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
  let n = 0;
  const create = { "terminal.create": () => ({ terminal: { id: `n${++n}`, title: `Terminal ${n}` } }) };
  const BT = { key: "`", code: "Backquote", ctrlKey: true };
  async function mount(o: { tabs: string[]; hash?: string; layout?: string; extra?: Record<string, unknown> }) {
    if (o.layout) localStorage.setItem("claude-ui.layout", o.layout);
    localStorage.setItem("claude-ui.tabs", JSON.stringify(o.tabs));
    location.hash = `#${encodeURIComponent(o.hash ?? o.tabs[0]!)}`;
    sent.length = 0;
    return remount({ "session.list": { sessions: [session, same, elsewhere], projects: ["/p/demo", "/p/other"] }, "session.subscribe": (m: { sessionId: string }) => ({ logEpoch: "e1", session: [session, same, elsewhere].find((x) => x.id === m.sessionId) ?? session }), ...o.extra });
  }

  it("Move to main area on the Terminal tab opens \"Terminal · demo\" right of its session, keeps the same xterm (no new view, no detach), and moving back keeps it again", async () => {
    const restore = await mount({ tabs: [ID, SAME] });
    const spy = visible();
    try {
      await press(BT);
      await vi.waitFor(() => expect(views()).toHaveLength(1));
      await settle();
      const view = views()[0]!;
      const made = g.__termMade ?? 0;
      const disposed = g.__termDisposed ?? 0;
      const focused = g.__termFocused ?? 0;
      const attaches = reqs("terminal.attach").length;
      await ctx(el.querySelector('[data-pane-tab="terminal"]')!);
      document.querySelector<HTMLElement>('[data-testid="pane-move-main"]')!.click(); await settleDom();
      await settle();
      expect(tabIds()).toEqual([ID, TERM, SAME]);
      expect(stripTab(TERM).textContent).toContain("Terminal · demo");
      expect(document.activeElement).toBe(stripTab(TERM).querySelector('[role="tab"]'));
      expect(el.querySelector('[data-testid="bottom-panel"] [data-pane-tab="terminal"]')).toBeNull();
      expect(views()).toEqual([view]);
      expect(el.querySelector(`[data-pane-tab-body="${TERM}"]`)!.contains(view)).toBe(true);
      expect(g.__termMade ?? 0).toBe(made);
      expect(g.__termDisposed ?? 0).toBe(disposed);
      expect(g.__termFocused ?? 0).toBe(focused);
      expect(reqs("terminal.detach")).toHaveLength(0);
      expect(reqs("terminal.attach")).toHaveLength(attaches);
      // Back to the bottom panel: the tab closes with Undo, the same view returns to the dock.
      await ctx(stripTab(TERM).querySelector('[role="tab"]')!);
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.trim() === "Move Terminal to bottom panel")!.click(); await settleDom();
      await settle();
      expect(toastEl()!.textContent).toContain("Closed 1 Terminal tab");
      expect(tabIds()).toEqual([ID, SAME]);
      expect(views()).toEqual([view]);
      expect(g.__termMade ?? 0).toBe(made);
      expect(g.__termDisposed ?? 0).toBe(disposed);
      expect(reqs("terminal.detach")).toHaveLength(0);
    } finally {
      spy.mockRestore();
      restore();
    }
  });

  it("Ctrl+` with home main opens the project's terminal tab and focuses the shell; again keeps it; one tab per folder", async () => {
    const restore = await mount({ tabs: [ID, SAME, OTHERP], layout: HOME_MAIN });
    try {
      const before = g.__termFocused ?? 0;
      await press(BT);
      expect(tabIds()).toEqual([ID, TERM, SAME, OTHERP]);
      expect(location.hash).toBe(`#terminal%3A${ID}`);
      await vi.waitFor(() => expect(g.__termFocused ?? 0).toBeGreaterThan(before));
      await press(BT);
      expect(tabIds().filter((t) => t === TERM)).toHaveLength(1);
      expect(location.hash).toBe(`#terminal%3A${ID}`);
      await hashTo(SAME);
      await press(BT);
      expect(tabIds().filter((t) => t?.startsWith("terminal:"))).toEqual([TERM]);
      await hashTo(OTHERP);
      await press(BT);
      expect(tabIds().filter((t) => t?.startsWith("terminal:"))).toEqual([TERM, TERM_O]);
      await hashTo(ID);
      await hashTo(`terminal:${ID}`);
      expect(reqs("terminal.detach")).toHaveLength(0);
    } finally {
      restore();
    }
  });

  it("New terminal with home main: a shown tab adds a shell", async () => {
    const restore = await mount({ tabs: [ID], layout: HOME_MAIN, extra: { "terminal.list": { terminals: [] }, ...create } });
    try {
      await press(BT);
      await settle();
      expect(reqs("terminal.create")).toHaveLength(1);
      await press({ ...BT, shiftKey: true });
      await settle();
      expect(reqs("terminal.create")).toHaveLength(2);
    } finally {
      restore();
    }
  });

  it("a pointer click on the terminal strip tab focuses the shell; keyboard selection does not", async () => {
    const restore = await mount({ tabs: [ID, TERM], layout: HOME_MAIN, hash: ID });
    try {
      await settle();
      const tab = stripTab(TERM).querySelector<HTMLElement>('[role="tab"]')!;
      const before = g.__termFocused ?? 0;
      tab.focus(); await settleDom();
      tab.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 })); await settleDom();
      await settle();
      expect(location.hash).toBe(`#terminal%3A${ID}`);
      expect(g.__termFocused ?? 0).toBe(before);
      await hashTo(ID);
      tab.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })); await settleDom();
      await vi.waitFor(() => expect(g.__termFocused ?? 0).toBeGreaterThan(before));
    } finally {
      restore();
    }
  });

  it("a restored terminal tab is quiet and starts no shell (daemon restart: no shells)", async () => {
    const restore = await mount({ tabs: [ID, TERM], layout: HOME_MAIN, hash: TERM, extra: { "terminal.list": { terminals: [] }, ...create } });
    try {
      await settle();
      const before = g.__termFocused ?? 0;
      expect(el.querySelector('[data-testid="terminal-new"]')).not.toBeNull();
      expect(g.__termFocused ?? 0).toBe(before);
      expect(reqs("terminal.create")).toHaveLength(0);
      el.querySelector<HTMLElement>('[data-testid="terminal-new"]')!.click(); await settleDom();
      await settle();
      expect(reqs("terminal.create")).toHaveLength(1);
    } finally {
      restore();
    }
  });

  it("closing the last shell closes the terminal tab", async () => {
    const restore = await mount({ tabs: [ID, TERM], layout: HOME_MAIN, hash: TERM });
    try {
      await settle();
      el.querySelector<HTMLElement>('[aria-label="Close Terminal 1"]')!.click(); await settleDom();
      await settle();
      expect(tabIds()).not.toContain(TERM);
    } finally {
      restore();
    }
  });

  describe("terminal tabs of two folders (GH-491)", { tags: ["regression"] }, () => {
    const shells: Record<string, { id: string; title: string }[]> = {
      "/p/demo": [{ id: "t1a", title: "Terminal 1" }, { id: "t1b", title: "Terminal 2" }],
      "/p/other": [{ id: "t2a", title: "Terminal 1" }, { id: "t2b", title: "Terminal 2" }],
    };
    const perFolder = { "terminal.list": (m: { cwd: string }) => ({ terminals: shells[m.cwd] ?? [] }) };
    const TABS = [ID, TERM, OTHERP, TERM_O];
    const attaches = () => reqs("terminal.attach") as unknown as { terminalId: string }[];
    const selectedIn = (tab: string) => [...el.querySelectorAll(`[data-pane-tab-body="${tab}"] [role="tab"]`)].filter((t) => t.getAttribute("aria-selected") === "true").map((t) => t.textContent);

    it("each terminal id is attached once per page across two folders", async () => {
      const restore = await mount({ tabs: TABS, layout: HOME_MAIN, hash: TERM, extra: perFolder });
      const spy = visible();
      try {
        for (const t of [TERM, TERM_O, TERM, TERM_O]) {
          await hashTo(t);
          await settle();
        }
        const ids = attaches().map((m) => m.terminalId);
        expect([...new Set(ids)].sort()).toEqual(["t1a", "t1b", "t2a", "t2b"]);
        expect(ids).toHaveLength(4);
        expect(reqs("terminal.detach")).toHaveLength(0);
      } finally {
        spy.mockRestore();
        restore();
      }
    });

    it("Undo restores Terminal tabs that mount on first show only", async () => {
      const restore = await mount({ tabs: TABS, layout: HOME_MAIN, hash: TERM, extra: perFolder });
      const spy = visible();
      try {
        await settle();
        await hashTo(TERM_O);
        await settle();
        await hashTo(TERM);
        await settle();
        // Moving the terminal home to the bottom panel closes both Terminal tabs.
        await ctx(stripTab(TERM).querySelector('[role="tab"]')!);
        [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.trim() === "Move Terminal to bottom panel")!.click(); await settleDom();
        await settle();
        expect(toastEl()!.textContent).toContain("Closed 2 Terminal tabs");
        sent.length = 0;
        [...toastEl()!.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Undo")!.click(); await settleDom();
        await settle();
        expect(tabIds()).toEqual(TABS);
        expect(attaches().filter((m) => m.terminalId.startsWith("t2"))).toEqual([]);
        await hashTo(TERM_O);
        await settle();
        expect(attaches().some((m) => m.terminalId.startsWith("t2"))).toBe(true);
      } finally {
        spy.mockRestore();
        restore();
      }
    });

    it("Narrow: the pane switcher's Terminal with home main opens the session's Terminal tab; Session returns, the tab stays", async () => {
      width = 800;
      const restore = await mount({ tabs: [ID], layout: HOME_MAIN });
      const spy = visible();
      try {
        await settle();
        await clickId("pane-terminal");
        await settle();
        expect(tabIds()).toEqual([ID, TERM]);
        expect(location.hash).toBe(`#terminal%3A${ID}`);
        expect(q("pane-terminal")!.getAttribute("aria-selected")).toBe("true");
        await clickId("pane-session");
        expect(location.hash).toBe(`#${ID}`);
        expect(tabIds()).toContain(TERM);
      } finally {
        spy.mockRestore();
        restore();
      }
    });

    it("a restored split with a Terminal tab and another folder's hidden Terminal tab selects each folder's stored terminal", async () => {
      localStorage.setItem("claude-ui.terminalActive", JSON.stringify({ "/p/demo": "t1b", "/p/other": "t2b" }));
      localStorage.setItem("claude-ui.split", JSON.stringify({ dir: "row", ids: [ID, TERM], at: 0, ratio: 0.5 }));
      const restore = await mount({ tabs: TABS, layout: HOME_MAIN, hash: ID, extra: perFolder });
      const spy = visible();
      try {
        await settle();
        expect(selectedIn(TERM)).toEqual(["Terminal 2"]);
        await hashTo(TERM_O);
        await settle();
        expect(selectedIn(TERM_O)).toEqual(["Terminal 2"]);
        expect(JSON.parse(localStorage.getItem("claude-ui.terminalActive")!)).toEqual({ "/p/demo": "t1b", "/p/other": "t2b" });
      } finally {
        spy.mockRestore();
        restore();
      }
    });
  });
});

describe("GH-399 a file as a tab", () => {
  const A = `file:${ID}:/p/demo/a.ts`;
  const B = `file:${ID}:/p/demo/b.ts`;
  const OTHERP = "aaaaaaaa-8888-7777-6666-555555555555";
  const SAMEP = "99999999-8888-7777-6666-555555555555";
  const elsewhere: SessionListItem = { ...session, id: OTHERP, cwd: "/p/other", title: "Elsewhere" };
  const sameFolder: SessionListItem = { ...session, id: SAMEP, cwd: "/p/demo", title: "Same" };
  const disk: Record<string, string> = { "/p/demo/a.ts": "alpha", "/p/demo/b.ts": "beta" };
  const tabIds = () => [...el.querySelectorAll<HTMLElement>('[data-testid="tab"]')].map((t) => t.dataset.tabId);
  const stripTab = (id: string) => el.querySelector<HTMLElement>(`[data-tab-id="${id}"]`)!;
  const bodyOf = (ref: string) => el.querySelector<HTMLElement>(`[data-pane-tab-body="${ref}"]`);
  const tabMenu = async (id: string) => {
    stripTab(id).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
  };
  const menuItem = (id: string) => document.querySelector<HTMLElement>(`[data-testid="tab-menu-${id}"]`);
  const editView = async (ref: string, insert: string) => {
    const { EditorView } = await import("@codemirror/view");
    const v = EditorView.findFromDOM(bodyOf(ref)!.querySelector<HTMLElement>(".cm-editor")!)!;
    await v.dispatch({ changes: { from: 0, insert } }); await settleDom();
  };
  const toSession = () => act(async () => void ((location.hash = `#${ID}`), window.dispatchEvent(new HashChangeEvent("hashchange"))));
  /** Quick open starts from the session tab: from a file tab its owner is that tab owner too, but the tests keep one path. */
  const quickOpen = async (path: string, init: KeyboardEventInit = {}) => {
    await toSession();
    await press({ key: "p", code: "KeyP", ctrlKey: true });
    await settle();
    const input = document.querySelector<HTMLElement>('[data-testid="quick-open-input"]')!;
    const at = [...document.querySelectorAll<HTMLElement>('[role="option"]')].findIndex((o) => o.dataset.path === path);
    for (let i = 0; i < at; i++) await press({ key: "ArrowDown" }, input);
    await press({ key: "Enter", ...init }, input);
    await settle();
  };
  async function mount(o: { tabs?: string[]; hash?: string; list?: unknown } = {}) {
    if (o.tabs) localStorage.setItem("claude-ui.tabs", JSON.stringify(o.tabs));
    if (o.hash) location.hash = `#${encodeURIComponent(o.hash)}`;
    sent.length = 0;
    return remount({ ...(o.list ? { "session.list": o.list } : {}), "session.subscribe": (m: { sessionId: string }) => ({ logEpoch: "e1", session: [session, sameFolder, elsewhere].find((x) => x.id === m.sessionId) ?? session }), "fs.search": { paths: ["a.ts", "b.ts"] }, "fs.read": (m: { path: string }) => ({ content: disk[m.path] ?? "x", mtime: 1 }) });
  }

  it("Alt+Enter in Quick open opens the file as a tab right of the session, active with its text; again focuses the same tab", async () => {
    const restore = await mount();
    try {
      await quickOpen("a.ts", { altKey: true });
      expect(tabIds()).toEqual([ID, A]);
      expect(location.hash).toBe(`#${encodeURIComponent(A)}`);
      expect(stripTab(A).textContent).toContain("a.ts");
      expect(collapse(bodyOf(A)!.querySelector(".cm-content")!.textContent)).toBe("alpha");
      expect(el.querySelectorAll('[data-testid="files-panel"] [data-testid="editor-tab"]')).toHaveLength(0);
      await quickOpen("a.ts", { altKey: true });
      expect(tabIds()).toEqual([ID, A]);
      expect(location.hash).toBe(`#${encodeURIComponent(A)}`);
    } finally {
      restore();
    }
  });

  it("GH-501 Split right on a file tab focuses its editor", async () => {
    const mm = window.matchMedia;
    window.matchMedia = ((q: string) => (q.includes("pointer: fine") ? { ...mm(q), matches: true } : mm(q))) as never;
    const restore = await mount({ tabs: [ID, A], hash: A });
    try {
      await settle();
      await tabMenu(A);
      menuItem("splitRight")!.click(); await settleDom();
      await settle();
      expect(el.querySelectorAll('[data-testid="split"]')).toHaveLength(2);
      await vi.waitFor(() => expect(bodyOf(A)!.querySelector(".cm-content")!.contains(document.activeElement)).toBe(true));
    } finally {
      window.matchMedia = mm;
      restore();
    }
  });

  it("Quick open Enter shows the file in Files with the editor focused (#301); its header Open in tab moves it with the draft, the strip shows the unsaved mark, Move to Files brings it back", async () => {
    const restore = await mount();
    try {
      await quickOpen("a.ts");
      const files = el.querySelector<HTMLElement>('[data-testid="files-panel"]')!;
      expect(files.querySelectorAll('[data-testid="editor-tab"]')).toHaveLength(1);
      expect(files.querySelector(".cm-content")!.contains(document.activeElement)).toBe(true);
      const { EditorView } = await import("@codemirror/view");
      await EditorView.findFromDOM(files.querySelector<HTMLElement>(".cm-editor")!)!.dispatch({ changes: { from: 0, insert: "X" } }); await settleDom();
      files.querySelector<HTMLElement>('[data-testid="open-in-tab"]')!.click(); await settleDom();
      await settle();
      expect(tabIds()).toEqual([ID, A]);
      expect(el.querySelector('[data-testid="files-panel"] [data-testid="editor-tab"]')).toBeNull();
      expect(collapse(bodyOf(A)!.querySelector(".cm-content")!.textContent)).toBe("Xalpha");
      expect(stripTab(A).textContent).toContain("●");
      await tabMenu(A);
      expect(["moveToFiles", "copyPath", "copyRel", "revealInFiles", "goToSession", "splitRight"].every((id) => menuItem(id))).toBe(true);
      expect(menuItem("moveSide")).toBeNull();
      menuItem("moveToFiles")!.click(); await settleDom();
      await settle();
      expect(tabIds()).toEqual([ID]);
      const back = el.querySelector<HTMLElement>('[data-testid="files-panel"]')!;
      expect(back.querySelector('[data-testid="editor-tab"]')!.textContent).toContain("a.ts");
      expect(collapse(back.querySelector(".cm-content")!.textContent)).toBe("Xalpha");
    } finally {
      restore();
    }
  });

  it("closing a dirty file tab asks: Cancel keeps it, OK closes it", async () => {
    const restore = await mount();
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      await quickOpen("a.ts", { altKey: true });
      await editView(A, "X");
      stripTab(A).querySelector<HTMLElement>('[data-testid="tab-close"]')!.click(); await settleDom();
      expect(ask).toHaveBeenLastCalledWith("Discard unsaved changes to a.ts?");
      expect(tabIds()).toContain(A);
      ask.mockReturnValue(true);
      stripTab(A).querySelector<HTMLElement>('[data-testid="tab-close"]')!.click(); await settleDom();
      expect(tabIds()).toEqual([ID]);
    } finally {
      ask.mockRestore();
      restore();
    }
  });

  it("Close others with two dirty file tabs asks once; Cancel keeps the dirty ones and closes the rest", async () => {
    const restore = await mount();
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      await quickOpen("a.ts", { altKey: true });
      await quickOpen("b.ts", { altKey: true });
      await editView(A, "X");
      await editView(B, "Y");
      await toSession();
      await tabMenu(ID);
      menuItem("closeOthers")!.click(); await settleDom();
      expect(ask).toHaveBeenCalledTimes(1);
      expect(ask).toHaveBeenCalledWith("Discard unsaved changes to 2 files?");
      expect(tabIds()).toEqual([ID, B, A]); // a new file tab opens right of the session
    } finally {
      ask.mockRestore();
      restore();
    }
  });

  it("a reload restores Files editor tabs with their draft from the real storages (GH-366)", async () => {
    const restore = await mount();
    try {
      await quickOpen("a.ts");
      const { EditorView } = await import("@codemirror/view");
      const files = () => el.querySelector<HTMLElement>('[data-testid="files-panel"]')!;
      await EditorView.findFromDOM(files().querySelector<HTMLElement>(".cm-editor")!)!.dispatch({ changes: { from: 0, insert: "X" } }); await settleDom();
      window.dispatchEvent(new Event("pagehide"));
      await mount();
      await settle();
      expect(files().querySelector('[data-testid="editor-tab"]')!.textContent).toContain("a.ts");
      expect(files().querySelector('[data-testid="editor-tab"]')!.textContent).toContain("●");
      expect(collapse(files().querySelector(".cm-content")!.textContent)).toBe("Xalpha");
    } finally {
      restore();
    }
  });

  it("a reload restores the file tab and reads the file again", async () => {
    const restore = await mount({ tabs: [ID, A], hash: A });
    try {
      await settle();
      expect(tabIds()).toEqual([ID, A]);
      expect((sent as { type: string; path?: string }[]).filter((m) => m.type === "fs.read").map((m) => m.path)).toContain("/p/demo/a.ts");
      expect(collapse(bodyOf(A)!.querySelector(".cm-content")!.textContent)).toBe("alpha");
    } finally {
      restore();
    }
  });

  it("a file tab of a session the daemon does not list closes with the list", async () => {
    const GONE = `file:aaaaaaaa-2222-3333-4444-555555555555:/p/demo/a.ts`;
    const restore = await mount({ tabs: [ID, GONE] });
    try {
      await settle();
      expect(tabIds()).toEqual([ID]);
    } finally {
      restore();
    }
  });

  it("the palette's Open in tab takes the file Files shows; Reset layout keeps the file tab", async () => {
    const restore = await mount();
    try {
      await quickOpen("b.ts");
      await press({ key: "k", code: "KeyK", ctrlKey: true });
      const row = (title: string) => [...document.querySelectorAll<HTMLElement>('[data-testid="palette"] [role="option"]')].find((o) => o.textContent?.trim().startsWith(title));
      row("Open in tab")!.click(); await settleDom();
      await settle();
      expect(tabIds()).toEqual([ID, B]);
      await press({ key: "k", code: "KeyK", ctrlKey: true });
      row("Reset layout")!.click(); await settleDom();
      await settle();
      expect(tabIds()).toEqual([ID, B]);
    } finally {
      restore();
    }
  });

  const filesDraft = () => el.querySelector('[data-testid="files-panel"] .cm-content')?.textContent;

  it.each([
    [
      "a deleted owner",
      [ID, SAMEP],
      { sessions: [session, sameFolder], projects: ["/p/demo"] },
      { sessions: [sameFolder], projects: ["/p/demo"] },
      { type: "sessions.changed", deleted: ID },
      (tabs: (string | undefined)[]) => expect(tabs).not.toContain(A),
      SAMEP,
      false,
    ],
    [
      "a removed project (its tabs close with the list refresh)",
      [ID, OTHERP],
      { sessions: [session, elsewhere], projects: ["/p/demo", "/p/other"] },
      { sessions: [elsewhere], projects: ["/p/other"] },
      { type: "sessions.changed" },
      (tabs: (string | undefined)[]) => expect(tabs).toEqual([OTHERP]),
      ID,
      true,
    ],
  ])("%s returns the file to Files with its draft", async (_name, tabs, list, after, event, closed, back, listReturns) => {
    const restore = await mount({ tabs, list });
    try {
      await quickOpen("a.ts", { altKey: true });
      await editView(A, "X");
      await toSession();
      replies["session.list"] = after;
      await sessionsChanged(event); await settleDom();
      await settle();
      closed(tabIds());
      if (listReturns) {
        replies["session.list"] = list;
        await sessionsChanged({ type: "sessions.changed" }); await settleDom();
      }
      await (((location.hash = `#${back}`), window.dispatchEvent(new HashChangeEvent("hashchange")))); await settleDom();
      await settle();
      expect(filesDraft()).toBe("Xalpha");
    } finally {
      restore();
    }
  });

  it("Reopen closed tab after Move to Files shows the file in the tab only, not also in Files", async () => {
    const restore = await mount();
    try {
      await quickOpen("a.ts", { altKey: true });
      await tabMenu(A);
      menuItem("moveToFiles")!.click(); await settleDom();
      await settle();
      expect(el.querySelectorAll('[data-testid="files-panel"] [data-testid="editor-tab"]')).toHaveLength(1);
      await press({ key: "k", code: "KeyK", ctrlKey: true });
      const row = paletteRow("Reopen closed tab");
      row!.click(); await settleDom();
      await settle();
      expect(tabIds()).toEqual([ID, A]);
      expect(el.querySelectorAll('[data-testid="files-panel"] [data-testid="editor-tab"]')).toHaveLength(0);
      expect(collapse(bodyOf(A)!.querySelector(".cm-content")!.textContent)).toBe("alpha");
    } finally {
      restore();
    }
  });

  it("Close tab group with a dirty file tab asks once: the group question names the unsaved file", async () => {
    localStorage.setItem("claude-ui.tabCompact", "1");
    const restore = await mount();
    const ask = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      await quickOpen("a.ts", { altKey: true });
      await editView(A, "X");
      await press({ key: "k", code: "KeyK", ctrlKey: true });
      const row = paletteRow("Close tab group");
      row!.click(); await settleDom();
      await settle();
      expect(document.body.textContent).toContain("Unsaved edits in 1 file tab are discarded.");
      const confirmBtn = [...document.querySelectorAll<HTMLElement>("[role=alertdialog] button, [role=dialog] button")].find((b) => b.textContent?.trim() === "Close group")!;
      confirmBtn.click(); await settleDom();
      await settle();
      expect(ask).not.toHaveBeenCalled();
      expect(tabIds()).not.toContain(A);
    } finally {
      ask.mockRestore();
      restore();
    }
  });

  it("Quick open from a file tab opens the owner's project files", async () => {
    const restore = await mount();
    try {
      await quickOpen("a.ts", { altKey: true });
      await press({ key: "p", code: "KeyP", ctrlKey: true });
      await settle();
      expect(document.querySelector('[data-testid="quick-open"]')).not.toBeNull();
    } finally {
      restore();
    }
  });

  it("Moving a file from Files to a tab keeps the cursor and the undo depth", async () => {
    const restore = await mount();
    try {
      await quickOpen("a.ts");
      const { EditorView } = await import("@codemirror/view");
      const { undoDepth } = await import("@codemirror/commands");
      const files = el.querySelector<HTMLElement>('[data-testid="files-panel"]')!;
      const v1 = EditorView.findFromDOM(files.querySelector<HTMLElement>(".cm-editor")!)!;
      v1.contentDOM.blur(); // a focused view re-reads the (empty) DOM selection and resets the cursor
      await v1.dispatch({ changes: { from: 0, insert: "X" }, selection: { anchor: 3 }, userEvent: "input.type" }); await settleDom();
      await v1.dispatch({ changes: { from: 1, insert: "Y" }, selection: { anchor: 3 }, userEvent: "select" }); await settleDom();
      const depth = undoDepth(v1.state);
      const head = v1.state.selection.main.head;
      expect(depth).toBeGreaterThan(0);
      expect(head).toBe(3);
      files.querySelector<HTMLElement>('[data-testid="open-in-tab"]')!.click(); await settleDom();
      await settle();
      const v2 = EditorView.findFromDOM(bodyOf(A)!.querySelector<HTMLElement>(".cm-editor")!)!;
      expect(v2.state.selection.main.head).toBe(head);
      expect(undoDepth(v2.state)).toBe(depth);
    } finally {
      restore();
    }
  });

  it("Clean up keeps a file tab with unsaved edits and closes a clean one of an archived owner", async () => {
    const restore = await mount({ tabs: [ID, SAMEP], list: { sessions: [session, sameFolder], projects: ["/p/demo"] } });
    try {
      await quickOpen("a.ts", { altKey: true });
      await quickOpen("b.ts", { altKey: true });
      await editView(B, "Y");
      replies["session.list"] = { sessions: [{ ...session, archived: true }, sameFolder], projects: ["/p/demo"] };
      await sessionsChanged({ type: "sessions.changed" }); await settleDom();
      await (((location.hash = `#${SAMEP}`), window.dispatchEvent(new HashChangeEvent("hashchange")))); await settleDom();
      await press({ key: "k", code: "KeyK", ctrlKey: true });
      const input = document.querySelector<HTMLInputElement>('[data-testid="palette-input"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Clean up tabs");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const rowOf = (t: string) => [...document.querySelectorAll<HTMLElement>('[data-testid="palette"] [role="option"]')].find((o) => o.textContent?.trim().startsWith(t));
      rowOf("Clean up tabs…")!.click(); await settleDom();
      rowOf("Close tabs of archived or deleted sessions")!.click(); await settleDom();
      await settle();
      expect(tabIds()).toContain(B);
      expect(tabIds()).not.toContain(A);
    } finally {
      restore();
    }
  });
});

describe("GH-401 docked session", () => {
  const S2 = "22222222-2222-3333-4444-555555555555";
  const S3 = "33333333-2222-3333-4444-555555555555";
  const S4 = "44444444-2222-3333-4444-555555555555";
  const sessions = [session, { ...session, id: S2, title: "Second" }, { ...session, id: S3, title: "Third" }, { ...session, id: S4, title: "Fourth" }];
  const dockIds = (area: "side" | "bottom") => [...q(`${area}-panel`)!.querySelectorAll<HTMLElement>("[data-docked-tab]")].map((t) => t.dataset.dockedTab);
  const stored = () => JSON.parse(localStorage.getItem("claude-ui.tabs") ?? "[]") as string[];
  const prompt = (id: string) => el.querySelector<HTMLElement>(`[data-docked-session="${id}"] textarea[aria-label="Prompt"]`);
  async function remount({ tabs = [ID, S2, S3, S4], docked = { [S3]: "side" } as Record<string, string>, active = ID, list = sessions } = {}) {
    root.unmount(); await settleDom();
    replies["session.list"] = { sessions: list, projects: ["/p/demo"] };
    replies["session.subscribe"] = (m: { sessionId: string }) => ({ logEpoch: "e1", session: list.find((s) => s.id === m.sessionId) ?? session });
    localStorage.setItem("claude-ui.tabs", JSON.stringify(tabs));
    localStorage.setItem("claude-ui.dockedSessions", JSON.stringify(docked));
    // Every session was shown after its last output: no tab is unread.
    localStorage.setItem("claude-ui.shown-activity", JSON.stringify(Object.fromEntries(list.map((s) => [s.id, 1e15]))));
    location.hash = `#${active}`;
    root = createRoot(el);
    root.render(App, {}); await settleDom();
    await act(async () => {});
  }
  const tabMenu = async (id: string) => {
    el.querySelector(`[data-tab-id="${id}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
    return (label: string) => act(async () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.trim() === label)!.click());
  };
  const unaffected = () => {
    expect(stored()).toContain(S3);
    expect(dockIds("side")).toEqual([S3]);
    expect(tabIds()).not.toContain(S3);
    expect(sent.filter((m) => ["session.close", "session.delete", "session.archive", "session.interrupt"].includes(m.type))).toEqual([]);
  };
  afterEach(() => {
    vi.useRealTimers();
    replies["session.list"] = { sessions: [session], projects: ["/p/demo"] };
    replies["session.subscribe"] = { logEpoch: "e1", session };
    sent.length = 0;
    width = 1440;
  });

  it("a docked session is no strip tab: the side panel has its tab, timeline and prompt box; the main area keeps the active tab", async () => {
    await remount();
    expect(tabIds()).toEqual([ID, S2, S4]);
    expect(dockIds("side")).toEqual([S3]);
    expect(prompt(S3)).not.toBeNull();
    expect(location.hash).toBe(`#${ID}`);
    expect(stored()).toEqual([ID, S2, S3, S4]);
  });

  it("Move to side panel (strip tab menu) on the active tab docks it and shows its right neighbour", async () => {
    await remount({ docked: {}, active: S2 });
    expect(dockIds("side")).toEqual([]);
    await (await tabMenu(S2))("Move to side panel");
    expect(tabIds()).toEqual([ID, S3, S4]);
    expect(dockIds("side")).toEqual([S2]);
    expect(location.hash).toBe(`#${S3}`);
    expect(prompt(S2)).not.toBeNull();
    expect(JSON.parse(localStorage.getItem("claude-ui.dockedSessions")!)).toEqual({ [S2]: "side" });
  });

  it("narrow: the docked session is a normal strip tab, and returns to its dock on wide", async () => {
    await remount();
    width = 390;
    await rerender();
    expect(tabIds()).toContain(S3);
    expect(el.querySelector("[data-docked-tab]")).toBeNull();
    width = 1440;
    await rerender();
    expect(tabIds()).not.toContain(S3);
    expect(dockIds("side")).toEqual([S3]);
  });

  it("closing the active strip tab shows the next strip tab, not a docked neighbour", async () => {
    await remount({ active: S2 });
    el.querySelector<HTMLElement>(`[data-tab-id="${S2}"] button[aria-label^="Close"]`)!.click(); await settleDom();
    expect(location.hash).toBe(`#${S4}`);
    expect(dockIds("side")).toEqual([S3]);
  });

  // The strip actions: none of them may close, move or stop a docked session.
  it.each([
    ["Close others", undefined, [S2], "Closed 2 tabs"],
    ["Close to the right", { active: S2 }, [ID, S2], "Closed Fourth"],
    ["Close all", undefined, ["new"], null],
  ] as const)("%s keeps the docked session", async (label, opts, tabs, toastText) => {
    await remount(opts);
    await (await tabMenu(S2))(label);
    expect(tabIds()).toEqual(tabs);
    if (toastText) expect(toast()?.textContent).toContain(toastText);
    unaffected();
    // Close all: the main area shows the New session tab.
    if (label === "Close all") expect(prompt(S3)).not.toBeNull();
  });

  it("Undo of a Close all brings the strip back and keeps the docked session docked", async () => {
    await remount();
    await (await tabMenu(S2))("Close all");
    [...toast()!.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Undo")!.click(); await settleDom();
    // The New session tab that took the main area while the strip was empty stays.
    expect(tabIds().filter((t) => t !== "new")).toEqual([ID, S2, S4]);
    expect(dockIds("side")).toEqual([S3]);
  });

  it("Clean up tabs (idle) closes idle read strip tabs and never the docked one", async () => {
    await remount();
    await (await tabMenu(ID))("Clean up tabs");
    document.querySelector<HTMLElement>('[data-testid="tab-cleanup-idle"]')!.click(); await settleDom();
    expect(tabIds()).toEqual([ID]);
    unaffected();
  });

  it("Auto-close idle tabs never closes the docked session", async () => {
    const old = Date.now() - 3 * 3_600_000;
    localStorage.setItem("claude-ui.tab-used", JSON.stringify({ [ID]: old, [S2]: old, [S3]: old, [S4]: old }));
    localStorage.setItem("claude-ui.tabAutoClose", "1h");
    await remount();
    await act(async () => {});
    expect(tabIds()).toEqual([ID]);
    unaffected();
    localStorage.removeItem("claude-ui.tabAutoClose");
  });

  it("Reopen closed tab brings back the closed strip tab; the docked session stays docked", async () => {
    await remount();
    el.querySelector<HTMLElement>(`[data-tab-id="${S2}"] button[aria-label^="Close"]`)!.click(); await settleDom();
    expect(tabIds()).toEqual([ID, S4]);
    await (await tabMenu(ID))("Reopen closed tab");
    expect(tabIds()).toEqual([ID, S2, S4]);
    unaffected();
  });

  it("Close tab on the dock tab closes the docked session's tab only: the strip and the active tab stay", async () => {
    await remount();
    el.querySelector(`[data-docked-tab="${S3}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
    menuItem("docked-close").click(); await settleDom();
    expect(stored()).toEqual([ID, S2, S4]);
    expect(tabIds()).toEqual([ID, S2, S4]);
    expect(el.querySelector("[data-docked-tab]")).toBeNull();
    expect(location.hash).toBe(`#${ID}`);
  });

  it("Move to main area (dock tab menu) puts it in the strip and shows it", async () => {
    await remount();
    el.querySelector(`[data-docked-tab="${S3}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
    menuItem("docked-move-main").click(); await settleDom();
    expect(tabIds()).toEqual([ID, S2, S3, S4]);
    expect(location.hash).toBe(`#${S3}`);
    expect(el.querySelector("[data-docked-tab]")).toBeNull();
  });

  it("Reset layout puts the docked session back in the strip; Undo docks it again", async () => {
    await remount();
    await clickId("dock-menu-side");
    menuItem("dock-reset").click(); await settleDom();
    expect(tabIds()).toEqual([ID, S2, S3, S4]);
    expect(localStorage.getItem("claude-ui.dockedSessions")).toBeNull();
    [...toast()!.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Undo")!.click(); await settleDom();
    expect(tabIds()).toEqual([ID, S2, S4]);
    expect(dockIds("side")).toEqual([S3]);
  });

  it("a page load on the docked session's hash opens it in its dock and shows the first strip tab", async () => {
    await remount({ active: S3 });
    expect(dockIds("side")).toEqual([S3]);
    expect(q("side-panel")!.querySelector<HTMLElement>('[aria-selected="true"]')!.dataset.dockedTab).toBe(S3);
    expect(tabIds()).toEqual([ID, S2, S4]);
    expect(location.hash).toBe(`#${ID}`);
  });

  // Review round 1.
  const selectedDock = () => q("side-panel")!.querySelector<HTMLElement>('[data-docked-tab][aria-selected="true"]')?.dataset.dockedTab;

  it("/clear in a docked session moves the dock tab and its selection to the new session", async () => {
    const NEXT = "55555555-2222-3333-4444-555555555555";
    await remount();
    el.querySelector<HTMLElement>(`[data-docked-tab="${S3}"]`)!.click(); await settleDom();
    expect(selectedDock()).toBe(S3);
    await emit({ type: "event", sessionId: S3, seq: 1, part: { type: "session_cleared", id: "c0", sessionId: NEXT } }); await settleDom();
    expect(dockIds("side")).toEqual([NEXT]);
    expect(selectedDock()).toBe(NEXT);
    expect(JSON.parse(localStorage.getItem("claude-ui.dockedSessions")!)).toEqual({ [NEXT]: "side" });
    expect(tabIds()).toEqual([ID, S2, S4]);
  });

  it("a window whose tab list lacks a docked session does not delete its entry from the shared map", async () => {
    await remount({ tabs: [ID, S2, S4] });
    await act(async () => {});
    expect(JSON.parse(localStorage.getItem("claude-ui.dockedSessions")!)).toEqual({ [S3]: "side" });
  });

  it.each([
    ["the docked prompt", () => prompt(S3)!, S3],
    ["the main prompt", () => el.querySelector<HTMLElement>('[data-testid="session-area"] textarea[aria-label="Prompt"]')!, ID],
    ["a dock tab button", () => el.querySelector<HTMLElement>(`[data-docked-tab="${S3}"]`)!, S3],
    ["the docked timeline", () => el.querySelector<HTMLElement>(`[data-docked-session="${S3}"] [data-testid="user-message"], [data-docked-session="${S3}"]`)!, S3],
  ] as [string, () => HTMLElement, string][])("Esc in %s interrupts only the session it belongs to", async (_name, target, interrupts) => {
    await remount();
    for (const [i, id] of [ID, S3].entries()) { await emit({ type: "event", sessionId: id, seq: 1 + i, part: { type: "session_state", id: "session_state", state: "running" } }); await settleDom(); }
    el.querySelector<HTMLElement>(`[data-docked-tab="${S3}"]`)!.click(); await settleDom();
    sent.length = 0;
    await press({ key: "Escape" }, target());
    expect((sent.filter((m) => m.type === "session.interrupt") as unknown as { sessionId: string }[]).map((m) => m.sessionId)).toEqual([interrupts]);
  });

  it("Esc after a click on text in the docked timeline (focus falls to the body) stops only the docked session", async () => {
    await remount();
    for (const [i, id] of [ID, S3].entries()) { await emit({ type: "event", sessionId: id, seq: 1 + i, part: { type: "session_state", id: "session_state", state: "running" } }); await settleDom(); }
    el.querySelector<HTMLElement>(`[data-docked-tab="${S3}"]`)!.click(); await settleDom();
    const interrupted = () => (sent.filter((m) => m.type === "session.interrupt") as unknown as { sessionId: string }[]).map((m) => m.sessionId);
    (document.activeElement as HTMLElement | null)?.blur();
    el.querySelector(`[data-docked-session="${S3}"]`)!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); await settleDom();
    sent.length = 0;
    await press({ key: "Escape" });
    expect(interrupted()).toEqual([S3]);
    // A press in the main area moves the Esc back to the main session.
    el.querySelector('[data-testid="session-area"]')!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); await settleDom();
    sent.length = 0;
    await press({ key: "Escape" });
    expect(interrupted()).toEqual([ID]);
  });

  it("a docked session's subagent run opens in the dock and leaves the hash alone; its view ends when it moves to the main area: docked again, it shows the session view", async () => {
    await remount();
    el.querySelector<HTMLElement>(`[data-docked-tab="${S3}"]`)!.click(); await settleDom();
    await emit({ type: "event", sessionId: S3, seq: 1, part: { type: "subagent", id: "t1", toolUseId: "t1", description: "look around", status: "running", startedAt: 1 } }); await settleDom();
    const before = location.hash;
    el.querySelector<HTMLElement>(`[data-docked-session="${S3}"] [data-testid="subagent-open"]`)!.click(); await settleDom();
    expect(location.hash).toBe(before);
    expect(el.querySelector(`[data-docked-session="${S3}"] [data-testid="subagent-bar"]`)).not.toBeNull();
    expect(el.querySelector('[data-testid="session-area"] [data-testid="subagent-bar"]')).toBeNull();
    el.querySelector(`[data-docked-tab="${S3}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
    menuItem("docked-move-main").click(); await settleDom();
    await (await tabMenu(S3))("Move to side panel");
    expect(el.querySelector(`[data-docked-session="${S3}"]`)).not.toBeNull();
    expect(el.querySelector(`[data-docked-session="${S3}"] [data-testid="subagent-bar"]`)).toBeNull();
  });

  // GH-503: the docked pane has the contexts of the strip tabs.
  const OTHERCWD = "/p/other";
  // A bare name (the file at the folder's root) is looked up first; the root file is among the hits.
  beforeEach(() => void (replies["fs.search"] = { paths: ["a.ts"] }));
  afterEach(() => void (replies["fs.search"] = { paths: [] }));
  const withOtherCwd = [session, { ...session, id: S2, title: "Second" }, { ...session, id: S3, title: "Third", cwd: OTHERCWD }, { ...session, id: S4, title: "Fourth" }];
  const dockedCall = (id: string, tool: string, input: unknown) => act(async () => emit({ type: "event", sessionId: id, seq: 1, part: { type: "tool_call", id: "t1", toolUseId: "t1", tool, input, status: "done" } }));
  const inDock = (sel: string) => el.querySelector<HTMLElement>(`[data-docked-session="${S3}"] ${sel}`);
  const fileDlg = () => document.querySelector("[data-testid=file-dialog]");
  const fsPaths = () => sent.filter((m) => m.type.startsWith("fs.")).flatMap((m) => { const x = m as unknown as { path?: string; paths?: string[] }; return x.paths ?? (x.path ? [x.path] : []); });

  it("a docked session's tool card has the viewer button and opens the viewer for the docked session", async () => {
    await remount({ list: withOtherCwd });
    await dockedCall(S3, "Edit", { file_path: "/p/other/a.ts", old_string: "a", new_string: "b" });
    const open = inDock("[data-testid=viewer-open]");
    expect(open).not.toBeNull();
    open!.click(); await settleDom();
    await act(async () => {});
    expect(document.querySelector("[data-testid=viewer-dialog]")).not.toBeNull();
    expect(document.querySelector("[data-testid=viewer-dialog]")!.textContent).toContain("a.ts");
  });

  it.each([
    [
      "a file path in docked assistant text is a link",
      async () => {
        await emit({ type: "event", sessionId: S3, seq: 1, part: { type: "assistant_text", id: "a1", text: "See `/p/other/a.ts:3` now.", streaming: false } }); await settleDom();
        const ref = inDock("button[title='Open in file dialog']");
        expect(ref).not.toBeNull();
        return ref!;
      },
    ],
    [
      "a Read card in a docked session",
      async () => {
        await dockedCall(S3, "Read", { file_path: "/p/other/a.ts" });
        return inDock("[data-testid=viewer-open]")!;
      },
    ],
  ])("%s opens the file dialog on the docked session's folder", async (_name, opener) => {
    await remount({ list: withOtherCwd });
    const open = await opener();
    sent.length = 0;
    open.click(); await settleDom();
    await act(async () => {});
    expect(fileDlg()).not.toBeNull();
    const paths = fsPaths();
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.filter((p) => !p.startsWith(OTHERCWD))).toEqual([]);
  });

  it("Quote in a docked timeline inserts into the docked prompt box, not the main one", async () => {
    Range.prototype.getBoundingClientRect = () => new DOMRect(100, 200, 80, 20);
    await remount();
    el.querySelector<HTMLElement>(`[data-docked-tab="${S3}"]`)!.click(); await settleDom();
    await emit({ type: "event", sessionId: S3, seq: 1, part: { type: "assistant_text", id: "a1", text: "Alpha beta", streaming: false } }); await settleDom();
    (await selectUntilQuoteButton(() => inDock('[data-testid="assistant-text"] p'))).click(); await settleDom();
    expect((prompt(S3) as HTMLTextAreaElement).value).toBe("> Alpha beta\n\n");
    const main = el.querySelector<HTMLTextAreaElement>('[data-testid="session-area"] textarea[aria-label="Prompt"]')!;
    expect(main.value).toBe("");
  });

  const planPart = { type: "tool_call", id: "plan1", toolUseId: "plan1", tool: "ExitPlanMode", input: { plan: "# Plan\n\n1. do it" }, status: "done" };
  const MAIN_PLAN = JSON.stringify({ side: "right", areas: { side: ["changes", "files", "graph"], bottom: ["terminal"], main: ["plan"] } });

  it.each([
    ["Open in tab opens the docked owner's plan tab when Plan is in the main area", true],
    ["no Open in tab when Plan is docked", false],
  ])("plan approval in a docked session: %s", async (_name, planInMain) => {
    if (planInMain) localStorage.setItem("claude-ui.layout", MAIN_PLAN);
    await remount();
    await emit({ type: "event", sessionId: S3, seq: 1, part: planPart }); await settleDom();
    if (planInMain) {
      const btn = inDock("[data-testid=plan-open-tab]");
      expect(btn).not.toBeNull();
      btn!.click(); await settleDom();
      await (new Promise((r) => setTimeout(r, 50))); await settleDom();
      expect(tabIds()).toContain(`plan:${S3}`);
      localStorage.removeItem("claude-ui.layout");
    } else {
      expect(inDock("[data-testid=plan-card], [data-testid=tool-card]")).not.toBeNull();
      expect(inDock("[data-testid=plan-open-tab]")).toBeNull();
    }
  });

  it("docking the active session whose plan tab is its right neighbour shows the next session tab, not its plan tab; the current session stays", async () => {
    localStorage.setItem("claude-ui.layout", MAIN_PLAN);
    await remount({ docked: {}, tabs: [ID, S2, `plan:${S2}`, S4], active: S2 });
    await (await tabMenu(S2))("Move to side panel");
    expect(location.hash).toBe(`#${S4}`);
    expect(tabIds()).toEqual([ID, `plan:${S2}`, S4]);
    localStorage.removeItem("claude-ui.layout");
  });

  it("Move group right moves the visible group past a group that holds only docked sessions", async () => {
    const at = (id: string, title: string, cwd: string) => ({ ...session, id, title, cwd });
    await remount({ tabs: [ID, S3, S2], docked: { [S3]: "side" }, list: [session, at(S3, "Third", "/p/other"), at(S2, "Second", "/p/third")] });
    expect(tabIds()).toEqual([ID, S2]);
    el.querySelector('[data-group-chip="/p/demo"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.trim() === "Move group right")!.click(); await settleDom();
    expect(tabIds()).toEqual([S2, ID]);
    expect(dockIds("side")).toEqual([S3]);
    expect(stored()).toContain(S3);
  });

  it("the viewer opens when every session is docked (no shown session)", async () => {
    await remount({ tabs: [S3], docked: { [S3]: "side" }, active: S3 });
    el.querySelector<HTMLElement>(`[data-docked-tab="${S3}"]`)!.click(); await settleDom();
    await dockedCall(S3, "Edit", { file_path: "/p/demo/a.ts", old_string: "a", new_string: "b" });
    inDock("[data-testid=viewer-open]")!.click(); await settleDom();
    await act(async () => {});
    expect(document.querySelector("[data-testid=viewer-dialog]")).not.toBeNull();
  });

  const openDockedFile = async () => {
    await remount({ list: withOtherCwd });
    el.querySelector<HTMLElement>(`[data-docked-tab="${S3}"]`)!.click(); await settleDom();
    await emit({ type: "event", sessionId: S3, seq: 1, part: { type: "assistant_text", id: "a1", text: "See `/p/other/a.ts:1` now.", streaming: false } }); await settleDom();
    inDock("button[title='Open in file dialog']")!.click(); await settleDom();
    await act(async () => {});
    expect(fileDlg()).not.toBeNull();
  };

  it("the selection menu of a docked session's file dialog: Add to chat and Quote reach the docked prompt box", async () => {
    // No layout in jsdom: the menu's anchor is the line box at the selection head.
    const coords = vi.spyOn(EditorView.prototype, "coordsAtPos").mockReturnValue({ left: 10, right: 60, top: 100, bottom: 116 });
    for (const [id, expected] of [["add", "@a.ts#L1"], ["quote", "> ```\n> x\n> ```"]] as const) {
      await openDockedFile();
      expect(document.querySelector("[data-testid=send-selection]")).toBeNull();
      await EditorView.findFromDOM(fileDlg()!.querySelector<HTMLElement>(".cm-editor")!)!.dispatch({ selection: { anchor: 0, head: 1 } }); await settleDom();
      const item = await vi.waitFor(() => {
        const shown = document.querySelector<HTMLElement>(`[data-testid=selection-menu-${id}]`);
        expect(shown).not.toBeNull();
        return shown!;
      }, { timeout: 10_000 });
      item.click(); await settleDom();
      expect((prompt(S3) as HTMLTextAreaElement).value).toContain(expected);
      expect(el.querySelector<HTMLTextAreaElement>('[data-testid="session-area"] textarea[aria-label="Prompt"]')!.value).toBe("");
      // The closing dialog stays in the DOM until its exit ends.
      await vi.waitFor(() => expect(fileDlg()).toBeNull(), { timeout: 10_000 });
      await remount({ list: withOtherCwd });
    }
    coords.mockRestore();
  });

  it("a docked session's file dialog hides the panel actions that would target the shown session", async () => {
    await openDockedFile();
    expect(document.querySelector("[data-testid=open-in-editor]")).toBeNull();
  });

  it("attached images and typed draft text survive dock and undock", async () => {
    await remount({ docked: {}, active: S2 });
    const mainBox = () => [...el.querySelectorAll<HTMLTextAreaElement>('[data-testid="session-area"] textarea[aria-label="Prompt"]')].find((b) => !b.closest('[style*="display: none"], .hidden'))!;
    const undock = async () => {
      el.querySelector(`[data-docked-tab="${S2}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
      menuItem("docked-move-main").click(); await settleDom();
    };
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", { value: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
    await act(async () => {
      mainBox().dispatchEvent(paste);
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(el.querySelectorAll('[data-testid="image-strip"] img')).toHaveLength(1);
    await (await tabMenu(S2))("Move to side panel");
    expect(el.querySelectorAll(`[data-docked-session="${S2}"] [data-testid="image-strip"] img`)).toHaveLength(1);
    await undock();
    expect(el.querySelectorAll('[data-testid="session-area"] [data-testid="image-strip"] img')).toHaveLength(1);
    const type = async (box: HTMLTextAreaElement, text: string) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, text);
        box.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    await type(mainBox(), "half typed");
    expect(mainBox().value).toBe("half typed");
    await (await tabMenu(S2))("Move to side panel");
    expect(prompt(S2)).not.toBeNull();
    expect((prompt(S2) as HTMLTextAreaElement).value).toBe("half typed");
    await undock();
    expect(tabIds()).toContain(S2);
    expect(mainBox().value).toBe("half typed");
  });
});

describe("GH-400 an artifact as a tab", () => {
  const PART = "toolu_art1";
  const REF = `artifact:${ID}:${PART}`;
  const publish = { type: "tool_call", id: PART, toolUseId: PART, tool: "Artifact", input: { file_path: "/p/demo/dash.html", title: "Sales dashboard" }, status: "done" };
  const tabIds = () => [...el.querySelectorAll<HTMLElement>('[data-testid="tab"]')].map((t) => t.dataset.tabId);
  const stripTab = (id: string) => el.querySelector<HTMLElement>(`[data-tab-id="${id}"]`)!;
  const bodyOf = (ref: string) => el.querySelector<HTMLElement>(`[data-pane-tab-body="${ref}"]`);
  const previews = () => sent.filter((m) => m.type === "artifact.preview") as unknown as { sessionId: string; partId: string }[];
  const toSession = () => act(async () => void ((location.hash = `#${ID}`), window.dispatchEvent(new HashChangeEvent("hashchange"))));
  const menu = async (id: string) => act(async () => void stripTab(id).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })));
  const menuItem = (id: string) => document.querySelector<HTMLElement>(`[data-testid="tab-menu-${id}"]`);
  /** The card of the publish part, expanded, with its Open in tab button. */
  const openInTab = async () => {
    const card = el.querySelector<HTMLElement>('[data-testid="tool-card"]')!;
    if (!card.querySelector('[data-testid="artifact-publish"]')) { card.querySelector<HTMLElement>("button")!.click(); await settleDom(); }
    [...el.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === "Open in tab")!.click(); await settleDom();
    await settle();
  };
  async function mount(tabs?: string[], title: string | undefined = "From reply") {
    if (tabs) localStorage.setItem("claude-ui.tabs", JSON.stringify(tabs));
    sent.length = 0;
    return remount({ "artifact.preview": { url: `/artifact/${"a".repeat(32)}/dash.html?v=1`, size: 1, mtime: 1, ...(title && { title }) } });
  }
  const publishPart = async () => {
    await emit({ type: "event", sessionId: ID, seq: 1, part: publish }); await settleDom();
    await emit({ type: "event", sessionId: ID, seq: 2, part: { type: "tool_result", id: `${PART}:result`, toolUseId: PART, output: "https://claude.ai/artifact/AbC123", isError: false } }); await settleDom();
  };

  it("Open in tab opens artifact:<sid>:<part> right of the session, active, titled, fill frame owned by the session, strip focused; again: still one tab", async () => {
    const restore = await mount();
    const spy = vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as never);
    try {
      await publishPart();
      await openInTab();
      expect(tabIds()).toEqual([ID, REF]);
      expect(location.hash).toBe(`#${encodeURIComponent(REF)}`);
      expect(stripTab(REF).textContent).toContain("Sales dashboard");
      expect(document.activeElement).toBe(stripTab(REF).querySelector('[role="tab"]'));
      expect(bodyOf(REF)!.querySelector("iframe")!.getAttribute("sandbox")).toBe("allow-scripts");
      expect(previews().filter((m) => m.sessionId === ID && m.partId === PART).length).toBeGreaterThan(0);
      await toSession();
      await openInTab();
      expect(tabIds()).toEqual([ID, REF]);
      expect(location.hash).toBe(`#${encodeURIComponent(REF)}`);
    } finally {
      spy.mockRestore();
      restore();
    }
  });

  it("a stored tab whose part is not loaded takes its title from the reply; without a title: Artifact", async () => {
    let restore = await mount([ID, REF]);
    try {
      expect(stripTab(REF).textContent).toContain("From reply");
    } finally {
      restore();
    }
    restore = await mount([ID, REF], "");
    try {
      expect(stripTab(REF).textContent).toContain("Artifact");
    } finally {
      restore();
    }
  });

  it("switching away and back asks for no new URL (the page keeps running)", async () => {
    const restore = await mount([ID, REF]);
    try {
      const n = previews().length;
      expect(n).toBe(1);
      await toSession();
      stripTab(REF).querySelector<HTMLElement>('[role="tab"]')!.click(); await settleDom();
      expect(previews()).toHaveLength(n);
    } finally {
      restore();
    }
  });

  it("closing asks nothing; Reopen closed tab brings it back", async () => {
    const restore = await mount([ID, REF]);
    const ask = vi.spyOn(window, "confirm");
    try {
      await menu(REF);
      menuItem("close")!.click(); await settleDom();
      expect(tabIds()).toEqual([ID]);
      expect(ask).not.toHaveBeenCalled();
      await press({ key: "T", code: "KeyT", altKey: true, shiftKey: true });
      expect(tabIds()).toEqual([ID, REF]);
    } finally {
      ask.mockRestore();
      restore();
    }
  });

  it("the tab menu: no dock moves or file entries; Split right shows it beside its session", async () => {
    const restore = await mount([ID, REF]);
    try {
      await menu(REF);
      for (const gone of ["moveSide", "moveBottom", "moveToFiles", "copyPath", "revealInFiles"]) expect(menuItem(gone)).toBeNull();
      expect(menuItem("goToSession")).not.toBeNull();
      expect(menuItem("splitRight")!.hasAttribute("data-disabled")).toBe(false);
      menuItem("splitRight")!.click(); await settleDom();
      expect(el.querySelector(`[data-testid="split"][data-pane-tab-body="${REF}"]`)).not.toBeNull();
    } finally {
      restore();
    }
  });
});

describe("GH-176 Artifacts pane", () => {
  const PART = "toolu_art1";
  const REF = `artifact:${ID}:${PART}`;
  const publish = { type: "tool_call", id: PART, toolUseId: PART, tool: "Artifact", input: { file_path: "/p/demo/dash.html", title: "Sales dashboard" }, status: "done", endedAt: Date.now() };
  const sideTabs = () => [...el.querySelectorAll<HTMLElement>('[data-testid="side-panel"] [data-testid^="pane-"]')].map((b) => b.getAttribute("data-testid"));
  const tabIds = () => [...el.querySelectorAll<HTMLElement>('[data-testid="tab"]')].map((t) => t.dataset.tabId);
  const layoutNow = () => JSON.parse(localStorage.getItem("claude-ui.layout") ?? "null") as { areas: { side: string[]; main: string[] } } | null;
  const send = (seq: number, part: unknown) => act(async () => emit({ type: "event", sessionId: ID, seq, part }));
  const mountWith = () => remount({ "artifact.preview": { url: `/artifact/${"a".repeat(32)}/dash.html?v=1`, size: 1, mtime: 1 } });
  const menu = async (id: string) => act(async () => void el.querySelector<HTMLElement>(`[data-tab-id="${id}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })));
  const rows = () => [...el.querySelectorAll<HTMLElement>('[data-testid="side-panel"] [role="option"]')];
  const toSession = () => act(async () => void ((location.hash = `#${ID}`), window.dispatchEvent(new HashChangeEvent("hashchange"))));
  afterEach(() => resetArtifactSelection());

  it("a dock pane that is not selected requests no preview (Changes selected); selecting Artifacts then does", async () => {
    const restore = await mountWith();
    try {
      sent.length = 0;
      await send(1, publish);
      await pickSide(/changes/i);
      await (new Promise((r) => setTimeout(r, 40))); await settleDom();
      expect(sent.filter((m) => m.type === "artifact.preview")).toEqual([]);
      await pickSide(/artifacts/i);
      expect(sent.some((m) => m.type === "artifact.preview")).toBe(true);
    } finally {
      restore();
    }
  });

  it("narrow: Move to Artifacts on an artifact tab shows the preview of that artifact, for its own session", async () => {
    const OTHER = "99999999-8888-7777-6666-555555555555";
    const other: SessionListItem = { ...session, id: OTHER, title: "Other" };
    localStorage.setItem("claude-ui.tabs", JSON.stringify([ID, OTHER, REF]));
    location.hash = `#${encodeURIComponent(REF)}`;
    const restore = await remount({ "session.list": { sessions: [session, other], projects: ["/p/demo"] }, "session.subscribe": (m: { sessionId: string }) => ({ logEpoch: "e1", session: m.sessionId === OTHER ? other : session }), "artifact.preview": { url: `/artifact/${"a".repeat(32)}/dash.html?v=1`, size: 1, mtime: 1 } });
    try {
      await send(1, publish);
      width = 800;
      window.dispatchEvent(new Event("resize")); await settleDom();
      await menu(REF);
      document.querySelector<HTMLElement>('[data-testid="tab-menu-moveToArtifacts"]')!.click(); await settleDom();
      await (new Promise((r) => setTimeout(r, 40))); await settleDom();
      expect(tabIds()).not.toContain(REF);
      expect(location.hash).toBe(`#${ID}`);
      expect(el.querySelector('[data-testid="artifacts-preview"] iframe')).not.toBeNull();
    } finally {
      width = 1440;
      restore();
    }
  });

  it("the dock tab appears only once the session has a done publish; the pane lists it and previews the newest", async () => {
    const restore = await mountWith();
    try {
      expect(sideTabs()).not.toContain("pane-artifacts");
      await send(1, { ...publish, status: "running" });
      expect(sideTabs()).not.toContain("pane-artifacts");
      await send(2, publish);
      expect(sideTabs()).toContain("pane-artifacts");
      await pickSide(/artifacts/i);
      expect(rows().map((r) => r.textContent)).toEqual([expect.stringContaining("Sales dashboard")]);
      expect(sent.some((m) => m.type === "artifact.preview" && (m as { partId?: string }).partId === PART)).toBe(true);
    } finally {
      restore();
    }
  });

  it("Open in tab opens artifact:<sid>:<part>; its tab menu Move to Artifacts closes it and selects the row", async () => {
    const restore = await mountWith();
    try {
      await send(1, publish);
      await pickSide(/artifacts/i);
      [...el.querySelectorAll<HTMLButtonElement>('[data-testid="side-panel"] button')].find((b) => b.textContent?.trim() === "Open in tab")!.click(); await settleDom();
      await (new Promise((r) => setTimeout(r, 40))); await settleDom();
      expect(tabIds()).toEqual([ID, REF]);
      await menu(REF);
      document.querySelector<HTMLElement>('[data-testid="tab-menu-moveToArtifacts"]')!.click(); await settleDom();
      expect(tabIds()).toEqual([ID]);
      expect(rows()[0]!.getAttribute("aria-selected")).toBe("true");
    } finally {
      restore();
    }
  });

  it("the move command takes Artifacts to the main area: an artifacts:<sid> tab opens, the dock tab is gone", async () => {
    const restore = await mountWith();
    try {
      await send(1, publish);
      await press({ key: "k", code: "KeyK", ctrlKey: true });
      await act(async () => {
        const input = document.querySelector<HTMLInputElement>('[data-testid="palette"] input')!;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Move artifacts to main");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      document.querySelector<HTMLElement>('[data-testid="palette"] [role="option"]')!.click(); await settleDom();
      await (new Promise((r) => setTimeout(r, 40))); await settleDom();
      expect(tabIds()).toEqual([ID, `artifacts:${ID}`]);
      expect(layoutNow()!.areas.main).toEqual(["artifacts"]);
      expect(sideTabs()).not.toContain("pane-artifacts");
      await toSession();
    } finally {
      restore();
    }
  });
});

describe("recommendations hooks (GH-518)", () => {
  const toastText = () => [...document.querySelectorAll('[data-testid="toast"]')].map((t) => t.textContent ?? "").join("|");
  const usage = (percentage: number) => ({ totalTokens: percentage * 10, maxTokens: 1000, percentage, categories: [] });
  const state = (seq: number, st: string) => act(async () => emit({ type: "event", sessionId: ID, seq, part: { type: "session_state", id: "session_state", state: st } }));
  let vis = "visible";
  const setVis = (v: string) => act(async () => ((vis = v), void document.dispatchEvent(new Event("visibilitychange"))));
  const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
  beforeEach(() => {
    resetPageForTests();
    localStorage.clear();
    vis = "visible";
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => vis });
  });
  afterEach(() => void Reflect.deleteProperty(document, "visibilityState"));
  const sendHello = async () => {
    await typeInto(promptBox(), "hello");
    await press({ key: "Enter" }, promptBox());
  };

  it("lifecycle attributes: session area and <html> follow thinking, waiting, idle; a finish flags the area", async () => {
    const area = () => document.querySelector<HTMLElement>('[data-part="session-area"]')!;
    const html = document.documentElement;
    await sendHello();
    await state(1, "running");
    expect([area().dataset.phase, html.dataset.phase]).toEqual(["thinking", "thinking"]);
    expect(area().hasAttribute("data-just-finished")).toBe(false);
    await state(2, "needs_input");
    expect([area().dataset.phase, html.dataset.phase]).toEqual(["waiting", "waiting"]);
    await state(3, "running");
    await state(4, "idle");
    expect([area().dataset.phase, html.dataset.phase]).toEqual(["idle", "idle"]);
    expect(area().hasAttribute("data-just-finished")).toBe(true);
  });

  it("context breakdown: the turn's context_usage after the idle state decides, not the previous one", async () => {
    await sendHello();
    await state(1, "running");
    await state(2, "idle");
    expect(toastText()).not.toContain("Context is half full");
    await emit({ type: "event", sessionId: ID, seq: 3, part: { type: "context_usage", id: "cu", usage: usage(62) } }); await settleDom();
    expect(toastText()).toContain("Context is half full. See what uses it.");
  });

  it("context breakdown: a /compact that leaves 14% never says half full", async () => {
    await sendHello();
    await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "context_usage", id: "cu", usage: usage(62) } }); await settleDom();
    await state(2, "running");
    await state(3, "idle");
    await emit({ type: "event", sessionId: ID, seq: 4, part: { type: "context_usage", id: "cu", usage: usage(14) } }); await settleDom();
    expect(toastText()).not.toContain("Context is half full");
  });

  it("keep computer awake: daemon_slept, then the page hidden and visible again, offers it", async () => {
    const restore = await remount({ "settings.get": { settings: { orchestration: {}, notifications: { desktop: false }, power: { keepAwake: false } }, daemon: { host: "h", keepAwake: { supported: true } } } });
    try {
      await slept({ type: "daemon_slept", at: 1, gapMs: 61_000 }); await settleDom();
      await setVis("hidden");
      await setVis("visible");
      // The first connection only remembers it; the offer waits for the next return to the page.
      expect(toastText()).toContain("This computer slept during a run");
    } finally {
      restore();
    }
  });

  it("keep computer awake: daemon_slept on a reconnect shows it at once", async () => {
    const restore = await remount({ "settings.get": { settings: { orchestration: {}, notifications: { desktop: false }, power: { keepAwake: false } }, daemon: { host: "h", keepAwake: { supported: true } } } });
    try {
      await slept({ type: "daemon_slept", at: 1, gapMs: 61_000 }); await settleDom();
      expect(toastText()).not.toContain("This computer slept");
      await reconnect(); await settleDom();
      await wait(20);
      await slept({ type: "daemon_slept", at: 2, gapMs: 61_000 }); await settleDom();
      expect(toastText()).toContain("This computer slept during a run. Keep it awake while sessions run?");
    } finally {
      restore();
    }
  });

  describe("GH-1477 rules", () => {
    beforeEach(() => resetTipsForTests());
    const shownRules = () => (JSON.parse(localStorage.getItem("claude-ui.recommendations") ?? "{}") as { shown?: string[] }).shown ?? [];
    const toastButton = (label: string) => [...document.querySelectorAll<HTMLElement>('[data-testid="toast"] button')].find((b) => b.textContent?.trim() === label)!;
    const send = async (text: string) => {
      await typeInto(promptBox(), text);
      await press({ key: "Enter" }, promptBox());
      await settle();
    };
    const PROMPT = "please run the nightly report";

    it("scheduledTasks: the same prompt four times offers the Scheduled page; Show me opens it", async () => {
      const restore = await remount({ "schedule.list": { tasks: [] } });
      try {
        for (let i = 0; i < 3; i++) await send(PROMPT);
        expect(toastText()).not.toContain("Run it on a schedule");
        await send(`  ${PROMPT.toUpperCase()} `);
        await vi.waitFor(() => expect(toastText()).toContain("You send this prompt often. Run it on a schedule?"));
        await act(async () => toastButton("Show me").click()); await settle();
        expect(location.hash).toBe("#scheduled");
      } finally {
        restore();
      }
    });

    it.each([
      ["a task exists", () => ({ tasks: [{ id: "t" }] })],
      ["an older daemon refuses schedule.list", () => Promise.reject(new Error("unknown request"))],
    ])("scheduledTasks: nothing is offered or marked when %s", async (_name, reply) => {
      const restore = await remount({ "schedule.list": reply });
      try {
        sent.length = 0;
        for (let i = 0; i < 4; i++) await send(PROMPT);
        await vi.waitFor(() => expect(sent.some((m) => m.type === "schedule.list")).toBe(true));
        await settle();
        expect(toastText()).not.toContain("Run it on a schedule");
        expect(shownRules()).toEqual([]);
      } finally {
        restore();
      }
    });

    it("scheduledTasks: the same prompt with a large paste counts as one, whatever the paste's id is", () => {
      // Typed text is escaped, so a sent paste block cannot be typed into the box: call the trigger itself.
      for (const id of ["aaaa", "bbbb", "cccc"]) prompted({} as never, { id: ID, cwd: "/p/demo" }, `${PROMPT}\n\n<pasted_content id="${id}">\nlong text\n</pasted_content id="${id}">\n`, []);
      const stored = JSON.parse(localStorage.getItem("claude-ui.recommendations")!) as { prompts: { n: number }[] };
      expect(stored.prompts.map((x) => x.n)).toEqual([3]);
    });

    const PROJECTS = Array.from({ length: 8 }, (_, i) => `/p/repo${i}`);
    const openAnotherTab = async () => {
      await press({ key: "t", code: "KeyT", altKey: true });
      await settle();
    };
    it.each([
      ["no Workspace", [], true],
      ["a Workspace", [{ id: "w1", name: "Work", projects: ["/p/demo"] }], false],
    ])("workspaces: 8 projects and %s", async (_name, workspaces, offered) => {
      const restore = await remount({ "session.list": { sessions: [session], projects: PROJECTS }, "settings.get": { settings: { orchestration: {}, notifications: { desktop: false }, workspaces: { list: workspaces } } } });
      try {
        await openNewTab();
        await settle();
        if (!offered) return void expect(toastText()).not.toContain("Group them in a workspace");
        await vi.waitFor(() => expect(toastText()).toContain("Many projects in the sidebar. Group them in a workspace?"));
        await act(async () => toastButton("Show me").click()); await settle();
        await vi.waitFor(() => expect(document.querySelector('[data-testid="workspace-dialog"]')).not.toBeNull());
      } finally {
        restore();
      }
    });

    it.each([
      ["three messages that quote one reply offer Discuss with the reply's Markdown", false],
      ["a message without a quote resets the run", true],
    ])("discuss: %s", async (_name, unquoted) => {
      await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "user_text", id: "u1", text: "go", images: [] } });
      const REPLY = "Alpha beta\n\n- gamma\n- delta";
      await emit({ type: "event", sessionId: ID, seq: 2, part: { type: "assistant_text", id: "m1:0", text: REPLY, streaming: false } });
      await emit({ type: "event", sessionId: ID, seq: 3, part: { type: "turn_result", id: "r1", durationMs: 1, usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheCreationTokens: 0 }, isError: false } });
      await vi.waitFor(() => expect(el.querySelector("[data-discuss-part]")).not.toBeNull());
      const sendQuoted = async (question: string) => {
        await act(async () => [...el.querySelectorAll<HTMLElement>("[data-discuss-part] button")].find((b) => b.textContent?.trim() === "Quote in prompt")!.click()); await settle();
        await typeInto(promptBox(), `${promptBox().value}${question}`);
        await press({ key: "Enter" }, promptBox());
        await settle();
      };
      await sendQuoted("why?");
      await sendQuoted("and how?");
      expect(toastText()).not.toContain("Discuss its points");
      if (unquoted) await send("unrelated");
      await sendQuoted("what else?");
      if (unquoted) return void expect(toastText()).not.toContain("Discuss its points");
      await vi.waitFor(() => expect(toastText()).toContain("Several messages about one reply. Discuss its points separately?"));
      sent.length = 0;
      await act(async () => toastButton("Show me").click()); await settle();
      await vi.waitFor(() => expect(document.querySelector("[data-aside-overlay]")).not.toBeNull());
      expect(sent.some((m) => m.type === "session.prompt" || m.type === "discussion.point")).toBe(false);
      const ask1 = () => document.querySelector<HTMLTextAreaElement>("[data-aside-overlay] textarea");
      await vi.waitFor(() => expect(ask1()).not.toBeNull());
      await typeInto(ask1()!, "why?");
      await press({ key: "Enter" }, ask1()!);
      await settle();
      expect(sent).toContainEqual(expect.objectContaining({ type: "discussion.point", reply: REPLY }));
    });

    const ask = async (seq: number, decision: "allow" | "deny", tool = "bash") => {
      const part = { type: "permission_request", id: `p${seq}`, requestId: `r${seq}`, toolUseId: `t${seq}`, tool, input: { command: "ls" }, suggestions: [], settled: false };
      await emit({ type: "event", sessionId: ID, seq: seq * 2, part }); await settleDom();
      const label = decision === "allow" ? /^Allow( once)?$/ : /^(Deny|No)/;
      await act(async () => [...el.querySelectorAll<HTMLElement>('[data-testid="permission-panel"] button')].find((b) => label.test(b.textContent!.trim()))!.click());
      await emit({ type: "event", sessionId: ID, seq: seq * 2 + 1, part: { ...part, settled: true, decision } }); await settle();
    };
    const asEngine = (engine: string, extra: Partial<SessionListItem> = {}) => {
      const s = { ...session, engine, permissionModes: ["default", "auto"], ...extra };
      const opencode = { engine: "opencode", capabilities: { permissionModes: ["default"] }, permissionModes: ["default", "auto"] };
      // The default permission mode `auto` is Claude's: it says nothing about OpenCode.
      return remount({ "settings.get": { settings: { orchestration: {}, notifications: { desktop: false }, sessions: { defaultMode: "auto" } } }, "session.list": { sessions: [s], projects: ["/p/demo"], engines: [opencode] }, "session.subscribe": { logEpoch: "e1", session: s }, "models.list": { models: [{ value: "default", displayName: "Default", supportsAutoMode: true }] }, "permission.respond": { settled: true }, "session.setPermissionMode": { session: { ...s, permissionMode: "auto" } } });
    };

    it("openCodeAuto: four allows in a row offer Auto mode; Turn on sets it for the session", async () => {
      const restore = await asEngine("opencode");
      try {
        for (let i = 1; i <= 3; i++) await ask(i, "allow");
        expect(toastText()).not.toContain("Let Auto mode decide");
        await ask(4, "allow");
        await vi.waitFor(() => expect(toastText()).toContain("Many approvals in a row. Let Auto mode decide in this session?"));
        sent.length = 0;
        await act(async () => toastButton("Turn on").click()); await settle();
        expect(sent).toContainEqual({ type: "session.setPermissionMode", sessionId: ID, mode: "auto" });
      } finally {
        restore();
      }
    });

    it.each([
      ["a deny resets the count", "opencode", ["allow", "allow", "allow", "deny", "allow"]],
      ["a Claude session", "claude", ["allow", "allow", "allow", "allow"]],
      ["a worker", "opencode", ["allow", "allow", "allow", "allow"], { coordinatorId: "c1" }],
      ["the app's own tools", "opencode", ["allow", "allow", "allow", "allow"], {}, "mcp__claude-ui__inline_task"],
    ] as const)("openCodeAuto: not offered: %s", async (_name, engine, decisions, extra = {}, tool: string = "bash") => {
      const restore = await asEngine(engine, extra);
      try {
        for (const [i, d] of decisions.entries()) await ask(i + 1, d, tool);
        await settle();
        expect(toastText()).not.toContain("Let Auto mode decide");
      } finally {
        restore();
      }
    });
  });

  describe("GH-722 rules", () => {
    const shownText = () => toastText();
    const bashLine = async (line: string) => {
      promptBox().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "!" })); await settleDom();
      const box = el.querySelector<HTMLTextAreaElement>('[data-testid="prompt-box"] textarea')!;
      await typeInto(box, line);
      await press({ key: "Enter" }, box);
      await wait(20);
    };

    it("commitInChanges: the second git commit or git add line with changed files offers the commit box; ls does not, and without changed files nothing shows", async () => {
      replies["session.bash"] = {};
      await bashLine("git add -A");
      await bashLine("git commit -m x");
      expect(shownText()).not.toContain("Commit checked files");
      // Fresh counts for the run with changed files.
      resetPageForTests();
      localStorage.clear();
      await emit({ type: "event", sessionId: ID, seq: 1, part: { type: "tool_call", id: "e1", toolUseId: "e1", tool: "Edit", input: { file_path: "/p/demo/a.ts", old_string: "a", new_string: "b" }, status: "done" } }); await settleDom();
      await emit({ type: "event", sessionId: ID, seq: 2, part: { type: "tool_result", id: "e1:result", toolUseId: "e1", output: "ok", isError: false } }); await settleDom();
      await bashLine("ls");
      await bashLine("ls");
      await bashLine("git status");
      expect(shownText()).not.toContain("Commit checked files");
      await bashLine("git add -A");
      expect(shownText()).not.toContain("Commit checked files");
      await bashLine("git commit -m x");
      expect(shownText()).toContain("Commit checked files from the Changes tab, with an AI message.");
      expect(collapse(document.querySelector('[data-testid="toast"] button')!.textContent)).toBe("Show me");
    });

    it("expandChip: the third pasted-text chip shows the tip; a short paste counts nothing", async () => {
      const paste = (text: string) =>
        act(async () => {
          const e = new Event("paste", { bubbles: true, cancelable: true });
          Object.defineProperty(e, "clipboardData", { value: { files: [], getData: () => text } });
          promptBox().dispatchEvent(e);
        });
      const big = "x\ny\nz\nw\n".repeat(3);
      await paste("short");
      await paste(big);
      await paste(big);
      expect(shownText()).not.toContain("Expand turns a chip");
      await paste(big);
      expect(shownText()).toContain("Expand turns a chip back into text.");
    });

    it("filePaste: the third Attach click shows the tip", async () => {
      const attach = () => act(async () => el.querySelector<HTMLElement>('[data-testid="attach"]')!.click());
      await attach();
      await attach();
      expect(shownText()).not.toContain("Copy a file in Finder");
      await attach();
      expect(shownText()).toContain("Copy a file in Finder or Explorer and paste it in the prompt.");
    });

    it("switchAccount: a hit usage limit with 2 or more accounts offers the switcher; one account does not", async () => {
      const hit = { plan: "Max", windows: [], status: "rejected" };
      await planUsage({ ...hit, status: "allowed" }); await settleDom();
      await planUsage(hit); await settleDom();
      expect(shownText(), "only the CLI login").not.toContain("Another account");
      localStorage.clear();
      resetPageForTests();
      const restore = await remount({ "settings.get": { settings: { orchestration: {}, notifications: { desktop: false }, claude: { account: "cli" } }, claudeAccounts: [{ id: "a1", name: "Work" }], daemon: { host: "h" } } });
      try {
        await planUsage({ ...hit, status: "allowed" }); await settleDom();
        await planUsage(hit); await settleDom();
        expect(shownText()).toContain("Another account is available. Switch?");
        await planUsage(hit); await settleDom(); // still rejected: not a new hit
      } finally {
        restore();
      }
    });

    it("defaultMode: the same other mode picked in three new sessions in a row offers it; Turn on saves it; a mode pick in a session does not count", async () => {
      const wide = { ...session, permissionModes: ["default", "acceptEdits", "plan", "auto"] };
      const restore = await remount({ "session.list": { sessions: [wide], projects: ["/p/demo"], permissionModes: ["default", "acceptEdits", "plan", "auto"] }, "session.subscribe": { logEpoch: "e1", session: wide }, "session.setPermissionMode": { session: { ...wide, permissionMode: "plan" } }, "settings.set": { settings: {} } });
      try {
        const tab = '[data-testid="new-session-tab"]';
        await pickOption('[data-testid="mode-select"]', "Plan mode"); // an existing session
        for (let i = 0; i < 3; i++) {
          if (i) { el.querySelector<HTMLElement>('[data-testid="tab-close-active"]')!.click(); await settleDom(); }
          await openNewTab();
          expect(shownText()).not.toContain("the default for new sessions");
          await pickOption(`${tab} [data-testid="mode-select"]`, "Plan mode");
          // A mode pick in an existing session does not count: the offer comes with the third pick in a new session.
          if (i < 2) expect(shownText()).not.toContain("the default for new sessions");
        }
        expect(shownText()).toContain("Make Plan mode the default for new sessions?");
        sent.length = 0;
        [...document.querySelectorAll<HTMLElement>('[data-testid="toast"] button')].find((b) => b.textContent?.trim() === "Turn on")!.click(); await settleDom();
        expect(sent).toContainEqual({ type: "settings.set", patch: { sessions: { defaultMode: "plan" } } });
      } finally {
        restore();
      }
    });
  });

  describe("push", () => {
    const stubPush = () => {
      vi.stubGlobal("isSecureContext", true);
      vi.stubGlobal("PushManager", class {});
      vi.stubGlobal("Notification", { permission: "default" });
      Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { addEventListener() {}, removeEventListener() {}, ready: Promise.resolve({ pushManager: { getSubscription: async () => null } }) } });
    };
    afterEach(() => (vi.unstubAllGlobals(), void Reflect.deleteProperty(navigator, "serviceWorker")));
    const settings = { "settings.get": { settings: { orchestration: {}, notifications: { desktop: false } } } };

    it("hidden, a session needs input, visible again: offered", async () => {
      stubPush();
      const restore = await remount(settings);
      try {
        await setVis("hidden");
        await state(1, "running");
        await state(2, "needs_input");
        expect(toastText()).not.toContain("needed you");
        await setVis("visible");
        expect(toastText()).toContain("A session needed you while this page was hidden. Turn on push notifications?");
      } finally {
        restore();
      }
    });

    // The subscribe reply says events up to seq 5 are a replay.
    const replaying = { ...settings, "session.subscribe": { logEpoch: "e1", seq: 5, session } };

    it.each([
      ["a dead socket: hidden, visible while still connected, then the reconnect's replayed needs_input is offered", 3, true],
      ["a live permission request in the window after a reconnect, page visible, shows no tip", 6, false],
    ])("%s", async (_name, seq, offered) => {
      stubPush();
      const restore = await remount(replaying);
      try {
        await setVis("hidden");
        await setVis("visible");
        await reconnect(); await settleDom();
        await state(seq, "needs_input"); // seq 3 <= 5: replayed; seq 6 > 5: live
        if (offered) expect(toastText()).not.toContain("needed you");
        await wait(900);
        if (offered) expect(toastText()).toContain("A session needed you while this page was hidden");
        else expect(toastText()).not.toContain("needed you");
      } finally {
        restore();
      }
    });
  });
});

it("a session whose engine has no plan usage shows no plan account and no shell mode", async () => {
  const usage = { plan: "Max", windows: [], status: "allowed" };
  await planUsage(usage); await settleDom();
  const bang = () => act(async () => void promptBox().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "!" })));
  await bang();
  expect(el.querySelector('[data-testid="bash-mode"]')).not.toBeNull();
  const noPlan = { ...session, engine: "opencode", capabilities: { permissionModes: ["default"], effort: false, rewind: false, fork: false, steering: false, slashCommands: false, planMeter: false, account: false, contextUsage: false, shell: false } };
  const restore = await remount({ "session.list": { sessions: [noPlan], projects: ["/p/demo"] }, "session.subscribe": { logEpoch: "e1", session: noPlan } });
  try {
    await planUsage(usage); await settleDom();
    expect(el.querySelector('[data-testid="plan-account"]')).toBeNull();
    await bang();
    expect(el.querySelector('[data-testid="bash-mode"]')).toBeNull();
  } finally {
    restore();
  }
});

describe("events applied as one batch (GH-760)", { tags: ["regression"] }, () => {
  const events = [
    { type: "event", sessionId: ID, seq: 1, part: { type: "user_text", id: "u1", text: "hello", images: [] } },
    { type: "event", sessionId: ID, seq: 2, part: { type: "session_state", id: "session_state", state: "running" } },
    { type: "event", sessionId: ID, seq: 3, part: { type: "user_text", id: "u2", text: "second", images: [] } },
    { type: "event", sessionId: ID, seq: 4, part: { type: "user_text", id: "u2", text: "second one", images: [] } },
    { type: "event", sessionId: ID, seq: 5, part: { type: "session_state", id: "session_state", state: "idle" } },
  ];
  const shown = () => ({
    users: [...el.querySelectorAll('[data-testid="user-message"]')].map((n) => n.textContent?.trim()),
    assistant: [...el.querySelectorAll('[data-testid="assistant-text"]')].map((n) => n.textContent),
  });

  it("one batch of events renders the same transcript as the same events one by one", async () => {
    for (const e of events) { await emit(e); await settleDom(); }
    const oneByOne = shown();
    expect(oneByOne.users.map((u) => u?.slice(0, 5))).toEqual(["hello", "secon"]);
    expect(oneByOne.users[1]).toContain("second one");
    await rerender();
    await emitBatch(events); await settleDom();
    expect(shown()).toEqual(oneByOne);
  });
});

// GH-900: the meter follows the account of the shown Session's Project.
describe("plan meter of a Project that overrides the Claude account (GH-900)", () => {
  const use = (percent: number, account?: string, status = "allowed") => ({ plan: "Max", account, windows: [{ kind: "session", label: "Current session", percent, resetsAt: null, severity: "normal", active: true }], status });
  const OVERRIDE = { settings: { orchestration: {}, claude: { account: "a1" }, projects: { overrides: { local: { "/p/demo": { account: "b2" } } } } }, claudeAccounts: [{ id: "a1", name: "Alpha" }, { id: "b2", name: "Beta" }], daemon: { host: "h" } };
  const other = { ...session, id: "00000000-0000-4000-8000-0000000000a9", cwd: "/p/other", title: "Other" };
  const toastText = () => [...document.querySelectorAll('[data-testid="toast"]')].map((t) => t.textContent ?? "").join("|");
  const meterEl = () => el.querySelector<HTMLElement>('[data-testid="plan-meter"]');
  const feed = async () => {
    await planUsage(use(10, "Alpha")); await settleDom();
    await accountUsage("a1", use(10, "Alpha")); await settleDom();
    await accountUsage("b2", use(70, "Beta")); await settleDom();
  };

  it("a Session in the overriding Project shows that account's usage and the chip; a Session in another Project shows the global account's", async () => {
    const restore = await remount({ "settings.get": OVERRIDE, "session.list": { sessions: [session, other], projects: ["/p/demo", "/p/other"] }, "session.subscribe": (m: { sessionId: string }) => ({ logEpoch: "e1", session: m.sessionId === other.id ? other : session }) });
    try {
      await feed();
      expect(squash(meterEl()!.textContent)).toBe("70%Beta");
      expect(meterEl()!.getAttribute("aria-label")).toContain("Beta (Project demo)");
      location.hash = `#${other.id}`;
      localStorage.setItem("claude-ui.tabs", JSON.stringify([ID, other.id]));
      await rerender();
      await feed();
      expect(collapse(meterEl()!.textContent)).toBe("10%");
      expect(meterEl()!.querySelector('[data-testid="plan-account-chip"]')).toBeNull();
    } finally {
      location.hash = `#${ID}`;
      restore();
    }
  });

  it("the popover switcher writes the Project's override, never the global account; Global unsets it", async () => {
    const restore = await remount({ "settings.get": OVERRIDE, "settings.set": { settings: {} } });
    try {
      await feed();
      sent.length = 0;
      meterEl()!.click(); await settleDom();
      const rows = [...document.querySelectorAll<HTMLElement>('[data-testid="plan-account-option"]')];
      expect(rows.map((r) => r.textContent?.trim())).toEqual(["Global (Alpha)", "CLI login", "Alpha", "Beta"]);
      rows[1]!.click(); await settleDom();
      expect(sent.filter((m) => m.type === "settings.set")).toEqual([{ type: "settings.set", patch: { projects: { overrides: { local: { "/p/demo": { account: "cli" } } } } } }]);
      sent.length = 0;
      rows[0]!.click(); await settleDom();
      expect(sent.filter((m) => m.type === "settings.set")).toEqual([{ type: "settings.set", patch: { projects: { overrides: {} } } }]);
    } finally {
      restore();
    }
  });

  it("an override whose usage is not known yet hides the meter instead of showing the global account's", async () => {
    const restore = await remount({ "settings.get": OVERRIDE });
    try {
      await planUsage(use(10, "Alpha")); await settleDom();
      await accountUsage("a1", use(10, "Alpha")); await settleDom();
      expect(meterEl()).toBeNull();
    } finally {
      restore();
    }
  });

  it("a daemon without account_usage keeps the global meter", async () => {
    const restore = await remount({ "settings.get": OVERRIDE });
    try {
      await planUsage(use(10, "Alpha")); await settleDom();
      expect(collapse(meterEl()!.textContent)).toBe("10%");
    } finally {
      restore();
    }
  });

  it("the limit offer follows the shown Session's account: another account's limit does not offer, the shown one's does", async () => {
    const restore = await remount({ "settings.get": OVERRIDE });
    try {
      await feed();
      await accountUsage("a1", use(100, "Alpha", "rejected")); await settleDom();
      expect(toastText(), "global account limited, Project Session shown").not.toContain("Another account");
      await accountUsage("b2", use(100, "Beta", "rejected")); await settleDom();
      expect(toastText()).toContain("Another account is available. Switch?");
    } finally {
      restore();
    }
  });
});

// GH-1364: Codex has one login of its own; its limits are never those of a Claude account.
describe("plan meter of a Codex session", () => {
  const use = (percent: number, plan: string, status = "allowed") => ({ plan, windows: [{ kind: "session", label: "Current session", percent, resetsAt: null, severity: "normal", active: true }], status, ...(status === "rejected" && { statusLimit: "Current session" }) });
  const codex = { ...session, id: "00000000-0000-7000-8000-0000000000c1", title: "Codex one", engine: "codex", capabilities: { permissionModes: ["default"], effort: true, rewind: true, fork: false, steering: true, slashCommands: true, planMeter: true, account: false, contextUsage: true, shell: true } };
  const SETTINGS = { settings: { orchestration: {}, claude: { account: "a1" }, projects: { overrides: { local: { "/p/demo": { account: "b2" } } } } }, claudeAccounts: [{ id: "a1", name: "Alpha" }, { id: "b2", name: "Beta" }], daemon: { host: "h" } };
  const subscribe = (m: { sessionId: string }) => ({ logEpoch: "e1", session: m.sessionId === codex.id ? codex : session });
  const meterEl = () => el.querySelector<HTMLElement>('[data-testid="plan-meter"]');
  /** The app with both tabs, the one of `id` shown. */
  const open = async (id: string, more: Record<string, unknown> = {}) => {
    const restore = await remount({ "settings.get": SETTINGS, "session.list": { sessions: [session, codex], projects: ["/p/demo"], ...more }, "session.subscribe": subscribe });
    location.hash = `#${id}`;
    localStorage.setItem("claude-ui.tabs", JSON.stringify([ID, codex.id]));
    await rerender();
    await planUsage(use(10, "max")); await settleDom();
    await accountUsage("a1", use(10, "max")); await settleDom();
    await accountUsage("b2", use(70, "max")); await settleDom();
    return () => ((location.hash = `#${ID}`), restore());
  };

  it("each tab shows the limits of its own engine; the Codex popup has no Claude account", async () => {
    const restore = await open(codex.id);
    try {
      expect(meterEl(), "no Codex limits known").toBeNull();
      await engineUsage("codex", use(42, "plus")); await settleDom();
      expect(collapse(meterEl()!.textContent)).toBe("42%");
      expect(meterEl()!.getAttribute("aria-label")).not.toContain("Beta");
      meterEl()!.click(); await settleDom();
      expect(document.querySelector('[data-testid="plan-usage"]')?.textContent).toContain("Plus plan");
      expect(document.querySelector('[data-testid="plan-accounts"], [data-testid="plan-project"], [data-testid="plan-account"]')).toBeNull();
      await engineUsage("codex", null); await settleDom();
      expect(meterEl(), "signed out").toBeNull();
    } finally {
      restore();
    }
    const back = await open(ID);
    try {
      await engineUsage("codex", use(42, "plus")); await settleDom();
      expect(squash(meterEl()!.textContent)).toBe("70%Beta");
    } finally {
      back();
    }
  });

  it("the offer to switch the Claude account opens Settings, not the Codex popup", async () => {
    // An offer of an earlier test counts.
    localStorage.clear();
    resetPageForTests();
    const restore = await open(codex.id);
    try {
      await engineUsage("codex", use(100, "plus", "rejected")); await settleDom();
      expect(document.body.textContent, "a Codex limit offers no Claude account").not.toContain("Another account is available");
      await accountUsage("b2", use(100, "max", "rejected")); await settleDom();
      const toast = [...document.querySelectorAll<HTMLElement>('[data-testid="toast"]')].find((t) => t.textContent?.includes("Another account is available"))!;
      toast.querySelector<HTMLElement>("button")!.click(); await settleDom();
      expect(document.querySelector('[data-testid="plan-usage"]')).toBeNull();
      await vi.waitFor(() => expect(document.querySelector('[data-testid="settings-dialog"], [data-testid="settings"]')).not.toBeNull());
    } finally {
      restore();
    }
  });

  it("a Codex session of a Side shows the limits of the Side's login, never of this machine's or another Side's", async () => {
    const restore = await open(codex.id, { cwdSides: { [codex.cwd]: "docker:box" } });
    try {
      await engineUsage("codex", use(42, "plus")); await settleDom();
      await engineUsage("codex", use(43, "plus"), "docker:other"); await settleDom();
      expect(meterEl()).toBeNull();
      await engineUsage("codex", use(7, "pro"), "docker:box"); await settleDom();
      expect(collapse(meterEl()!.textContent)).toBe("7%");
    } finally {
      restore();
    }
  });
});

it("phone: a standalone file tab shows its page when the remembered narrow pane is Files (GH-1112)", async () => {
  width = 600;
  localStorage.setItem("claude-ui.paneTabs", JSON.stringify({ side: "files", narrow: "files" }));
  replies["fs.outside"] = { path: "/tmp/outside.ts", kind: "file", state: "inside" };
  location.hash = "#open-file=%2Ftmp%2Foutside.ts";
  await rerender();
  await vi.waitFor(() => expect(el.querySelector('[data-pane-tab-body^="file:@"], [data-pane-tab-body*="outside.ts"]')).not.toBeNull(), { timeout: 10_000 });
  const body = el.querySelector<HTMLElement>("[data-pane-tab-body]")!;
  for (let n: HTMLElement | null = body; n && n !== el; n = n.parentElement) expect(n.className.split(/\s+/), n.className).not.toContain("hidden");
  delete replies["fs.outside"];
});

it("the Scheduled page opens from the sidebar with its tab, follows the daemon's changes, and a scheduled session links to its task", async () => {
  const before = { list: replies["session.list"], subscribe: replies["session.subscribe"] };
  const scheduled = { ...session, scheduledTaskId: "t2" };
  replies["session.list"] = { sessions: [scheduled], projects: ["/p/demo"] };
  replies["session.subscribe"] = { logEpoch: "e1", session: scheduled };
  const task = (id: string, name: string) => ({ id, name, prompt: "p", cwd: "/p/demo", target: { kind: "main" }, schedule: { kind: "manual" }, timeZone: "UTC", enabled: true, createdAt: 0, updatedAt: 0, from: 0, nextRuns: [] });
  replies["schedule.list"] = { tasks: [task("t1", "First"), task("t2", "Second")], features: [] };
  replies["schedule.history"] = { runs: [] };
  try {
    await rerender(); await settle();
    const tab = () => el.querySelector('[data-testid="scheduled-tab"]');
    const lists = () => sent.filter((m) => m.type === "schedule.list").length;
    expect(tab()).toBeNull();
    el.querySelector<HTMLElement>('[data-testid="scheduled-badge"]')!.click(); await settle(); await settle();
    expect(location.hash).toBe("#scheduled");
    expect(tab()).not.toBeNull();
    expect(el.querySelector('[data-testid="scheduled-task"] h2')!.textContent).toBe("Second");
    const seen = lists();
    await act(async () => scheduleChanged()); await settle();
    expect(lists()).toBe(seen + 1);
    el.querySelector<HTMLElement>(`[data-tab-id="${ID}"] [role="tab"]`)!.click(); await settle();
    expect(tab()).toBeNull();
    el.querySelector<HTMLElement>('[data-testid="scheduled-row-sidebar"]')!.click(); await settle();
    expect(location.hash).toBe("#scheduled");
    // "Schedule in this session" of the row menu opens the form with that session.
    replies["schedule.list"] = { tasks: [], features: ["sessionTarget"] };
    el.querySelector<HTMLElement>('[data-testid="session-item"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    await settle();
    document.querySelector<HTMLElement>('[data-testid="action-schedule-here"]')!.click(); await settle(); await settle();
    expect(el.querySelector<HTMLInputElement>('[data-testid="schedule-target-session"]')!.checked).toBe(true);
    expect(el.querySelector("#schedule-session")!.textContent).toContain(session.title);
  } finally {
    replies["session.list"] = before.list;
    replies["session.subscribe"] = before.subscribe;
    delete replies["schedule.list"];
    delete replies["schedule.history"];
  }
});
