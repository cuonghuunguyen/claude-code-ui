// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import Host from "./continued-card-host.svelte";

let app: Record<string, unknown> | undefined;
const render = (props: Record<string, unknown>) => {
  app = mount(Host, { target: document.body, props: props as never });
  flushSync();
};
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

it("shows Continued from with the source title, the handoff folded, and opens the source on click", () => {
  const open = vi.fn();
  render({ text: "[claude-ui continued] source=abc side=ssh:box\n## Goal\nship it", source: { open, title: (id: string) => (id === "abc" ? "Old chat" : undefined) } });
  expect(q("continued-card")!.textContent).toContain("Continued from Old chat");
  expect(q("continued-text")).toBeNull();
  q("continued-toggle")!.click();
  flushSync();
  expect(q("continued-text")!.textContent).toContain("ship it");
  q("continued-from")!.click();
  expect(open).toHaveBeenCalledWith("abc");
});

it("the handoff row shows Continued on with the target and opens it, or says Not sent", () => {
  const open = vi.fn();
  const tag = '<claude-ui-handoff id="0123456789ab"/>\nWrite it';
  const link = { sessionId: "new", side: "ssh:box", sideLabel: "SSH: box", cwd: "/w", at: 1 };
  render({ text: tag, row: true, source: { open, title: () => "Target chat", link: (_s: string, h: string) => (h === "0123456789ab" ? link : undefined) } });
  expect(q("continued-on")!.textContent).toContain("Continued on SSH: box in Target chat");
  q("continued-on")!.click();
  expect(open).toHaveBeenCalledWith("new");
  unmount(app!);
  document.body.innerHTML = "";
  // The target's title is its first prompt until one is made: the marker line is not shown.
  render({ text: tag, row: true, source: { open, title: () => "[claude-ui continued] source=abc side=ssh:box ## Goal Ship it", link: () => link } });
  expect(q("continued-on")!.textContent).toContain("Continued on SSH: box in Continued: Goal Ship it");
  expect(q("continued-on")!.textContent).not.toContain("[claude-ui continued]");
  unmount(app!);
  document.body.innerHTML = "";
  render({ text: tag, row: true, source: { open, title: () => undefined } });
  expect(q("handoff-not-sent")).not.toBeNull();
});
