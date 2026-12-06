// @module-tag user-visible
// Ported from packages/web/src/update.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import UpdateToast from "./update.svelte";
import { nextUpdate, type UpdateInfo } from "./update.ts";

const el = document.createElement("div");
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  localStorage.clear();
  document.body.append(el);
  root = createRoot(el);
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
});
const render = (update: UpdateInfo, request: (m: never) => Promise<unknown> = vi.fn(async () => ({}))) => act(async () => root.render(UpdateToast, { update: update, request: request as never }));
const toast = () => el.querySelector<HTMLElement>('[data-testid="update-toast"]');
const button = (label: string) => [...el.querySelectorAll("button")].find((b) => b.textContent === label);

const available = nextUpdate(undefined, { type: "update_available", version: "0.2.1", current: "0.2.0" })!;

it("Not yet hides it until a newer version", async () => {
  await render(available);
  button("Not yet")!.click(); await settle();
  expect(toast()).toBeNull();
  await render({ ...available });
  expect(toast()).toBeNull();
  // A reload of the page: still hidden.
  root.unmount(); await settle();
  root = createRoot(el);
  await render(available);
  expect(toast()).toBeNull();
  await render({ version: "0.2.2", current: "0.2.0" });
  expect(toast()!.textContent).toContain("0.2.2");
});

