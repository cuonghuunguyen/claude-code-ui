// @module-tag user-visible
// Addons slice of the whole shell: the list is asked once connected and its enabled addons apply (reduced port; guide and view-cache ports of guide-app.test.tsx / app-view-cache*.test.tsx stay a backlog for S11). Not run by the slice author.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearDrafts } from "@web/drafts.ts";
import { configChanged, renderApp, replies, resetFakeDaemon, sent, settle } from "./app-test-utils.svelte.ts";

vi.mock("@web/client.ts", async (orig) => ({ ...(await orig<typeof import("@web/client.ts")>()), connect: (await import("./app-fake-daemon.ts")).fakeConnect }));

let page: ReturnType<typeof renderApp>;

beforeEach(async () => {
  resetFakeDaemon();
  clearDrafts();
  localStorage.clear();
  Object.assign(replies, {
    "session.list": { sessions: [], projects: [] },
    "models.list": { models: [] },
    "addons.list": { addons: [], picks: {} },
  });
  location.hash = "";
  page = renderApp();
  await settle();
});
afterEach(() => {
  page.unmount();
  window.dispatchEvent(new Event("pagehide"));
  localStorage.clear();
  sessionStorage.clear();
});

describe("addons", () => {
  it("asks the addon list once connected", () => {
    expect(sent.some((m) => m.type === "addons.list")).toBe(true);
  });

  it("draws the effect of an enabled addon and drops it at once when the addon is disabled", async () => {
    const fx = { name: "fx", source: { kind: "local", path: "/x" }, approved: ["ui.effect"], state: "enabled", base: "/addon/n/fx/", manifest: { name: "fx", version: "1", description: "", capabilities: ["ui.effect"], themes: [], views: [], commands: [], renderers: [], effects: [{ id: "rain", target: "window", entry: "rain.html", layer: "above", bleed: 0 }] } };
    const frame = () => document.querySelector('[data-effect="fx:rain"]');
    expect(frame()).toBeNull();
    replies["addons.list"] = { addons: [fx], picks: {} };
    configChanged({ kind: "addons" });
    await vi.waitFor(() => expect(frame()).not.toBeNull(), { timeout: 5000 });
    replies["addons.list"] = { addons: [{ ...fx, state: "disabled" }], picks: {} };
    configChanged({ kind: "addons" });
    await settle();
    expect(frame()).toBeNull();
  });

  it("the preview hash replaces the workspace", async () => {
    location.hash = "#/addon-preview";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await settle(200);
    await vi.waitFor(() => expect(document.querySelector('[data-testid="addon-preview"]')).not.toBeNull(), { timeout: 5000 });
    expect(document.querySelector('[data-testid="open-settings"]')).toBeNull();
  });
});
