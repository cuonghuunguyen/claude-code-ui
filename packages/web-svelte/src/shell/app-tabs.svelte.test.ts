// @module-tag user-visible
// Tabs of the whole shell with a fake daemon: tab menu close variants, Undo, Reopen closed tab (port of packages/web/src/app.test.tsx 2495-2569). Not run by the slice author.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionListItem } from "@claude-ui/protocol";
import { clearDrafts } from "@web/drafts.ts";
import { renderApp, replies, resetFakeDaemon, settle, tabIds, toast } from "./app-test-utils.svelte.ts";

vi.mock("@web/client.ts", async (orig) => ({ ...(await orig<typeof import("@web/client.ts")>()), connect: (await import("./app-test-utils.svelte.ts")).fakeConnect }));

const ID = "11111111-2222-3333-4444-555555555555";
const S2 = "22222222-2222-3333-4444-555555555555";
const S3 = "33333333-2222-3333-4444-555555555555";
const item = (id: string, title: string): SessionListItem => ({ id, cwd: "/p/demo", state: "idle", model: "default", permissionMode: "default", effort: "default", permissionModes: ["default"], title, lastActivity: 0, archived: false, transcript: true });
const sessions = [item(ID, "Demo"), item(S2, "Second"), item(S3, "Third")];

let page: ReturnType<typeof renderApp>;
const menu = async (id: string) => {
  page.el.querySelector(`[data-tab-id="${id}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 }));
  await settle();
  return async (label: string) => {
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent === label)!.click();
    await settle();
  };
};
const undo = async () => {
  [...toast(page.el)!.querySelectorAll("button")].find((b) => b.textContent === "Undo")!.click();
  await settle();
};

beforeEach(async () => {
  resetFakeDaemon();
  clearDrafts();
  Object.assign(replies, {
    "session.list": { sessions, projects: ["/p/demo"] },
    "session.subscribe": (m: { sessionId: string }) => ({ logEpoch: "e1", session: sessions.find((s) => s.id === m.sessionId) }),
    "models.list": { models: [] },
    "fs.list": { entries: [] },
    "fs.search": { paths: [] },
  });
  localStorage.setItem("claude-ui.tabs", JSON.stringify([ID, S2, S3]));
  location.hash = `#${S2}`;
  page = renderApp();
  await settle();
});
afterEach(() => {
  page.unmount();
  window.dispatchEvent(new Event("pagehide"));
  localStorage.clear();
  sessionStorage.clear();
});

describe("tab menu commands", () => {
  it("Close others closes the other tabs without a dialog, toasts 'Closed 2 tabs'; Undo puts them back in place", async () => {
    expect(tabIds(page.el)).toEqual([ID, S2, S3]);
    const click = await menu(S2);
    await click("Close others");
    expect(document.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull();
    expect(tabIds(page.el)).toEqual([S2]);
    expect(toast(page.el)?.textContent).toContain("Closed 2 tabs");
    await undo();
    expect(tabIds(page.el)).toEqual([ID, S2, S3]);
  });

  it("Close to the right closes the tabs after it and Reopen closed tab brings the last one back", async () => {
    const click = await menu(ID);
    await click("Close to the right");
    expect(tabIds(page.el)).toEqual([ID]);
    expect(toast(page.el)?.textContent).toContain("Closed 2 tabs");
    const again = await menu(ID);
    await again("Reopen closed tab");
    expect(tabIds(page.el)).toHaveLength(2);
  });
});
