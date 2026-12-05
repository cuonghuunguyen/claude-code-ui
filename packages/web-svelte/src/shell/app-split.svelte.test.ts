// @module-tag user-visible
// Split view of the whole shell (ports of packages/web/src/app.test.tsx 2765-3340, reduced). Not run by the slice author.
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

describe("split view", () => {
  it("Split right from the tab menu shows two session panes side by side", async () => {
    page.el.querySelector(`[data-tab-id="${B}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 }));
    await settle();
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent === "Split right")!.click();
    await settle();
    expect(page.el.querySelectorAll('[data-testid="split"]').length).toBe(2);
    expect(page.el.querySelector('[data-testid="session-area"]')!.getAttribute("data-split")).toBe("row");
  });
});
