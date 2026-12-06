// @module-tag user-visible
// Ported from packages/web/src/tabs-bar-compact-context.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// GH-431: compact chips on md and up: the hover/click menu lists the group's tabs only; the group actions are in the right-click context menu. Below md the tap menu keeps them.
import { act, collapse, createRoot, settle as settleDom, squash } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import TabsBar from "./tabs-bar.svelte";
import { type TabInfo } from "./tabs-bar.ts";
import { NEW_TAB } from "@web/tabs.ts";

const A = "/p/alpha";
const T = (title: string, cwd: string): TabInfo => ({ title, cwd, group: cwd, state: "idle", unread: false });
const INFO: Record<string, TabInfo> = { [NEW_TAB]: { title: "New session", unread: false }, a1: T("First", A), a2: T("Second", A), b1: T("Beta one", "/p/beta") };
const noop = { onSelect: () => {}, onClose: () => {}, onMove: () => {}, onMoveGroup: () => {}, onMoveGroupTo: () => {}, onNew: () => {}, onAction: () => {}, onRenamed: () => {} };
const cleanup = (count: number) => ({ cleanupMenu: vi.fn((scope?: string[]) => ({ items: [{ rule: "idle" as const, label: "Close idle tabs", count: scope ? count : 99 }], kept: { count: 0, text: "" } })), onCleanup: vi.fn() });

let root: ReturnType<typeof createRoot> | undefined;
const realMatchMedia = window.matchMedia;
beforeEach(() => localStorage.clear());
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  window.matchMedia = realMatchMedia;
});

const mount = async (extra: Record<string, unknown> = {}) => {
  const el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  root!.render(TabsBar, { ...noop, compact: true, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO[id]!, onCloseOtherGroups: () => {}, ...cleanup(2), ...extra }); await settleDom();
  return el;
};
const chip = (el: HTMLElement) => el.querySelector<HTMLElement>(`[data-group-chip="${A}"]`)!;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const labels = () => [...document.querySelectorAll('[role="menuitem"]:not([data-menu-close]):not([data-menu-tab])')].map((i) => collapse(i.textContent));
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-menu-tab]")].map((n) => n.dataset.menuTab);
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const rightClick = (c: Element) => act(async () => void c.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })));
const hover = async (c: Element) => {
  for (const type of ["pointerover", "pointerenter", "mouseover", "mouseenter", "pointermove", "mousemove"]) {
    c.dispatchEvent(new (type.startsWith("pointer") ? PointerEvent : MouseEvent)(type, { bubbles: true, pointerType: "mouse" } as PointerEventInit)); await settleDom();
  }
};

it("AC1 md and up: the compact chip's hover menu shows the header and the tab rows only", async () => {
  const el = await mount();
  await hover(chip(el));
  expect(rows()).toEqual(["a1", "a2"]);
  expect(labels()).toEqual([]);
  for (const id of ["tab-group-cleanup", "tab-group-close-others", "tab-group-close"]) expect(byId(id)).toBeNull();
  expect(byId("tab-group-menu")!.textContent).toContain("/p/alpha");
  expect(byId("tab-group-menu")!.querySelector('[role="separator"]')).toBeNull();
});

it("AC1 md and up: the click menu has no group actions either", async () => {
  const el = await mount();
  chip(el).click(); await settleDom();
  await settle();
  expect(rows()).toEqual(["a1", "a2"]);
  expect(byId("tab-group-close")).toBeNull();
});

it("AC2 a right click on a compact chip opens a context menu: Move left/right, separator, Clean up, Close other groups, Close group; no Collapse/Expand", async () => {
  const el = await mount();
  await rightClick(chip(el));
  await settle();
  expect(byId("tab-group-menu")).toBeNull();
  const menu = byId("tab-group-context-menu")!;
  expect(menu).not.toBeNull();
  expect(labels()).toEqual(["Move group left", "Move group right", "Clean up group 2", "Close other groups", "Close group"]);
  expect(rows()).toEqual([]);
  const sep = menu.querySelector('[role="separator"]')!;
  expect(squash(sep.previousElementSibling?.textContent)).toBe(squash("Move group right"));
  expect(sep.nextElementSibling?.getAttribute("data-testid")).toBe("tab-group-cleanup");
});

it("AC2 the context menu items keep their behaviour: move (first group: left disabled), clean up, close others, close group", async () => {
  const onMoveGroup = vi.fn();
  const onClose = vi.fn();
  const onCloseGroup = vi.fn();
  const onCloseOtherGroups = vi.fn();
  const c = cleanup(2);
  const el = await mount({ onClose, onMoveGroup, onCloseGroup, onCloseOtherGroups, ...c });
  const open = async () => { await rightClick(chip(el)); await settle(); };
  await open();
  const items = () => [...document.querySelectorAll<HTMLElement>('[data-testid="tab-group-context-menu"] [role="menuitem"]')];
  expect(items()[0]!.hasAttribute("data-disabled")).toBe(true);
  items()[1]!.click(); await settleDom();
  expect(onMoveGroup).toHaveBeenCalledWith(A, 1);
  await open();
  byId("tab-group-cleanup")!.click(); await settleDom();
  expect(c.onCleanup).toHaveBeenCalledWith("idle", ["a1", "a2"]);
  await open();
  byId("tab-group-close-others")!.click(); await settleDom();
  expect(onCloseOtherGroups).toHaveBeenCalledWith(A);
  await open();
  byId("tab-group-close")!.click(); await settleDom();
  expect(onCloseGroup).toHaveBeenCalledWith(A, ["a1", "a2"]);
  expect(onClose).not.toHaveBeenCalled();
});

