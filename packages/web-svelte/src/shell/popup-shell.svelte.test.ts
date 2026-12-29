// @module-tag user-visible
// A Popup window's page (GH-1243): header, body by target, Return, Close, and no writes to the main window's workspace keys.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";
import { clearDrafts, loadDraft, saveDraft } from "@web/drafts.ts";
import { refOf } from "@web/pane-ref.ts";
import { loadGeometry, popupIdentity, popupUrl, registerPopup } from "@web/popup-window.ts";
import { offer, resetPageForTests } from "@web/recommendations.ts";
import { mount, unmount, flushSync } from "svelte";
import PopupPending from "./popup-pending.svelte";
import { reconnect, sessionsChanged } from "./app-fake-daemon.ts";
import { renderApp, replies, resetFakeDaemon, screen, sent, settle } from "./app-test-utils.svelte.ts";

vi.mock("@web/client.ts", async (orig) => ({ ...(await orig<typeof import("@web/client.ts")>()), connect: (await import("./app-fake-daemon.ts")).fakeConnect }));

const A = "11111111-2222-3333-4444-555555555555";
const ASIDE = "aaaaaaaa-2222-3333-4444-555555555555";
const item = (id: string, title: string): SessionListItem => ({ id, cwd: "/p/demo", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], title, lastActivity: 0, archived: false, transcript: true });

let page: ReturnType<typeof renderApp>;
const posted: unknown[] = [];
class FakeChannel {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  postMessage = (m: unknown) => void posted.push(m);
  close = () => {};
}

const open = async (url: string) => {
  history.replaceState(null, "", url);
  page = renderApp();
  await settle();
};
const clickId = async (id: string) => (q(`[data-testid="${id}"]`)!.click(), settle());
const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);

beforeEach(() => {
  resetFakeDaemon();
  screen.width = 1440;
  clearDrafts();
  localStorage.clear();
  posted.length = 0;
  vi.stubGlobal("BroadcastChannel", FakeChannel);
  Object.assign(replies, {
    "session.list": { sessions: [item(A, "Alpha")], projects: ["/p/demo"] },
    "session.subscribe": (m: { sessionId: string }) => ({ logEpoch: "e1", session: item(m.sessionId, m.sessionId === A ? "Alpha" : "Aside") }),
    "aside.close": {},
    "models.list": { models: [] },
    "git.repos": { repos: [] },
    "terminal.list": { terminals: [] },
  });
});
afterEach(() => {
  page?.unmount();
  window.dispatchEvent(new Event("pagehide"));
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, "", "/");
});

