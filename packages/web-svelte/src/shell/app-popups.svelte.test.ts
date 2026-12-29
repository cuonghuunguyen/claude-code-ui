// @module-tag user-visible
// The main window's side of the Popup window (GH-1243): the entry points, one window per pane, the dock placeholder, Return.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";
import { clearDrafts } from "@web/drafts.ts";
import { registerPopup } from "@web/popup-window.ts";
import { resetPageForTests } from "@web/recommendations.ts";
import { resetForTests as resetTipsForTests } from "./feature-tips.ts";
import { renderApp, replies, resetFakeDaemon, screen, settle, toast } from "./app-test-utils.svelte.ts";

vi.mock("@web/client.ts", async (orig) => ({ ...(await orig<typeof import("@web/client.ts")>()), connect: (await import("./app-fake-daemon.ts")).fakeConnect }));

const A = "11111111-2222-3333-4444-555555555555";
const item = (id: string, title: string): SessionListItem => ({ id, cwd: "/p/demo", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], title, lastActivity: 0, archived: false, transcript: true });

let page: ReturnType<typeof renderApp>;
let opened: { url: string; name: string; features: string }[];
let focused: string[];
let closedByName: string[];
let blocked = false;
const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);
const click = async (el: Element | null) => (el!.dispatchEvent(new MouseEvent("click", { bubbles: true })), settle());

const start = async () => {
  page = renderApp();
  await settle();
};

beforeEach(() => {
  resetFakeDaemon();
  clearDrafts();
  localStorage.clear();
  screen.width = 1440;
  opened = [];
  focused = [];
  closedByName = [];
  blocked = false;
  vi.spyOn(window, "open").mockImplementation(((url?: string, name?: string, features?: string) => {
    // A popup still loading reads as about:blank when found by name only.
    if (url === "") return { focus: () => focused.push(name!), location: { href: "about:blank" }, close: () => closedByName.push(name!) } as never;
    opened.push({ url: url!, name: name!, features: features! });
    return blocked ? null : ({ focus: () => focused.push(name!), close() {}, closed: false } as never);
  }) as never);
  Object.assign(replies, {
    "session.list": { sessions: [item(A, "Alpha")], projects: ["/p/demo"] },
    "session.subscribe": (m: { sessionId: string }) => ({ logEpoch: "e1", session: item(m.sessionId, "Alpha") }),
    "models.list": { models: [] },
    "git.repos": { repos: [] },
    "terminal.list": { terminals: [] },
  });
  location.hash = `#${A}`;
});
afterEach(() => {
  page?.unmount();
  window.dispatchEvent(new Event("pagehide"));
  vi.restoreAllMocks();
  localStorage.clear();
  location.hash = "";
});

