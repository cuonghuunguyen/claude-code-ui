// @module-tag user-visible
// A session docked in the side panel (ports of packages/web/src/app.test.tsx 5865-6290, reduced). Not run by the slice author.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";
import { clearDrafts } from "@web/drafts.ts";
import { renderApp, replies, resetFakeDaemon, settle } from "./app-test-utils.svelte.ts";

vi.mock("@web/client.ts", async (orig) => ({ ...(await orig<typeof import("@web/client.ts")>()), connect: (await import("./app-fake-daemon.ts")).fakeConnect }));

const A = "11111111-2222-3333-4444-555555555555";
const B = "66666666-7777-8888-9999-000000000000";
const item = (id: string, title: string): SessionListItem => ({ id, cwd: "/p/demo", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], title, lastActivity: 0, archived: false, transcript: true });

let page: ReturnType<typeof renderApp>;

beforeEach(async () => {
  resetFakeDaemon();
  clearDrafts();
  localStorage.clear();
  Object.assign(replies, {
    "session.list": { sessions: [item(A, "Alpha"), item(B, "Beta")], projects: ["/p/demo"] },
    "session.subscribe": (m: { sessionId: string }) => ({ logEpoch: "e1", session: item(m.sessionId, m.sessionId === A ? "Alpha" : "Beta") }),
    "models.list": { models: [] },
    "git.repos": { repos: [] },
    "terminal.list": { terminals: [] },
  });
  localStorage.setItem("claude-ui.tabs", JSON.stringify([A, B]));
  location.hash = `#${A}`;
  page = renderApp();
  await settle();
});
afterEach(() => {
  page.unmount();
  window.dispatchEvent(new Event("pagehide"));
  localStorage.clear();
  sessionStorage.clear();
});

describe("docked session", () => {
  it("Move to side panel docks the tab: its body shows in the side panel, the strip loses the tab", async () => {
    page.el.querySelector(`[data-tab-id="${B}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 }));
    await settle();
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent === "Move to side panel")!.click();
    await settle();
    const panel = page.el.querySelector<HTMLElement>('[data-testid="side-panel"]')!;
    expect(panel.querySelector(`[data-docked-session="${B}"]`)).toBeTruthy();
    expect(page.el.querySelector(`[data-testid="tab-strip"] [data-tab-id="${B}"]`)).toBeFalsy();
  });
});
