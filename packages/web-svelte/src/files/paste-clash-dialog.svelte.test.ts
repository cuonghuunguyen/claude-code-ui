// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import PasteClashDialog from "./paste-clash-dialog.svelte";

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});
const settle = async () => {
  for (let i = 0; i < 4; i++) {
    await new Promise((r) => setTimeout(r, 0));
    flushSync();
  }
};
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid=${id}]`);

it("Apply to all passes all=true with the choice; without remaining items there is no checkbox", async () => {
  const answer = vi.fn();
  app = mount(PasteClashDialog, { target: document.body, props: { ask: { name: "a.txt", folder: "src", remaining: 2, answer } } });
  await settle();
  q("paste-clash-all")!.click();
  q("paste-clash-replace")!.click();
  expect(answer).toHaveBeenCalledWith("replace", true);
  unmount(app);
  document.body.innerHTML = "";
  app = mount(PasteClashDialog, { target: document.body, props: { ask: { name: "a.txt", folder: "src", remaining: 0, answer } } });
  await settle();
  expect(q("paste-clash-all")).toBeNull();
});
