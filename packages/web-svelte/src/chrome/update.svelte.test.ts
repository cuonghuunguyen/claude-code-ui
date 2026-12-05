// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Update from "./update.svelte";
import { nextUpdate } from "./update.ts";
import type { UpdateInfo } from "./update.types.ts";

let app: ReturnType<typeof mount> | undefined;
beforeEach(() => localStorage.clear());
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
});
const toast = () => document.querySelector<HTMLElement>('[data-testid="update-toast"]');
const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === label);
const show = (update: UpdateInfo, request: (m: never) => Promise<unknown> = vi.fn(async () => ({}))) => {
  if (app) unmount(app);
  app = mount(Update, { target: document.body, props: { update, request: request as never } });
  flushSync();
};
const settle = () => new Promise((r) => setTimeout(r, 0));

const available = nextUpdate(undefined, { type: "update_available", version: "0.2.1", current: "0.2.0" })!;

it("available -> installing -> waiting -> restarting, and the install then restart requests; toast card with 44px coarse targets", async () => {
  const request = vi.fn(async (m: { type: string }) => (m.type === "update.install" ? { installed: "0.2.1" } : { waitingFor: 1 }));
  show(available, request);
  expect(toast()!.textContent).toContain("Update available");
  expect(toast()!.textContent).toContain("claude-ui 0.2.1 is available (you have 0.2.0).");
  expect(button("Not yet")!.className).toContain("pointer-coarse:min-h-11");
  button("Update and restart")!.click();
  await settle();
  expect(request.mock.calls.map((c) => c[0])).toEqual([{ type: "update.install" }, { type: "update.restart" }]);

  let u = nextUpdate(available, { type: "update_state", phase: "installing" })!;
  show(u, request);
  expect(toast()!.textContent).toContain("Installing claude-ui 0.2.1…");
  expect(document.querySelectorAll("button")).toHaveLength(0);

  u = nextUpdate(u, { type: "update_state", phase: "waiting", waitingFor: 1, terminals: 2 })!;
  show(u, request);
  expect(toast()!.textContent).toContain("Restarts when 1 session is idle and closes 2 open terminals. Restart now ends 1 running session.");
  button("Restart now")!.click();
  expect(request).toHaveBeenLastCalledWith({ type: "update.restart", now: true });

  u = nextUpdate(u, { type: "update_state", phase: "restarting" })!;
  show(u, request);
  expect(toast()!.textContent).toContain("Restarting claude-ui 0.2.1…");
});

it("open terminals only: the notice says the restart closes them and waits for Restart now", () => {
  const request = vi.fn(async () => ({}));
  show({ ...available, state: { phase: "waiting", waitingFor: 0, terminals: 1 } }, request);
  expect(toast()!.textContent).toContain("Restarting closes 1 open terminal.");
  button("Restart now")!.click();
  expect(request).toHaveBeenLastCalledWith({ type: "update.restart", now: true });
  show({ ...available, state: { phase: "waiting", waitingFor: 2, terminals: 0 } }, request);
  expect(toast()!.textContent).toContain("Restarts when 2 sessions are idle. Restart now ends 2 running sessions.");
});

it("Not yet hides it until a newer version, also after a reload", () => {
  show(available);
  button("Not yet")!.click();
  flushSync();
  expect(toast()).toBeNull();
  // A reload of the page: still hidden.
  show(available);
  expect(toast()).toBeNull();
  show({ version: "0.2.2", current: "0.2.0" });
  expect(toast()!.textContent).toContain("0.2.2");
});

it("an install failure shows npm's lines with Try again", async () => {
  const request = vi.fn(async () => {
    throw new Error("npm ERR! code EACCES");
  });
  show(available, request);
  button("Update and restart")!.click();
  await settle();
  flushSync();
  expect(toast()!.textContent).toContain("Update failed");
  expect(toast()!.textContent).toContain("npm ERR! code EACCES");
  expect(button("Try again")).toBeTruthy();
});

it("an update_state without a known version is ignored; update_available starts over", () => {
  expect(nextUpdate(undefined, { type: "update_state", phase: "installing" })).toBeUndefined();
  const waiting = nextUpdate(available, { type: "update_state", phase: "installing" });
  expect(nextUpdate(waiting, { type: "update_available", version: "0.2.1", current: "0.2.0" })).toEqual(available);
});