describe("Popup window, main window side", () => {
  it("the header button opens the active session in a popup window and its tab closes", async () => {
    await start();
    await click(q('[data-testid="popup-open-main"]'));
    expect(opened).toHaveLength(1);
    expect(opened[0]!.url).toBe(`/popup?t=${encodeURIComponent(A)}&from=main`);
    expect(opened[0]!.name).toBe(`claude-ui-popup:${A}`);
    expect(opened[0]!.features).toMatch(/^popup,width=\d+,height=\d+,left=\d+,top=\d+$/);
  });

  it("the palette opens the active session in a popup window; a narrow screen has no such row (GH-1476)", async () => {
    const row = async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", code: "KeyK", ctrlKey: true, bubbles: true }));
      await settle();
      return [...document.querySelectorAll('[data-testid="palette"] [role="option"]')].find((o) => o.textContent?.trim().startsWith("Open session in popup window"));
    };
    await start();
    await click((await row())!);
    expect(opened.map((o) => o.url)).toEqual([`/popup?t=${encodeURIComponent(A)}&from=main`]);
    page.unmount();
    screen.width = 700;
    localStorage.clear();
    location.hash = `#${A}`;
    await start();
    expect(await row()).toBeUndefined();
  });

  it("a dock pane's popup button opens its window once; the dock then shows a placeholder whose Focus window brings that window forward", async () => {
    await start();
    await click(q('[data-testid="panel-toggle"]'));
    await click(q('[data-testid="popup-open"]'));
    expect(opened).toHaveLength(1);
    expect(opened[0]!.url).toMatch(/^\/popup\?t=(changes|files|plan)%3A/);
    expect(q('[data-testid="popup-open"]')).toBeNull();
    const focus = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Focus window");
    await click(focus!);
    expect(opened).toHaveLength(1);
    expect(focused).toEqual([opened[0]!.name]);
    expect(closedByName).toEqual([]);
  });

  it("a blocked popup says how to allow it", async () => {
    blocked = true;
    await start();
    await click(q('[data-testid="popup-open-main"]'));
    expect(toast(document.body)?.textContent).toContain("The browser blocked the popup window");
  });

  it("a pane that a live popup shows leaves a placeholder in the dock", async () => {
    await start();
    await click(q('[data-testid="panel-toggle"]'));
    await click(q('[data-testid="popup-open"]'));
    const ref = new URL(opened[0]!.url, "http://x").searchParams.get("t")!;
    registerPopup(opened[0]!.name.replace("claude-ui-popup:", ""), { target: ref, from: "side", owner: A }, Date.now());
    window.dispatchEvent(new StorageEvent("storage", { key: "claude-ui.popups" }));
    await settle();
    expect(q('[data-testid="popup-placeholder"]')?.textContent).toContain("Shown in a popup window");
  });

  it("below 768 px there is no popup entry point", async () => {
    screen.width = 390;
    await start();
    expect(q('[data-testid="popup-open-main"]')).toBeNull();
    expect(q('[data-testid="popup-open"]')).toBeNull();
  });

  it("a Return message from a popup puts the pane back as a tab of this window and the window answers", async () => {
    const sentBack: unknown[] = [];
    const channels: FakeChannel[] = [];
    class FakeChannel {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      constructor() {
        channels.push(this);
      }
      postMessage = (m: unknown) => void sentBack.push(m);
      close = () => {};
    }
    vi.stubGlobal("BroadcastChannel", FakeChannel);
    localStorage.setItem("claude-ui.layout", JSON.stringify({ side: "right", areas: { side: ["changes", "files", "graph"], bottom: ["terminal"], main: ["plan"] } }));
    await start();
    channels.find((c) => c.onmessage)!.onmessage!({ data: { type: "return", target: `plan:${A}`, from: "main", id: "p1" } });
    await settle();
    expect(sentBack).toContainEqual({ type: "returned", id: "p1" });
    expect(document.querySelector(`[data-pane-tab-body="plan:${A}"]`)).not.toBeNull();
    vi.unstubAllGlobals();
  });

  it.each([
    ["offers the pane its own window", undefined],
    ["says nothing to a user who already uses Popup windows", { files: { x: 0, y: 0, w: 800, h: 600 } }],
  ])("six changes between a session and its pane tab: %s", async (_name, geometry) => {
    resetPageForTests();
    resetTipsForTests();
    if (geometry) localStorage.setItem("claude-ui.popupGeometry", JSON.stringify(geometry));
    const channels: { onmessage: ((e: { data: unknown }) => void) | null }[] = [];
    vi.stubGlobal("BroadcastChannel", class {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      constructor() {
        channels.push(this);
      }
      postMessage = () => {};
      close = () => {};
    });
    localStorage.setItem("claude-ui.layout", JSON.stringify({ side: "right", areas: { side: ["changes", "graph"], bottom: ["terminal"], main: ["plan", "files"] } }));
    await start();
    channels.find((c) => c.onmessage)!.onmessage!({ data: { type: "return", target: `files:${A}`, from: "main", id: "p1" } });
    await settle();
    const tab = (id: string) => q(`[data-testid="tab-strip"] [data-tab-id="${id}"] [role="tab"]`) ?? q(`[data-testid="tab-strip"] [data-tab-id="${id}"]`);
    for (let i = 0; i < 6; i++) await click(tab(i % 2 ? `files:${A}` : A));
    const offered = () => toast(document)?.textContent?.includes("Open this pane in its own window.") ?? false;
    if (geometry) return void expect(offered()).toBe(false);
    await vi.waitFor(() => expect(offered()).toBe(true));
    await click([...toast(document)!.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Show me")!);
    expect(opened).toHaveLength(1);
    expect(opened[0]!.url).toContain(`/popup?t=${encodeURIComponent(`files:${A}`)}&from=main`);
    vi.unstubAllGlobals();
  });
});
