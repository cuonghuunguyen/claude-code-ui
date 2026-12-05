// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import Host from "./quick-compact-card-host.svelte";

const text = "[claude-ui quick compact] source=abc\nDIGEST BODY";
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

it("shows the digest folded with a link to the source session", () => {
  const open = vi.fn();
  render({ text, source: { open, title: (id: string) => (id === "abc" ? "Old chat" : undefined) } });
  expect(q("quick-compact-card")!.textContent).toContain("Old chat");
  expect(q("quick-compact-text")).toBeNull();
  const toggle = q("quick-compact-toggle")!;
  toggle.click();
  flushSync();
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(q("quick-compact-text")!.textContent).toContain("DIGEST BODY");
  q("quick-compact-source")!.click();
  expect(open).toHaveBeenCalledWith("abc");
});

it("in place: labelled as compacted in place, no link to a source session", () => {
  render({ text, inPlace: true });
  expect(q("quick-compact-card")!.textContent).toContain("Compacted in place");
  expect(q("quick-compact-source")).toBeNull();
  q("quick-compact-toggle")!.click();
  flushSync();
  expect(q("quick-compact-text")!.textContent).toContain("DIGEST BODY");
});
