// @module-tag user-visible
// Ported from packages/web/src/rename-input.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import RenameInput from "./session-actions-rename-input.svelte";

let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => (root?.unmount(), (document.body.innerHTML = "")));

async function mount(fromMenu: boolean) {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  const onDone = vi.fn();
  root!.render(RenameInput, { title: "Old", onDone: onDone, fromMenu: fromMenu }); await settle();
  return { onDone, input: el.querySelector("input")! };
}

it("opened from a menu: a blur right away is the closing menu's focus return; the editor takes the focus back", async () => {
  const { onDone, input } = await mount(true);
  input.blur(); await settle();
  await ((await new Promise((r) => setTimeout(r, 20)))); await settle();
  expect(onDone).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(input);
});

it("opened by a double click: a blur right away ends the edit (a typed title is saved)", async () => {
  const { onDone, input } = await mount(false);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "New");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  input.blur(); await settle();
  expect(onDone).toHaveBeenCalledWith("New");
});