describe("Popup window page", () => {
  it("has no recommendation toast, so no rule is marked as shown there", async () => {
    resetPageForTests();
    await open(popupUrl(`plan:${A}`, "side"));
    expect(offer("cleanupTabs", { count: 20 })).toBe(false);
    expect(localStorage.getItem("claude-ui.recommendations")).toBeNull();
  });

  it("a Plan pane popup shows its title, no tabs bar and no sidebar, and writes no workspace key", async () => {
    await open(popupUrl(`plan:${A}`, "side"));
    expect(q('[data-testid="popup-title"]')?.textContent).toBe("Plan · Alpha");
    expect(document.title).toBe("Plan · Alpha");
    expect(q('[data-testid="tab-strip"]')).toBeNull();
    expect(q('[data-testid="sidebar"]')).toBeNull();
    expect(q('[data-testid="side-panel"]')).toBeNull();
    expect(q('[data-testid="bottom-panel"]')).toBeNull();
    for (const key of ["claude-ui.tabs", "claude-ui.pinned", "claude-ui.split", "claude-ui.docked", "claude-ui.closed"]) expect(localStorage.getItem(key), key).toBeNull();
  });

  it("an Aside window of a Codex session says that Codex is off, sends nothing, and stays an Aside when Keep is refused", async () => {
    const CX = "00000000-0000-7000-8000-000000000001";
    const row = { ...item(CX, "Aside"), engine: "codex" as const };
    const claude = { engine: "claude", capabilities: {}, permissionModes: ["default"] };
    replies["session.subscribe"] = () => ({ logEpoch: "e1", session: row });
    replies["session.list"] = { sessions: [item(A, "Alpha")], projects: ["/p/demo"], engines: [claude, { engine: "codex", capabilities: {}, permissionModes: ["default"] }] };
    await open(popupUrl(CX, "aside", { aside: { owner: A, from: "m1", title: "why?" } }));
    expect(q('[data-testid="external-turn"]')).toBeNull();
    replies["session.list"] = { sessions: [item(A, "Alpha")], projects: ["/p/demo"], engines: [claude] };
    replies["aside.keep"] = () => Promise.reject(Object.assign(new Error("Codex is turned off in Settings › Engines."), { code: "engine_off" }));
    sessionsChanged({});
    await settle();
    expect(q('[data-testid="external-turn"]')?.textContent).toContain("Codex is off.");
    const url = location.href;
    [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Keep as session")!.click();
    await settle();
    // The region is fixed in the window; below the shell nobody sees it.
    expect(q('[data-testid="toast-region"] [data-testid="toast"]')?.textContent).toContain("Codex is turned off in Settings › Engines.");
    expect(location.href).toBe(url);
    expect([...document.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Keep as session")).toBe(true);
  });

  it("an Aside window opened while Codex is off says so in its place, and shows the Aside when Codex is on", async () => {
    const CX = "00000000-0000-7000-8000-000000000001";
    const engines = (...names: string[]) => ({ sessions: [item(A, "Alpha")], projects: ["/p/demo"], engines: names.map((engine) => ({ engine, capabilities: {}, permissionModes: ["default"] })) });
    replies["session.list"] = engines("claude");
    replies["session.subscribe"] = () => Promise.reject(Object.assign(new Error("off"), { code: "engine_off" }));
    await open(popupUrl(CX, "aside", { aside: { owner: A, from: "m1", title: "why?" } }));
    expect(document.body.textContent).toContain("This is a Codex session, and Codex is off.");
    replies["session.list"] = engines("claude", "codex");
    replies["session.subscribe"] = () => ({ logEpoch: "e1", session: { ...item(CX, "Aside"), engine: "codex" } });
    sessionsChanged({});
    await settle();
    expect(document.body.textContent).not.toContain("Codex is off.");
    expect(q('textarea[aria-label="Prompt"]')).not.toBeNull();
  });

  it("a session popup shows the session with its prompt box", async () => {
    await open(popupUrl(A, "main"));
    expect(q('[data-testid="popup-title"]')?.textContent).toBe("Alpha");
    expect(q('textarea[aria-label="Prompt"]')).not.toBeNull();
    expect(sent.some((m) => m.type === "session.subscribe" && m.sessionId === A)).toBe(true);
  });

  it("closing the popup saves its inner size, which the next popup of its kind opens with (window.open sizes the inner box)", async () => {
    for (const [k, v] of Object.entries({ innerWidth: 900, innerHeight: 700, outerWidth: 900, outerHeight: 766 })) vi.stubGlobal(k, v);
    await open(popupUrl(`plan:${A}`, "side"));
    window.dispatchEvent(new Event("pagehide"));
    expect(Object.values(loadGeometry())).toMatchObject([{ w: 900, h: 700 }]);
  });

  it("a session popup shows the side and bottom panel with the main window's panes, still no tabs bar or sidebar", async () => {
    localStorage.setItem("claude-ui.popupDocks.layout", JSON.stringify({ side: "right", areas: { side: ["changes", "graph", "plan", "artifacts"], bottom: ["terminal", "files"], main: [], popup: [] } }));
    localStorage.setItem("claude-ui.popupDocks.terminalOpen", "1");
    await open(popupUrl(A, "main"));
    await settle(200);
    expect(q('[data-testid="side-panel"] [data-pane-tab="changes"]')).not.toBeNull();
    expect(q('[data-testid="bottom-panel"] [data-pane-tab="files"]')).not.toBeNull();
    expect(q('[data-testid="session-area"] textarea[aria-label="Prompt"]')).not.toBeNull();
    expect(q('[data-testid="tab-strip"]')).toBeNull();
    expect(q('[data-testid="sidebar"]')).toBeNull();
    expect(q('[data-testid="titlebar"]')).toBeNull();
    expect(q('[data-testid="popup-header"] [data-testid="panel-toggle"]')).not.toBeNull();
  });

  it("changing the session popup's dock layout leaves the main window keys untouched", async () => {
    await open(popupUrl(A, "main"));
    await settle(200);
    await clickId("dock-menu-side");
    q('[data-testid="dock-move"]')!.click();
    await settle();
    await clickId("panel-toggle");
    expect(JSON.parse(localStorage.getItem("claude-ui.popupDocks.layout") ?? "null")?.areas?.bottom).toContain("files");
    expect(localStorage.getItem("claude-ui.popupDocks.sidePanelHidden")).toBe("1");
    for (const key of ["claude-ui.layout", "claude-ui.paneTabs", "claude-ui.sidePanelHidden", "claude-ui.terminalOpen", "claude-ui.terminalHeight", "claude-ui.tabs", "claude-ui.pinned", "claude-ui.split", "claude-ui.docked", "claude-ui.closed"]) expect(localStorage.getItem(key), key).toBeNull();
    await clickId("dock-menu-bottom");
    expect(q('[data-testid="dock-move-main"]')).toBeNull();
  });

  it("a pane of the owner shown in its own popup window shows the placeholder in the session popup's dock", async () => {
    await open(popupUrl(A, "main"));
    await settle(200);
    const ref = refOf({ kind: "files", owner: A });
    registerPopup(popupIdentity(ref, () => "/p/demo"), { target: ref, from: "side", owner: A }, Date.now());
    window.dispatchEvent(new StorageEvent("storage", { key: "claude-ui.popups" }));
    await settle();
    expect(q('[data-testid="popup-placeholder"]')?.textContent).toContain("Shown in a popup window");
  });

  it("Open in tab of a file in a session popup moves it out of the popup's Files into its own window, asking before it drops unsaved changes", async () => {
    const F = "/p/demo/a.ts";
    localStorage.setItem("claude-ui.popupDocks.editorTabs", JSON.stringify({ v: 1, tabs: [{ path: F }], active: F, recent: [F] }));
    sessionStorage.setItem("claude-ui.editorDrafts", JSON.stringify({ [F]: { draft: "unsaved", mtime: 1 } }));
    const opened = vi.spyOn(window, "open").mockReturnValue({ closed: false, focus() {} } as unknown as Window);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      await open(popupUrl(A, "main"));
      await settle(200);
      const tabs = () => document.querySelectorAll('[data-testid="files-panel"] [data-testid="editor-tab"]').length;
      await vi.waitFor(async () => (await settle(50), expect(q('[data-testid="files-panel"] [data-testid="open-in-tab"]')).not.toBeNull()), { timeout: 3000 });
      expect(tabs()).toBe(1);
      await clickId("open-in-tab");
      // Cancel: the unsaved file stays in Files, no second editor opens.
      expect(confirm).toHaveBeenCalled();
      expect(opened).not.toHaveBeenCalled();
      expect(tabs()).toBe(1);
      confirm.mockReturnValue(true);
      await clickId("open-in-tab");
      expect(opened).toHaveBeenCalledTimes(1);
      expect(String(opened.mock.calls[0]![0])).toContain("/popup?t=file");
      expect(tabs()).toBe(0);
    } finally {
      opened.mockRestore();
      confirm.mockRestore();
      sessionStorage.clear();
    }
  });

  it("the Return button asks a main window to take the target back", async () => {
    await open(popupUrl(`plan:${A}`, "side"));
    q<HTMLButtonElement>('[data-testid="popup-return"]')!.click();
    expect(posted).toMatchObject([{ type: "return", target: `plan:${A}`, from: "side" }]);
    expect(q('[data-testid="popup-return"]')?.getAttribute("aria-label")).toBe("Return to main window");
  });

  it("an Aside popup shows Read-only and Keep; Close discards it on the daemon", async () => {
    const close = vi.spyOn(window, "close").mockImplementation(() => {});
    await open(popupUrl(ASIDE, "aside", { aside: { owner: A, from: "m1", title: "which file?" } }));
    expect(q('[data-testid="popup-title"]')?.textContent).toBe("Aside: which file?");
    expect(document.body.textContent).toContain("Read-only");
    expect(q('[data-testid="side-panel"]')).toBeNull();
    expect(q('[data-testid="bottom-panel"]')).toBeNull();
    expect(sent.some((m) => m.type === "session.subscribe" && m.sessionId === ASIDE)).toBe(true);
    q<HTMLButtonElement>('[data-testid="popup-close"]')!.click();
    await settle(80);
    expect(sent.some((m) => m.type === "aside.close" && m.sessionId === ASIDE)).toBe(true);
    expect(close).toHaveBeenCalled();
  });

  it("a mode picked in an Aside popup takes the Read-only badge away", async () => {
    const session = { ...item(ASIDE, "Aside"), permissionModes: ["default", "acceptEdits"] as const };
    Object.assign(replies, { "session.subscribe": { logEpoch: "e1", session }, "session.setPermissionMode": { session: { ...session, permissionMode: "acceptEdits" } } });
    await open(popupUrl(ASIDE, "aside", { aside: { owner: A, from: "m1", title: "why?" } }));
    expect(q('[data-testid="popup-header"]')?.textContent).toContain("Read-only");
    q('[data-testid="mode-select"]')!.click();
    await settle(50);
    const row = [...document.querySelectorAll('[role^="menuitem"],[role="option"]')].find((e) => e.textContent?.includes("Edit automatically"))!;
    for (const type of ["pointermove", "pointerup"]) row.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "mouse" }));
    await settle();
    expect(sent).toContainEqual(expect.objectContaining({ type: "session.setPermissionMode", sessionId: ASIDE, mode: "acceptEdits" }));
    expect(q('[data-testid="popup-header"]')?.textContent).not.toContain("Read-only");
    expect(q('[data-testid="popup-header"]')?.textContent).toContain("Keep as session");
  });

  it("a refused mode in an Aside popup: the Read-only badge and the old mode stay, and the reason shows in the window", async () => {
    const session = { ...item(ASIDE, "Aside"), permissionModes: ["default", "acceptEdits"] as const };
    Object.assign(replies, { "session.subscribe": { logEpoch: "e1", session }, "session.setPermissionMode": () => Promise.reject(new Error("not now")) });
    await open(popupUrl(ASIDE, "aside", { aside: { owner: A, from: "m1", title: "why?" } }));
    const chip = q('[data-testid="mode-select"]')!.textContent;
    q('[data-testid="mode-select"]')!.click();
    await settle(50);
    const row = [...document.querySelectorAll('[role^="menuitem"],[role="option"]')].find((e) => e.textContent?.includes("Edit automatically"))!;
    for (const type of ["pointermove", "pointerup"]) row.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "mouse" }));
    await settle();
    expect(q('[data-testid="toast-region"] [data-testid="toast"]')?.textContent).toContain("not now");
    expect(q('[data-testid="mode-select"]')!.textContent).toBe(chip);
    expect(q('[data-testid="popup-header"]')?.textContent).toContain("Read-only");
  });

  it("an Aside deleted elsewhere, as with its owner, closes its popup; a window that stays says so", async () => {
    const close = vi.spyOn(window, "close").mockImplementation(() => {});
    close.mockClear();
    await open(popupUrl(ASIDE, "aside", { aside: { owner: A, from: "m1", title: "why?" } }));
    sessionsChanged({ type: "sessions.changed", deleted: A });
    await settle();
    expect(close).not.toHaveBeenCalled();
    sessionsChanged({ type: "sessions.changed", deleted: ASIDE });
    await settle();
    expect(close).toHaveBeenCalled();
    expect(q('[data-testid="session-skeleton"]')).toBeNull();
    expect(document.body.textContent).toContain("That session no longer exists in the daemon.");
  });

  it("an Aside that a restart of the daemon dropped leaves its popup open: it says so and gives the unsent message back", async () => {
    const close = vi.spyOn(window, "close").mockImplementation(() => {});
    close.mockClear();
    saveDraft(ASIDE, "keep me");
    await open(popupUrl(ASIDE, "aside", { aside: { owner: A, from: "m1", title: "why?" } }));
    replies["session.subscribe"] = (m: { sessionId: string }) => (m.sessionId === ASIDE ? Promise.reject(Object.assign(new Error("no session"), { code: "unknown_session" })) : { logEpoch: "e2", session: item(A, "Alpha") });
    reconnect();
    await settle();
    expect(close).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("That session no longer exists in the daemon.");
    expect(q('[data-testid="toast"]')?.textContent).toMatch(/^A session of demo no longer exists\. Its unsent message was not moved.*Copy/);
    expect(loadDraft(ASIDE)).toBe("keep me");
  });

  it("a Plan pane popup whose kind lives in a dock shows its body, not a hidden box", async () => {
    await open(popupUrl(`plan:${A}`, "side"));
    await settle(200);
    const body = q(`[data-pane-tab-body="plan:${A}"]`);
    expect(body, "body exists").not.toBeNull();
    expect(body!.className).not.toBe("hidden");
  });

  it("a Plan pane popup whose kind lives in the main area shows its body", async () => {
    localStorage.setItem("claude-ui.layout", JSON.stringify({ side: "right", areas: { side: ["changes", "files", "graph", "artifacts"], bottom: ["terminal"], main: ["plan"], popup: [] } }));
    await open(popupUrl(`plan:${A}`, "main"));
    await settle(200);
    expect(q(`[data-pane-tab-body="plan:${A}"]`)!.className).not.toBe("hidden");
  });
});

it("the pending Aside page shows the Aside header and a loading skeleton, and X closes the window", () => {
  const close = vi.spyOn(window, "close").mockImplementation(() => {});
  const target = document.createElement("div");
  document.body.append(target);
  const c = mount(PopupPending, { target, props: { title: "why?" } });
  flushSync();
  try {
    expect(target.querySelector('[data-testid="popup-title"]')?.textContent).toBe("Aside: why?");
    expect(document.title).toBe("Aside: why?");
    expect(target.querySelector('[data-testid="session-skeleton"][aria-busy="true"]')).not.toBeNull();
    target.querySelector<HTMLElement>('[data-testid="popup-close"]')!.click();
    expect(close).toHaveBeenCalled();
  } finally {
    unmount(c);
    target.remove();
    close.mockRestore();
  }
});
