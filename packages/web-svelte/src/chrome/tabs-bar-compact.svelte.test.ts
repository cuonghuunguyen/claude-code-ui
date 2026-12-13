// @module-tag user-visible
// Ported from packages/web/src/tabs-bar-compact.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// GH-154: compact tabs (every group drawn as its chip; the chip opens a menu of its tabs) and the unread state on a chip.
import { act, collapse, createRoot, h, settle as settleDom, squash } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import TabsBar from "./tabs-bar.svelte";
import { CHIP_HOVER_DELAY_MS, type TabInfo } from "./tabs-bar.ts";
import { NEW_TAB } from "@web/tabs.ts";

const A = "/p/alpha";
const B = "/p/beta";
const T = (title: string, cwd: string, extra: Partial<TabInfo> = {}): TabInfo => ({ title, cwd, group: cwd, state: "idle", unread: false, ...extra });
const INFO: Record<string, TabInfo> = { [NEW_TAB]: { title: "New session", unread: false }, a1: T("First", A), a2: T("Second", A), b1: T("Beta one", B) };

let root: ReturnType<typeof createRoot> | undefined;
beforeEach(() => localStorage.clear());
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});

const noop = { onSelect: () => {}, onClose: () => {}, onMove: () => {}, onMoveGroup: () => {}, onMoveGroupTo: () => {}, onNew: () => {}, onAction: () => {}, onRenamed: () => {} };
const mount = async (ui: Parameters<ReturnType<typeof createRoot>["render"]>[0]) => {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  root!.render(ui); await settleDom();
  return el;
};
const chips = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('[data-testid="tab-group-chip"]')];
const chip = (el: HTMLElement, key: string) => el.querySelector<HTMLElement>(`[data-group-chip="${key}"]`)!;
const tabIds = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>("[data-tab-id]")].map((t) => t.dataset.tabId);
const order = (el: HTMLElement) =>
  [...el.querySelectorAll('[data-testid="tab-group-chip"], [role="tab"]')].map((n) => n.getAttribute("data-group-chip") ?? n.closest("[data-tab-id]")?.getAttribute("data-tab-id"));
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]:not([data-menu-close])')];
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const key = (el: Element, k: string, init: KeyboardEventInit = {}) => act(async () => void el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, ...init })));

it("a chip shows unread when nothing more urgent runs; needs input beats running beats unread", async () => {
  const info = (over: Record<string, Partial<TabInfo>>) => (id: string) => ({ ...INFO[id]!, ...over[id] });
  const view = (over: Record<string, Partial<TabInfo>>) => h(TabsBar, { ...noop, tabs: ["a1", "a2", "b1"], activeId: "b1", info: info(over) });
  const el = await mount(view({ a1: { unread: true } }));
  chip(el, A).click(); await settleDom();
  expect(chip(el, A).querySelector('[data-dot="unread"]')).not.toBeNull();
  expect(chip(el, A).getAttribute("aria-label")).toMatch(/, unread$/);
  expect(chip(el, B).querySelector('[data-dot="unread"]')).toBeNull();
  root!.render(view({ a1: { unread: true }, a2: { state: "running" } })); await settleDom();
  expect(chip(el, A).querySelector('[data-icon="running"]')).not.toBeNull();
  expect(chip(el, A).querySelector('[data-dot="unread"]')).toBeNull();
  expect(chip(el, A).getAttribute("aria-label")).toMatch(/, running$/);
  root!.render(view({ a1: { state: "needs_input" }, a2: { state: "running" } })); await settleDom();
  expect(chip(el, A).querySelector('[data-icon="needs_input"]')).not.toBeNull();
  expect(chip(el, A).querySelector('[data-icon="running"]')).toBeNull();
});

it("compact: every group is its chip, the active tab stays after its chip, the stored collapse set is untouched", async () => {
  localStorage.setItem("claude-ui.tab-groups-collapsed", '["/p/beta"]');
  const el = await mount(h(TabsBar, { ...noop, compact: true, tabs: ["a1", "a2", "b1"], activeId: "a2", info: (id: string) => INFO[id]! }));
  expect(chips(el).map((c) => squash(c.textContent))).toEqual(["alpha2", "beta1"].map((x) => squash(x as string)));
  expect(tabIds(el)).toEqual(["a2"]);
  expect(order(el)).toEqual([A, "a2", B]);
  expect(localStorage.getItem("claude-ui.tab-groups-collapsed")).toBe('["/p/beta"]');
  expect(chip(el, A).getAttribute("aria-haspopup")).toBe("menu");
});

