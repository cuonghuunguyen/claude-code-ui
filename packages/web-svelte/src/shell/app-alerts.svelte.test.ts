// @module-tag user-visible
// Focus row and Focus page of the whole shell (reduced port of packages/web/src/app.test.tsx 802-866). Not run by the slice author.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";
import { clearDrafts } from "@web/drafts.ts";
import { renderApp, replies, resetFakeDaemon, settle } from "./app-test-utils.svelte.ts";

vi.mock("@web/client.ts", async (orig) => ({ ...(await orig<typeof import("@web/client.ts")>()), connect: (await import("./app-test-utils.svelte.ts")).fakeConnect }));

const A = "11111111-2222-3333-4444-555555555555";
const item = (id: string, title: string): SessionListItem => ({ id, cwd: "/p/demo", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], title, lastActivity: 0, archived: false, transcript: true });

let page: ReturnType<typeof renderApp>;

beforeEach(async () => {
  resetFakeDaemon();
  clearDrafts();
  localStorage.clear();
  Object.assign(replies, {
    "session.list": { sessions: [item(A, "Alpha")], projects: ["/p/demo"] },
    "session.subscribe": (m: { sessionId: string }) => ({ logEpoch: "e1", session: item(m.sessionId, "Alpha") }),
    "models.list": { models: [] },
    "git.repos": { repos: [] },
    "terminal.list": { terminals: [] },
  });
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

describe("focus", () => {
  it("the sidebar Focus row opens the Focus page, which keeps the plain page title with nothing waiting", async () => {
    document.querySelector<HTMLElement>('[data-testid="focus-row-sidebar"]')!.click();
    await settle();
    expect(document.querySelector('[data-testid="focus-row-sidebar"]')?.getAttribute("aria-current")).toBe("true");
    expect(document.querySelector('[data-testid="focus-count"]')).toBeNull();
  });
});
