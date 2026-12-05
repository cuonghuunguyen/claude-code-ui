// @module-tag user-visible
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import BrowserLogs from "./browser-logs-settings.svelte";
import { byText, q, render, settle } from "./settings-test-utils.svelte";

let view: ReturnType<typeof render> | undefined;
beforeEach(() => localStorage.clear());
afterEach(() => {
  view?.unmount();
  vi.restoreAllMocks();
});

const fake = (over: Partial<{ count: number; state: "ready" | "unavailable" }> = {}) => {
  let count = over.count ?? 3;
  return {
    stats: vi.fn(async () => ({ count, oldest: count ? Date.UTC(2026, 10, 1) : undefined })),
    exportText: vi.fn(async () => '{"a":1}\n'),
    clear: vi.fn(async () => void (count = 0)),
    state: () => over.state ?? ("ready" as const),
    setEnabled: vi.fn(),
  };
};
const mountLogs = async (logger: ReturnType<typeof fake>) => {
  view = render(BrowserLogs, { logger });
  await settle();
};
const click = async (id: string) => {
  q(id)!.click();
  await settle();
};

it("shows count and oldest time", async () => {
  await mountLogs(fake());
  expect(q("settings-browser-logs-status")!.textContent).toMatch(/^3 entries since /);
});

it("says logs are unavailable when storage is blocked", async () => {
  await mountLogs(fake({ count: 0, state: "unavailable" }));
  expect(q("settings-browser-logs-status")!.textContent).toBe("Browser logs are unavailable: this browser blocks storage.");
  expect(q<HTMLButtonElement>("settings-browser-logs-export")!.disabled).toBe(true);
  expect(q<HTMLButtonElement>("settings-browser-logs-clear")!.disabled).toBe(true);
});

it("Export downloads claude-ui-browser-logs-<date>.log", async () => {
  const logger = fake();
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  const names: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  await mountLogs(logger);
  await click("settings-browser-logs-export");
  expect(logger.exportText).toHaveBeenCalled();
  expect(names[0]).toMatch(/^claude-ui-browser-logs-\d{4}-\d{2}-\d{2}\.log$/);
});

it("Clear asks first and clears on confirm", async () => {
  const logger = fake();
  await mountLogs(logger);
  await click("settings-browser-logs-clear");
  expect(q("settings-browser-logs-clear-confirm")).not.toBeNull();
  byText("Cancel")!.click();
  await settle();
  expect(logger.clear).not.toHaveBeenCalled();
  expect(q("settings-browser-logs-clear-confirm")).toBeNull();
  await click("settings-browser-logs-clear");
  await click("settings-browser-logs-clear-yes");
  expect(logger.clear).toHaveBeenCalledTimes(1);
  expect(q("settings-browser-logs-status")!.textContent).toBe("No entries yet.");
});

it("Keep browser logs switch turns capture off", async () => {
  const logger = fake();
  await mountLogs(logger);
  expect(q("settings-browser-logs-keep")!.getAttribute("aria-checked")).toBe("true");
  await click("settings-browser-logs-keep");
  expect(localStorage.getItem("claude-ui.browserLogs")).toBe("off");
  expect(logger.setEnabled).toHaveBeenCalledWith(false);
  expect(q("settings-browser-logs-status")!.textContent).toBe("Off: nothing is kept.");
});
