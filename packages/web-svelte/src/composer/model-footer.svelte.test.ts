// @module-tag user-visible
// Ported from packages/web/src/model-footer.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// The model picker's footer (GH-679): after the items, not an option, closes the popup through close().
import { act, createRoot, h, settle } from "@/lib/test-root.svelte.ts";
import { afterEach, expect, it, vi } from "vitest";
import Host from "./model-chooser-test-host.svelte";
import Chooser from "./toolbar-chooser.svelte";
import ModelFooter from "./toolbar-model-footer.svelte";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never;
Element.prototype.scrollIntoView ??= () => {};

let el: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
afterEach(() => (act(() => root.unmount()), el.remove(), (document.body.innerHTML = "")));
const mount = async (node: ReturnType<typeof h>) => {
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  root.render(node); await settle();
};
/** Opens a Select with Enter on its trigger (jsdom has no usable pointer sequence for bits-ui). */
const openSelect = async (trigger: HTMLElement) => {
  trigger.focus();
  trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await settle();
};
const items = ["a", "b", "c", "d", "e"].map((v) => ({ value: v, label: v.toUpperCase(), group: "G" }));

it("a Chooser footer sits after the items, is not an option and closes the popup through close()", async () => {
  const onConnect = vi.fn();
  await mount(h(Host, { chooser: Chooser, label: "Model", testId: "m", value: "a", onChange: () => {}, items: items, footer: { onConnect } }));
  const trigger = el.querySelector<HTMLElement>('[data-testid="m"]')!;
  await openSelect(trigger);
  expect(document.querySelectorAll('[role="option"]')).toHaveLength(5);
  const connect = document.querySelector<HTMLElement>('[data-testid="models-connect"]')!;
  expect(connect.closest('[role="option"]')).toBeNull();
  connect.click(); await settle();
  expect(onConnect).toHaveBeenCalledTimes(1);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
});

it("ModelFooter: the error line with role=alert and Retry only when an error is set", async () => {
  const onRetry = vi.fn();
  await mount(h(ModelFooter, { onRetry: onRetry, onConnect: () => {}, close: () => {} }));
  expect(el.querySelector('[role="alert"]')).toBeNull();
  expect(el.querySelector('[data-testid="models-retry"]')).toBeNull();
  root.render(ModelFooter, { error: "499", onRetry: onRetry, onConnect: () => {}, close: () => {} }); await settle();
  expect(el.querySelector('[role="alert"]')!.textContent).toBe("Models could not be loaded: 499");
  el.querySelector<HTMLElement>('[data-testid="models-retry"]')!.click(); await settle();
  expect(onRetry).toHaveBeenCalledTimes(1);
});
