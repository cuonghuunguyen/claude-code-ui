// @module-tag user-visible
// Palette, quick open and prefix hint of the whole shell (reduced port of packages/web/src/app.test.tsx 134-297). Not run by the slice author.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";
import { clearDrafts } from "@web/drafts.ts";
import { press, renderApp, replies, resetFakeDaemon, settle } from "./app-test-utils.svelte.ts";

vi.mock("@web/client.ts", async (orig) => ({ ...(await orig<typeof import("@web/client.ts")>()), connect: (await import("./app-fake-daemon.ts")).fakeConnect }));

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

describe("commands", () => {
  it("Ctrl+K opens the palette", async () => {
    await press({ key: "k", code: "KeyK", ctrlKey: true });
    expect(document.querySelector('[data-testid="palette"]')).not.toBeNull();
  });

  it("the quick open button opens quick open", async () => {
    document.querySelector<HTMLElement>('[data-testid="quick-open-button"]')!.click();
    await settle();
    expect(document.querySelector('[data-testid="quick-open"]')).not.toBeNull();
  });

  it("the settings button opens the Settings dialog", async () => {
    document.querySelector<HTMLElement>('[data-testid="open-settings"]')!.click();
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull(), { timeout: 5000 });
  });
});
