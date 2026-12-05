// @module-tag user-visible
// The side panel of the whole shell with a fake daemon (ports of packages/web/src/app.test.tsx 646-895, reduced). Not run by the slice author.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";
import { clearDrafts } from "@web/drafts.ts";
import { renderApp, replies, resetFakeDaemon, settle } from "./app-test-utils.svelte.ts";

vi.mock("@web/client.ts", async (orig) => ({ ...(await orig<typeof import("@web/client.ts")>()), connect: (await import("./app-test-utils.svelte.ts")).fakeConnect }));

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

describe("side panel", () => {
  it("shows the Changes and Files tabs next to an open session; the titlebar toggle hides and shows it", async () => {
    const panel = () => page.el.querySelector<HTMLElement>('[data-testid="side-panel"]')!;
    expect(panel()).toBeTruthy();
    expect(panel().querySelector('[data-testid="pane-changes"]')).toBeTruthy();
    expect(panel().querySelector('[data-testid="pane-files"]')).toBeTruthy();
    const toggle = () => page.el.querySelector<HTMLElement>('[data-testid="panel-toggle"]')!;
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    toggle().click();
    await settle();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    toggle().click();
    await settle();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
  });
});
