// @module-tag user-visible
import { flushSync, mount, tick, unmount } from "svelte";
import { afterEach, expect, it } from "vitest";
import PastedBlock from "./pasted-text.svelte";

let cleanup = () => {};
afterEach(() => cleanup());
const body = "a\nb\nc";
async function render(id: string) {
  const target = document.body.appendChild(document.createElement("div"));
  const app = mount(PastedBlock, { target, props: { body, id } });
  cleanup = () => (unmount(app), target.remove());
  await tick();
  return target;
}

it("PastedBlock is collapsed with the line count, expands on click and stays expanded after a remount", async () => {
  let el = await render("t:0");
  expect(el.querySelector('[data-testid="pasted-block"]')!.textContent).toContain("2 lines");
  expect(el.querySelector('[data-testid="pasted-block-body"]')).toBeNull();
  flushSync(() => el.querySelector<HTMLElement>('[data-testid="pasted-block"]')!.click());
  await tick();
  expect(el.querySelector('[data-testid="pasted-block-body"]')!.textContent).toBe(body);
  cleanup();
  el = await render("t:0");
  expect(el.querySelector('[data-testid="pasted-block-body"]')).not.toBeNull();
  cleanup();
  el = await render("other:0");
  expect(el.querySelector('[data-testid="pasted-block-body"]')).toBeNull();
});
