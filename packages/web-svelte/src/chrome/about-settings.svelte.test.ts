// @module-tag user-visible
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import About from "./about-settings.svelte";
import type { UpdateInfo } from "./update.types.ts";
import { byText, q, render, settle } from "./settings-test-utils.svelte";

let view: ReturnType<typeof render> | undefined;
beforeEach(() => localStorage.clear());
afterEach(() => view?.unmount());

const mountAbout = (p: Record<string, unknown>) => (view = render(About, { daemonVersion: "0.2.0", ...p }));
const row = () => q("settings-about-updates")!;
const available: UpdateInfo = { version: "0.2.1", current: "0.2.0" };

it("shows the available version and updates from here", async () => {
  const request = vi.fn(async (m: { type: string }) => (m.type === "update.install" ? { installed: "0.2.1" } : { waitingFor: 0 }));
  mountAbout({ update: available, onCheckUpdate: vi.fn(), request });
  expect(row().textContent).toContain("claude-ui 0.2.1 is available (you have 0.2.0).");
  byText("Update and restart")!.click();
  await settle();
  expect(request.mock.calls.map((c) => c[0])).toEqual([{ type: "update.install" }, { type: "update.restart" }]);
});

it("Check for updates: says when this is the latest version", async () => {
  const onCheckUpdate = vi.fn(async () => ({ current: "0.2.0" }));
  mountAbout({ onCheckUpdate });
  expect(row().textContent).toContain("Checked when claude-ui starts and once a day.");
  expect(byText("Update and restart")).toBeUndefined();
  byText("Check for updates")!.click();
  await settle();
  expect(onCheckUpdate).toHaveBeenCalledOnce();
  expect(row().textContent).toContain("claude-ui 0.2.0 is the latest version.");
});

it("Check for updates: updates off here, or the daemon's reason", async () => {
  mountAbout({ onCheckUpdate: async () => Promise.reject(Object.assign(new Error("updates are off"), { code: "update_unavailable" })) });
  byText("Check for updates")!.click();
  await settle();
  expect(row().textContent).toContain("Updates are off here");
  view!.unmount();
  mountAbout({ onCheckUpdate: async () => Promise.reject(Object.assign(new Error("the registry answered 503"), { code: "update_failed" })) });
  byText("Check for updates")!.click();
  await settle();
  expect(row().textContent).toContain("Could not check for updates: the registry answered 503");
});

it("an update under way shows its phase and offers no buttons but the check", () => {
  mountAbout({ update: { ...available, state: { phase: "installing" } }, onCheckUpdate: vi.fn() });
  expect(row().textContent).toContain("Installing claude-ui 0.2.1…");
  expect(byText("Update and restart")).toBeUndefined();
  expect((byText("Check for updates") as HTMLButtonElement).disabled).toBe(true);
});
