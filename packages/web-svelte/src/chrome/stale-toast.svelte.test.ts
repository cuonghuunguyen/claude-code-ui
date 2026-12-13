// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { expect, it, vi } from "vitest";
import StaleToast from "./stale-toast.svelte";

it("shows the daemon's note, stays until Dismiss, and Dismiss calls back", () => {
  const onDismiss = vi.fn();
  const app = mount(StaleToast, { target: document.body, props: { note: "claude-ui 0.4.2 is installed but this daemon still runs 0.4.1; it runs after a restart.", onDismiss } });
  flushSync();
  const toast = document.querySelector('[data-testid="stale-toast"]')!;
  expect(toast.getAttribute("role")).toBe("status");
  expect(toast.textContent).toContain("The daemon runs older code");
  expect(toast.textContent).toContain("claude-ui 0.4.2 is installed but this daemon still runs 0.4.1");
  [...toast.querySelectorAll("button")].find((b) => b.textContent === "Dismiss")!.click();
  expect(onDismiss).toHaveBeenCalledTimes(1);
  unmount(app);
});
