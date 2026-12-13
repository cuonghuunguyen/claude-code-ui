// @module-tag user-visible
// Ported from packages/web/src/shortcuts-dialog.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, settle as settleDom } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ShortcutsDialog from "./shortcuts-dialog.svelte";
import { resetAll, specOf } from "@web/keymap.ts";

let root: ReturnType<typeof createRoot>;
let el: HTMLDivElement;
const onClose = vi.fn();
beforeEach(async () => {
  localStorage.clear();
  resetAll();
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  root.render(ShortcutsDialog, { open: true, onClose: onClose }); await settleDom();
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (id: string) => act(async () => void q(id)!.click());
const press = (init: KeyboardEventInit & { key: string }) => act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));
const text = () => q("shortcuts-dialog")!.textContent ?? "";

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));

it("the filter takes focus when the dialog opens, not on every edit or reset", async () => {
  await settle();
  expect(document.activeElement).toBe(q("shortcuts-filter"));
  (q("shortcut-edit-sidebar.toggle") as HTMLElement).focus();
  await click("shortcut-edit-sidebar.toggle");
  await settle();
  expect(document.activeElement).not.toBe(q("shortcuts-filter"));
  await press({ key: "b", code: "KeyB", ctrlKey: true, altKey: true });
  await settle();
  expect(document.activeElement).not.toBe(q("shortcuts-filter"));
});

const focusClick = async (id: string) => (q(id)!.focus(), await click(id));

