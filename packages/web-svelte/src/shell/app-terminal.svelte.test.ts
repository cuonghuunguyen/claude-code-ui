// @module-tag user-visible
// The terminal dock of the whole shell with a fake daemon (port of packages/web/src/app.test.tsx 681-720, reduced). Not run by the slice author.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";
import { clearDrafts } from "@web/drafts.ts";
import { renderApp, replies, resetFakeDaemon, settle } from "./app-test-utils.svelte.ts";

vi.mock("@xterm/xterm", () => ({
  Terminal: class {
    options = {};
    cols = 80;
    rows = 24;
    loadAddon() {}
    open() {}
    focus() {}
    write() {}
    reset() {}
    onData() {}
    onResize() {}
    onSelectionChange() {}
    onScroll() {}
    attachCustomKeyEventHandler() {}
    dispose() {}
  },
}));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { fit() {} } }));
vi.mock("@web/client.ts", async (orig) => ({ ...(await orig<typeof import("@web/client.ts")>()), connect: (await import("./app-fake-daemon.ts")).fakeConnect }));

const ID = "11111111-2222-3333-4444-555555555555";
const item = (id: string, title: string): SessionListItem => ({ id, cwd: "/p/demo", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], title, lastActivity: 0, archived: false, transcript: true });

let page: ReturnType<typeof renderApp>;

beforeEach(async () => {
  resetFakeDaemon();
  clearDrafts();
  localStorage.clear();
  Object.assign(replies, {
    "session.list": { sessions: [item(ID, "Demo")], projects: ["/p/demo"] },
    "session.subscribe": { logEpoch: "e1", session: item(ID, "Demo") },
    "models.list": { models: [] },
    "git.repos": { repos: [] },
    "terminal.list": { terminals: [] },
    // Opening the terminal on a folder without shells creates the first one (AC9): the daemon answers with the new shell.
    "terminal.create": { terminal: { id: "t1", title: "Terminal 1" } },
  });
  location.hash = `#${ID}`;
  page = renderApp();
  await settle();
});
afterEach(() => {
  page.unmount();
  window.dispatchEvent(new Event("pagehide"));
  localStorage.clear();
  sessionStorage.clear();
});

const q = (id: string) => page.el.querySelector<HTMLElement>(`[data-testid="${id}"]`);

describe("terminal dock", () => {
  it("the titlebar terminal button opens the bottom terminal and hides it again, pressed while shown", async () => {
    const b = () => q("terminal-toggle-titlebar")!;
    expect(b().getAttribute("aria-pressed")).toBe("false");
    b().click();
    await settle();
    expect(b().getAttribute("aria-pressed")).toBe("true");
    expect(q("terminal-panel")?.dataset.dock).toBe("bottom");
    b().click();
    await settle();
    expect(b().getAttribute("aria-pressed")).toBe("false");
    expect(q("terminal-panel")).toBeNull();
  });
});