it("compact: a single group still shows its chip", async () => {
  const el = await mount(h(TabsBar, { ...noop, compact: true, tabs: ["a1", "a2"], activeId: "a1", info: (id: string) => INFO[id]! }));
  expect(chips(el).map((c) => squash(c.textContent))).toEqual(["alpha2"].map((x) => squash(x as string)));
  expect(tabIds(el)).toEqual(["a1"]);
});

it("compact: a chip click lists the group's tabs; picking one selects it and the strip follows the active tab", async () => {
  const onSelect = vi.fn();
  const view = (activeId: string) => h(TabsBar, { ...noop, compact: true, onSelect: onSelect, tabs: ["a1", "a2", "b1"], activeId: activeId, info: (id: string) => ({ ...INFO[id]!, state: id === "a2" ? "running" : "idle" }) });
  const el = await mount(view("a1"));
  chip(el, A).click(); await settleDom();
  await settle();
  expect(items().length).toBe(2); // two tabs (GH-431: the group actions are in the context menu)
  expect(items()[0]!.textContent).toContain("First");
  expect(items()[0]!.getAttribute("aria-current")).toBe("true");
  expect(items()[1]!.textContent).toContain("Second");
  // The spinner shows running: no text, but the row's accessible name keeps it.
  expect(items()[1]!.textContent).not.toContain("running");
  expect(items()[1]!.querySelector("svg.animate-spin")).not.toBeNull();
  expect(items()[1]!.getAttribute("aria-label")).toMatch(/Second, running$/);
  // The click opened the menu; it did not touch the collapse set.
  expect(localStorage.getItem("claude-ui.tab-groups-collapsed")).toBeNull();
  items()[1]!.click(); await settleDom();
  expect(onSelect).toHaveBeenCalledWith("a2");
  await settle();
  expect(items().length).toBe(0);
  root!.render(view("b1")); await settleDom();
  expect(tabIds(el)).toEqual(["b1"]);
  expect(order(el)).toEqual([A, B, "b1"]);
});

it("compact, keyboard: ArrowDown opens the menu on its first item, Escape closes it and focus returns to the chip, Alt+Shift+Arrow still moves the group", async () => {
  const onMoveGroup = vi.fn();
  const el = await mount(h(TabsBar, { ...noop, compact: true, onMoveGroup: onMoveGroup, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO[id]! }));
  const c = chip(el, A);
  c.focus(); await settleDom();
  await key(c, "ArrowDown");
  await settle();
  expect(items().length).toBe(2); // two tabs (GH-431: the group actions are in the context menu)
  expect(document.activeElement).toBe(items()[0]);
  await key(document.activeElement!, "Escape");
  await settle();
  expect(items().length).toBe(0);
  expect(document.activeElement).toBe(c);
  await key(c, "ArrowRight", { altKey: true, shiftKey: true });
  expect(onMoveGroup).toHaveBeenCalledWith(A, 1);
});

it("compact: a middle click on a menu item closes that tab and keeps the menu", async () => {
  const onClose = vi.fn();
  const onSelect = vi.fn();
  const el = await mount(h(TabsBar, { ...noop, compact: true, onClose: onClose, onSelect: onSelect, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO[id]! }));
  chip(el, A).click(); await settleDom();
  await settle();
  await act(async () => {
    for (const type of ["mousedown", "mouseup", "auxclick"]) items()[1]!.dispatchEvent(new MouseEvent(type, { button: 1, bubbles: true }));
  });
  expect(onClose).toHaveBeenCalledWith("a2");
  expect(onSelect).not.toHaveBeenCalled();
  expect(items().length).toBe(2); // two tabs (GH-431: the group actions are in the context menu)
});

it("compact: hovering the chip opens the menu at once, with no opening animation", async () => {
  const el = await mount(h(TabsBar, { ...noop, compact: true, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO[id]! }));
  const c = chip(el, A);
  for (const type of ["pointerover", "pointerenter", "mouseover", "mouseenter", "pointermove", "mousemove"]) {
    c.dispatchEvent(new (type.startsWith("pointer") ? PointerEvent : MouseEvent)(type, { bubbles: true, pointerType: "mouse" } as PointerEventInit)); await settleDom();
  }
  expect(items().length).toBe(2); // two tabs (GH-431: the group actions are in the context menu)
  expect(CHIP_HOVER_DELAY_MS).toBe(0);
});

