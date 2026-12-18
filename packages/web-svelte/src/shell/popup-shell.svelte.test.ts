// @module-tag user-visible
// A Popup window's page (GH-1243): header, body by target, Return, Close, and no writes to the main window's workspace keys.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";
import { clearDrafts } from "@web/drafts.ts";
import { loadGeometry, popupUrl } from "@web/popup-window.ts";
import { mount, unmount, flushSync } from "svelte";
import PopupPending from "./popup-pending.svelte";
import { renderApp, replies, resetFakeDaemon, sent, settle } from "./app-test-utils.svelte.ts";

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
const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);

beforeEach(() => {
  resetFakeDaemon();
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
  it("a Plan pane popup shows its title, no tabs bar and no sidebar, and writes no workspace key", async () => {
    await open(popupUrl(`plan:${A}`, "side"));
    expect(q('[data-testid="popup-title"]')?.textContent).toBe("Plan · Alpha");
    expect(document.title).toBe("Plan · Alpha");
    expect(q('[data-testid="tab-strip"]')).toBeNull();
    expect(q('[data-testid="sidebar"]')).toBeNull();
    for (const key of ["claude-ui.tabs", "claude-ui.pinned", "claude-ui.split", "claude-ui.docked", "claude-ui.closed"]) expect(localStorage.getItem(key), key).toBeNull();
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
    expect(sent.some((m) => m.type === "session.subscribe" && m.sessionId === ASIDE)).toBe(true);
    q<HTMLButtonElement>('[data-testid="popup-close"]')!.click();
    await settle(80);
    expect(sent.some((m) => m.type === "aside.close" && m.sessionId === ASIDE)).toBe(true);
    expect(close).toHaveBeenCalled();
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
