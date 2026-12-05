// @module-tag user-visible
// Sidebar actions of the whole shell with a fake daemon: Remove project asks first (port of packages/web/src/app.test.tsx 488-509). Not run by the slice author.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";
import { clearDrafts } from "@web/drafts.ts";
import { renderApp, replies, resetFakeDaemon, sent, settle } from "./app-test-utils.svelte.ts";

vi.mock("@web/client.ts", async (orig) => ({ ...(await orig<typeof import("@web/client.ts")>()), connect: (await import("./app-test-utils.svelte.ts")).fakeConnect }));

const ID = "11111111-2222-3333-4444-555555555555";
const item = (id: string, title: string): SessionListItem => ({ id, cwd: "/p/demo", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], title, lastActivity: 0, archived: false, transcript: true });

let page: ReturnType<typeof renderApp>;

beforeEach(async () => {
  resetFakeDaemon();
  clearDrafts();
  Object.assign(replies, {
    "session.list": { sessions: [item(ID, "Demo")], projects: ["/p/demo"] },
    "session.subscribe": { logEpoch: "e1", session: item(ID, "Demo") },
    "models.list": { models: [] },
    "project.remove": {},
  });
  page = renderApp();
  await settle();
});
afterEach(() => {
  page.unmount();
  window.dispatchEvent(new Event("pagehide"));
  localStorage.clear();
  sessionStorage.clear();
});

describe("Remove project", () => {
  it("asks first; Cancel keeps it, Remove sends project.remove", async () => {
    const removeSent = () => sent.filter((m) => m.type === "project.remove");
    const remove = async () => {
      page.el.querySelector<HTMLElement>('[data-testid="project-remove"]')!.click();
      await settle();
    };
    const dialog = () => document.querySelector('[data-testid="remove-project-dialog"]');
    await remove();
    expect(dialog()?.textContent).toContain("Remove project?");
    document.querySelector<HTMLElement>('[data-testid="remove-project-cancel"]')!.click();
    await settle();
    expect(removeSent()).toEqual([]);
    await remove();
    document.querySelector<HTMLElement>('[data-testid="remove-project-confirm"]')!.click();
    await settle();
    expect(removeSent()).toEqual([{ type: "project.remove", cwd: "/p/demo" }]);
  });
});