it("compact: leaving the chip closes the hover menu", async () => {
  const el = await mount(h(TabsBar, { ...noop, compact: true, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO[id]! }));
  const c = chip(el, A);
  const fire = async (types: string[]) => {
    for (const type of types) { c.dispatchEvent(new (type.startsWith("pointer") ? PointerEvent : MouseEvent)(type, { bubbles: true, pointerType: "mouse" } as PointerEventInit)); await settleDom(); }
  };
  await fire(["pointerover", "pointerenter", "mouseover", "mouseenter", "pointermove", "mousemove"]);
  expect(items().length).toBe(2); // two tabs (GH-431: the group actions are in the context menu)
  await fire(["pointerout", "pointerleave", "mouseout", "mouseleave"]);
  await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
  expect(items().length).toBe(0);
});

it("not compact: a chip click still collapses the group and no menu opens", async () => {
  const el = await mount(h(TabsBar, { ...noop, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO[id]! }));
  expect(chip(el, A).hasAttribute("aria-haspopup")).toBe(false);
  chip(el, A).click(); await settleDom();
  await settle();
  expect(chip(el, A).getAttribute("aria-expanded")).toBe("false");
  expect(items().length).toBe(0);
});

it("a chip reflects only the hidden tabs of its group, not the visible active tab", async () => {
  const view = (compact: boolean) => h(TabsBar, { ...noop, compact: compact, tabs: ["a1", "a2", "b1"], activeId: "a1", info: (id: string) => ({ ...INFO[id]!, state: id === "a1" ? "running" : "idle", unread: id === "a2" }) });
  const el = await mount(view(true));
  expect(chip(el, A).querySelector('[data-icon="running"]')).toBeNull();
  expect(chip(el, A).querySelector('[data-dot="unread"]')).not.toBeNull();
  expect(chip(el, A).getAttribute("aria-label")).toMatch(/, unread$/);
  // Expanded (not compact): every tab shows, so the chip adds nothing.
  root!.render(view(false)); await settleDom();
  expect(chip(el, A).querySelector('[data-icon="running"], [data-dot="unread"]')).toBeNull();
});

it("compact: re-rendering with equal props does not re-create the resize observer nor scroll the active tab again", async () => {
  const made = vi.fn();
  const scroll = vi.fn();
  const RO = globalThis.ResizeObserver;
  class FakeRO { constructor() { made(); } observe() {} disconnect() {} unobserve() {} }
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeRO;
  const proto = Element.prototype as { scrollIntoView?: unknown };
  const had = proto.scrollIntoView;
  proto.scrollIntoView = scroll;
  try {
    const view = () => h(TabsBar, { ...noop, compact: true, tabs: ["a1", "a2", "b1"], activeId: "a1", info: (id: string) => ({ ...INFO[id]! }) });
    await mount(view());
    const m = made.mock.calls.length;
    const s = scroll.mock.calls.length;
    for (let i = 0; i < 5; i++) { root!.render(view()); await settleDom(); }
    expect(made.mock.calls.length).toBe(m);
    expect(scroll.mock.calls.length).toBe(s);
  } finally {
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = RO;
    proto.scrollIntoView = had;
  }
});

it("compact: dragging a chip onto another reorders the groups; the press does not leave a menu or backdrop in the way", async () => {
  const onMoveGroupTo = vi.fn();
  const el = await mount(h(TabsBar, { ...noop, compact: true, onMoveGroupTo: onMoveGroupTo, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO[id]! }));
  const data = new Map<string, string>();
  const dt = { setData: (t: string, v: string) => void data.set(t, v), getData: (t: string) => data.get(t) ?? "", get types() { return [...data.keys()]; }, effectAllowed: "", dropEffect: "" };
  const fire = (target: Element, type: string, init: object = {}) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(e, { dataTransfer: dt }, init);
    target.dispatchEvent(e);
  };
  const from = chip(el, B);
  from.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })); await settleDom();
  await settle();
  // The press opens the menu (base-ui opens on mousedown); the drag that follows must close it.
  await fire(from, "dragstart"); await settleDom();
  await settle();
  expect(items().length).toBe(0);
  expect(document.querySelectorAll('[role="presentation"]').length).toBe(0);
  await fire(chip(el, A), "dragover"); await settleDom();
  await fire(chip(el, A), "drop"); await settleDom();
  expect(onMoveGroupTo).toHaveBeenCalledWith(B, A);
});