it("AC2 Clean up group is disabled with nothing to clean, Close other groups with no other group", async () => {
  const c = cleanup(0);
  const el = await mount({ tabs: ["a1", "a2"], ...c });
  await rightClick(chip(el));
  await settle();
  expect(byId("tab-group-cleanup")!.getAttribute("aria-disabled")).toBe("true");
  expect(byId("tab-group-close-others")!.getAttribute("aria-disabled")).toBe("true");
  byId("tab-group-cleanup")!.click(); await settleDom();
  expect(c.onCleanup).not.toHaveBeenCalled();
});

it("AC2 Shift+F10 and the ContextMenu key on a focused compact chip open the context menu", async () => {
  for (const init of [{ key: "F10", shiftKey: true }, { key: "ContextMenu" }]) {
    const el = await mount();
    chip(el).focus(); await settleDom();
    chip(el).dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })); await settleDom();
    await settle();
    expect(byId("tab-group-context-menu")).not.toBeNull();
    expect(byId("tab-group-menu")).toBeNull();
    expect(byId("tab-group-context-menu")!.contains(document.activeElement)).toBe(true);
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Escape" })); await settleDom();
    await settle();
    expect(byId("tab-group-context-menu")).toBeNull();
    expect(document.activeElement).toBe(chip(el));
    root!.unmount(); await settleDom();
    document.body.innerHTML = "";
  }
});

it("AC3 opening the context menu closes the hover menu, and hovering does not open it again while the context menu is open", async () => {
  const el = await mount();
  await hover(chip(el));
  expect(byId("tab-group-menu")).not.toBeNull();
  await rightClick(chip(el));
  await settle();
  expect(byId("tab-group-context-menu")).not.toBeNull();
  expect(byId("tab-group-menu")).toBeNull();
  await hover(chip(el));
  await settle();
  expect(byId("tab-group-menu")).toBeNull();
  expect(byId("tab-group-context-menu")).not.toBeNull();
});

it("AC4 below md there are no chips: the strip holding them is hidden below md (the switcher shows instead), so the chip menus have no phone variant", async () => {
  const el = await mount();
  const strip = chip(el).closest<HTMLElement>(".hidden")!;
  expect(strip.className).toContain("md:flex");
  expect(el.querySelector(".md\\:hidden")).not.toBeNull(); // the "Switch tab" switcher, shown below md only
});

it("AC3 a click-opened menu closes when the context menu opens (focus goes into it), and the click menu opens again once the context menu is closed", async () => {
  const el = await mount();
  chip(el).click(); await settleDom();
  await settle();
  expect(byId("tab-group-menu")).not.toBeNull();
  await rightClick(chip(el));
  await settle();
  expect(byId("tab-group-menu")).toBeNull();
  expect(byId("tab-group-context-menu")!.contains(document.activeElement)).toBe(true);
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Escape" })); await settleDom();
  await settle();
  expect(byId("tab-group-context-menu")).toBeNull();
  chip(el).click(); await settleDom();
  await settle();
  expect(byId("tab-group-menu")).not.toBeNull();
  expect(rows()).toEqual(["a1", "a2"]);
});

/** A matchMedia whose md query can flip while mounted (use-narrow caches one list per query). */
const flippable = (narrow: boolean) => {
  const lists = new Map<string, object>();
  const listeners = new Set<() => void>();
  window.matchMedia = ((q: string) => {
    if (!lists.has(q)) lists.set(q, { get matches() { return narrow && q.includes("width <"); }, media: q, addEventListener: (_: string, f: () => void) => listeners.add(f), removeEventListener: (_: string, f: () => void) => listeners.delete(f) });
    return lists.get(q);
  }) as unknown as typeof window.matchMedia;
  return async (n: boolean) => { narrow = n; await listeners.forEach((f) => f()); await settleDom(); };
};

it("crossing md with the context menu open leaves the chip working: no remount, focus kept, the menus keep opening", async () => {
  const flip = flippable(false);
  const el = await mount();
  chip(el).focus(); await settleDom();
  await rightClick(chip(el));
  await settle();
  expect(byId("tab-group-context-menu")).not.toBeNull();
  await flip(true);
  await settle();
  await flip(false);
  await settle();
  // The chip was neither remounted nor stranded: the open context menu still works and closes, then the click menu opens.
  expect(byId("tab-group-context-menu")).not.toBeNull();
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Escape" })); await settleDom();
  await settle();
  expect(byId("tab-group-context-menu")).toBeNull();
  expect(document.activeElement).toBe(chip(el));
  chip(el).click(); await settleDom();
  await settle();
  expect(byId("tab-group-menu")).not.toBeNull();
  expect(labels()).toEqual([]);
  expect(rows()).toEqual(["a1", "a2"]);
});
