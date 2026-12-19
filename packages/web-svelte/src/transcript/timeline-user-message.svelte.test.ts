// @module-tag user-visible
// @vitest-environment jsdom
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it } from "vitest";
import { emptySession } from "@web/store.ts";
import { saveTimestamps } from "@web/timestamps.ts";
import UserMessage from "./timeline-user-message.svelte";

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
  localStorage.clear();
});

const render = (at?: number) => {
  app = mount(UserMessage as never, { target: document.body, props: { part: { type: "user_text", id: "u1", text: "hello", images: [], ...(at && { at }) }, view: emptySession(), index: 0, actions: null } });
  flushSync();
  return document.querySelector<HTMLElement>('[data-testid="prompt-time"]');
};

it("a prompt shows the time it was sent under its bubble only with Show timestamps on, and only when it has one (GH-1310)", () => {
  const at = new Date(2026, 9, 5, 9, 5).getTime();
  expect(render(at)).toBeNull();
  unmount(app!);
  document.body.innerHTML = "";
  saveTimestamps(true);
  const time = render(at)!;
  expect(time.getAttribute("datetime")).toBe(new Date(at).toISOString());
  expect(time.textContent!.trim().length).toBeGreaterThan(0);
  unmount(app!);
  document.body.innerHTML = "";
  expect(render(undefined)).toBeNull();
});