it("compact: closing the last tab of a group by middle click leaves focus on a control, not on the page body", async () => {
  function Host() {
    let tabs = $state(["a1", "b1"]); const setTabs = (next: any | ((prev: any) => any)) => (tabs = typeof next === "function" ? (next as (prev: any) => any)(tabs) : next);
    return h(TabsBar, { ...noop, compact: true, get tabs() { return tabs; }, get activeId() { return tabs[tabs.length - 1]; }, get onClose() { return (id: string) => setTabs((t: any) => t.filter((x: string) => x !== id)); }, info: (id: string) => INFO[id]! });
  }
  const el = await mount(Host());
  chip(el, A).click(); await settleDom();
  await settle();
  await act(async () => {
    for (const type of ["mousedown", "mouseup", "auxclick"]) items()[0]!.dispatchEvent(new MouseEvent(type, { button: 1, bubbles: true }));
  });
  await settle();
  expect(el.querySelector('[data-group-chip="/p/alpha"]')).toBeNull();
  expect(document.activeElement).not.toBe(document.body);
});

const middle = async (target: Element) =>
  act(async () => {
    for (const type of ["mousedown", "mouseup", "auxclick"]) target.dispatchEvent(new MouseEvent(type, { button: 1, bubbles: true, cancelable: true }));
  });

it("close group: a middle click on a chip asks to close its tabs; compact does not open the menu, not compact does not collapse", async () => {
  const onCloseGroup = vi.fn();
  const el = await mount(h(TabsBar, { ...noop, compact: true, onCloseGroup: onCloseGroup, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO[id]! }));
  await middle(chip(el, A));
  await settle();
  expect(onCloseGroup).toHaveBeenCalledWith(A, ["a1", "a2"]);
  expect(items().length).toBe(0);
  root!.render(TabsBar, { ...noop, onCloseGroup: onCloseGroup, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO[id]! }); await settleDom();
  await middle(chip(el, B));
  expect(onCloseGroup).toHaveBeenLastCalledWith(B, ["b1"]);
  expect(chip(el, B).getAttribute("aria-expanded")).toBe("true");
  expect(localStorage.getItem("claude-ui.tab-groups-collapsed")).toBeNull();
});

it("close group: not compact, the chip's context menu has Collapse, Move left (off at the first group), Move right and Close group", async () => {
  const onCloseGroup = vi.fn();
  const onMoveGroup = vi.fn();
  const el = await mount(h(TabsBar, { ...noop, onCloseGroup: onCloseGroup, onMoveGroup: onMoveGroup, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO[id]! }));
  chip(el, A).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
  await settle();
  expect(items().map((i) => squash(i.textContent))).toEqual(["Collapse group", "Move group left", "Move group right", "AFirst", "ASecond", "Close group"].map((x) => squash(x as string)));
  expect(items()[1]!.hasAttribute("data-disabled")).toBe(true);
  items().at(-1)!.click(); await settleDom();
  expect(onCloseGroup).toHaveBeenCalledWith(A, ["a1", "a2"]);
  await settle();
  expect(chip(el, A).getAttribute("aria-expanded")).toBe("true");
});

it("close group: Delete on a focused chip asks to close; Alt+Shift+Arrow still moves", async () => {
  const onCloseGroup = vi.fn();
  const onMoveGroup = vi.fn();
  const el = await mount(h(TabsBar, { ...noop, onCloseGroup: onCloseGroup, onMoveGroup: onMoveGroup, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO[id]! }));
  chip(el, A).focus(); await settleDom();
  await key(chip(el, A), "Delete");
  expect(onCloseGroup).toHaveBeenCalledWith(A, ["a1", "a2"]);
  await key(chip(el, A), "ArrowRight", { altKey: true, shiftKey: true });
  expect(onMoveGroup).toHaveBeenCalledWith(A, 1);
});
