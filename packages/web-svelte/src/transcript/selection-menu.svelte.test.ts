// @module-tag user-visible
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushSync, mount as svelteMount, unmount as svelteUnmount } from "svelte";
import Host from "./selection-menu-host.svelte";

const onAdd = vi.fn();
const onQuote = vi.fn();
const onDismiss = vi.fn();
let anchor: DOMRect | undefined;
let stop = () => {};
const q = (s: string) => document.querySelector<HTMLElement>(s);
const mount = (props: { onScroll?: "hide" | "follow"; keepOnPointerDown?: (el: Element) => boolean } = {}) => {
  const app = svelteMount(Host, { target: document.getElementById("app")!, props: { anchor: () => anchor, source: () => q("#src"), onDismiss, onAdd, onQuote, ...props } } as never);
  flushSync();
  stop = () => void svelteUnmount(app);
};
beforeEach(() => {
  document.body.innerHTML = `<div id="app"></div><div id="src"><input id="in"></div><textarea id="out"></textarea>`;
  anchor = new DOMRect(100, 200, 80, 20);
});
afterEach(() => {
  stop();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("renders a toolbar with one button per action", () => {
  mount();
  expect(q('[data-testid="selection-menu"]')!.getAttribute("role")).toBe("toolbar");
  expect(q('[data-testid="selection-menu-add"]')!.textContent?.trim()).toBe("Add to chat");
  expect(q('[data-testid="selection-menu-quote"]')!.textContent?.trim()).toBe("Quote");
});
it("an action runs, then dismisses", () => {
  mount();
  q('[data-testid="selection-menu-quote"]')!.click();
  expect(onQuote).toHaveBeenCalledOnce();
  expect(onAdd).not.toHaveBeenCalled();
  expect(onDismiss).toHaveBeenCalledOnce();
});
it("pointerdown on a button is default-prevented (the source keeps focus)", () => {
  mount();
  const e = new Event("pointerdown", { bubbles: true, cancelable: true });
  q('[data-testid="selection-menu-add"]')!.dispatchEvent(e);
  expect(e.defaultPrevented).toBe(true);
  expect(onDismiss).not.toHaveBeenCalled();
});
it("Escape dismisses; it is default-prevented only from the body or the source", () => {
  mount();
  const esc = () => new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  const a = esc();
  q("#out")!.focus();
  onDismiss.mockClear();
  window.dispatchEvent(a);
  expect(a.defaultPrevented).toBe(false);
  expect(onDismiss).toHaveBeenCalledOnce();
  const b = esc();
  q("#in")!.focus();
  onDismiss.mockClear();
  window.dispatchEvent(b);
  expect(b.defaultPrevented).toBe(true);
  expect(onDismiss).toHaveBeenCalledOnce();
});
it("pointerdown outside dismisses; on the menu it does not", () => {
  mount();
  q('[data-testid="selection-menu"]')!.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  expect(onDismiss).not.toHaveBeenCalled();
  q("#out")!.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  expect(onDismiss).toHaveBeenCalledOnce();
});
it("keepOnPointerDown: pointerdown on a kept element does not dismiss; elsewhere it does", () => {
  mount({ keepOnPointerDown: (el) => el.id === "in" });
  q("#in")!.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  expect(onDismiss).not.toHaveBeenCalled();
  q("#out")!.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  expect(onDismiss).toHaveBeenCalledOnce();
});
it("focus moving outside the source dismisses; inside the source it does not", () => {
  mount();
  q("#in")!.focus();
  expect(onDismiss).not.toHaveBeenCalled();
  q("#out")!.focus();
  expect(onDismiss).toHaveBeenCalledOnce();
});
it("no anchor: nothing is drawn", () => {
  anchor = undefined;
  mount();
  expect(q('[data-testid="selection-menu"]')).toBeNull();
});
it('scroll: "hide" dismisses', () => {
  mount({ onScroll: "hide" });
  document.dispatchEvent(new Event("scroll"));
  expect(onDismiss).toHaveBeenCalledOnce();
});
it('scroll: "follow" keeps the menu and re-reads the anchor', async () => {
  vi.useFakeTimers();
  mount();
  anchor = new DOMRect(100, 400, 80, 20);
  document.dispatchEvent(new Event("scroll"));
  await vi.advanceTimersByTimeAsync(20);
  flushSync();
  expect(onDismiss).not.toHaveBeenCalled();
  expect(q('[data-testid="selection-menu"]')!.style.top).toBe("392px");
});
it("touch: buttons are 44px high (min-h-11) and the menu sits below the anchor", () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)" }));
  mount();
  expect(q('[data-testid="selection-menu-add"]')!.className).toContain("min-h-11");
  expect(q('[data-testid="selection-menu"]')!.style.top).toBe("228px");
});
