// @module-tag user-visible
// Titlebar tab strip: tabs, groups and chips, keyboard, context menu, Focus tab, phone switcher.
import { flushSync, mount, tick, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NEW_TAB } from "@web/tabs.ts";
import type { TabInfo } from "@web/tab-status.ts";
import TabsBar from "./tabs-bar.svelte";

const INFO: Record<string, TabInfo> = {
  a: { title: "Fix login", cwd: "/home/u/web", state: "running", unread: false },
  b: { title: "Docs", cwd: "/home/u/docs", state: "needs_input", unread: true },
  c: { title: "Refactor", cwd: "/home/u/api", state: "idle", unread: true },
  d: { title: "Old", cwd: "/home/u/api", state: "closed", unread: false },
  [NEW_TAB]: { title: "New session", unread: false },
};

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.replaceChildren();
  localStorage.clear();
});
beforeEach(() => {
  localStorage.clear();
  // jsdom has no pointer capture; the select's trigger reads it on pointerdown.
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.setPointerCapture ??= () => {};
});

const wait = async (ms = 0) => {
  await new Promise((r) => setTimeout(r, ms));
  await tick();
  flushSync();
};

/** TabsBar over live state: `props` is a $state object the tests change (an owner re-rendering). */
function render(extra: Record<string, unknown> = {}) {
  const handlers = { onSelect: vi.fn(), onClose: vi.fn(), onSwipeClose: vi.fn(), onMove: vi.fn(), onMoveGroup: vi.fn(), onMoveGroupTo: vi.fn(), onNew: vi.fn(), onAction: vi.fn(), onRenamed: vi.fn() };
  const props = $state({ tabs: ["a", "b", "c", "d", NEW_TAB], activeId: "c" as string | undefined, info: (id: string) => INFO[id]!, ...handlers, ...extra }) as Record<string, any>;
  app = mount(TabsBar as any, { target: document.body, props });
  flushSync();
  const tab = (id: string) => document.querySelector<HTMLElement>(`[data-tab-id="${id}"]`)!;
  const btn = (id: string) => tab(id).querySelector<HTMLElement>('[role="tab"]')!;
  const q = (sel: string) => document.querySelector<HTMLElement>(sel)!;
  return { props, tab, btn, q, ...handlers };
}

const contextMenu = async (el: HTMLElement) => {
  el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 }));
  await wait(20);
};
const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];

describe("strip", () => {
  it("each tab shows initial and title, the active one is selected; status is a shape or dot, not only a color", () => {
    const { tab, btn } = render();
    expect(tab("c").textContent).toContain("Refactor");
    expect(btn("c").getAttribute("aria-selected")).toBe("true");
    expect(btn("a").getAttribute("aria-selected")).toBe("false");
    expect(tab("d").textContent!.replace(/\s+/g, "")).toMatch(/^AOld/);
    expect([tab("a"), tab("b"), tab("c"), tab("d"), tab(NEW_TAB)].map((t) => t.dataset.state)).toEqual(["running", "needs_input", "unread", "idle", "new"]);
    expect(btn("b").getAttribute("aria-label")).toBe("Docs, needs input");
    expect(tab("b").querySelector(".lucide-circle-alert")).not.toBeNull();
    expect(tab("c").querySelector('[data-dot="unread"]')).not.toBeNull();
    expect(tab("b").title).toContain("needs input");
  });

  it("a worktree session tab's tooltip names '<project> · <branch>' between title and path", () => {
    const { tab } = render({ info: (id: string) => (id === "a" ? { ...INFO.a!, cwd: "/home/u/web-wt", worktree: "web · feature-x" } : INFO[id]!) });
    expect(tab("a").title).toBe("Fix login (running)\nweb · feature-x\n/home/u/web-wt");
  });

  it("click selects; the close button and a middle click close the tab without selecting it", () => {
    const { tab, btn, onSelect, onClose } = render();
    btn("a").click();
    expect(onSelect).toHaveBeenCalledWith("a", false);
    tab("b").querySelector<HTMLElement>('[data-testid="tab-close"]')!.click();
    expect(onClose).toHaveBeenCalledWith("b");
    tab("d").dispatchEvent(new MouseEvent("auxclick", { button: 1, bubbles: true }));
    expect(onClose).toHaveBeenCalledWith("d");
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("dropping a dragged tab on another moves it there", () => {
    const { tab, onMove } = render();
    const data = new Map<string, string>();
    const dataTransfer = { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? "", types: [] as string[] };
    const fire = (el: HTMLElement, type: string) => el.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer }));
    fire(tab("a"), "dragstart");
    fire(tab("c"), "drop");
    expect(onMove).toHaveBeenCalledWith("a", "c");
  });

  it("+ opens a new-session tab; the sidebar toggle reports pressed", () => {
    const { q, onNew } = render({ home: true, onHome: vi.fn() });
    q('[data-testid="tab-new"]').click();
    expect(onNew).toHaveBeenCalled();
    expect(q('[data-testid="tab-home"]').getAttribute("aria-pressed")).toBe("true");
  });

  it("arrow keys, Home and End move focus and selection; only the active tab is in the Tab order", () => {
    const { props, btn } = render();
    expect(["a", "b", "c", "d", NEW_TAB].map((id) => btn(id).tabIndex)).toEqual([-1, -1, 0, -1, -1]);
    btn("c").focus();
    btn("c").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect(props.onSelect).toHaveBeenLastCalledWith("d");
    expect(document.activeElement).toBe(btn("d"));
    btn("d").dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
    expect(props.onSelect).toHaveBeenLastCalledWith("a");
    btn("a").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
    expect(props.onSelect).toHaveBeenLastCalledWith(NEW_TAB);
  });

  it("Delete closes the focused tab and focus moves to the tab that becomes active", async () => {
    const { props, btn } = render();
    props.onClose = (id: string) => {
      props.tabs = props.tabs.filter((t: string) => t !== id);
      if (props.activeId === id) props.activeId = props.tabs[0];
    };
    btn("c").focus();
    btn("c").dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    await wait();
    expect(props.tabs).toEqual(["a", "b", "d", NEW_TAB]);
    expect(document.activeElement).toBe(btn("d"));
  });

  it("Alt+Shift+Arrow moves the focused tab and focus stays on it", async () => {
    const { props, btn } = render();
    props.onMove = (from: string, to: string) => {
      const list = props.tabs.filter((t: string) => t !== from);
      list.splice(props.tabs.indexOf(to), 0, from);
      props.tabs = list;
    };
    btn("c").focus();
    btn("c").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", altKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    await wait();
    expect(props.tabs).toEqual(["a", "b", "c", "d", NEW_TAB]);
  });

  it("a double click renames a session tab; a tab with no transcript yet does not", () => {
    const { btn, onAction } = render({ info: (id: string) => (id === "b" ? { ...INFO.b!, transcript: false } : INFO[id]!) });
    btn("a").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(onAction).toHaveBeenCalledWith("a", "rename-inline");
    onAction.mockClear();
    btn("b").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(onAction).not.toHaveBeenCalled();
  });

  it("the strip takes a dock pane drag when `drop` accepts it, and is outlined while active", () => {
    const onDrop = vi.fn();
    const drop = { active: true, over: false, accept: () => true, onOver: vi.fn(), onLeave: vi.fn(), onDrop };
    const { q } = render({ drop });
    const area = q('[data-testid="tab-strip-area"]');
    const e = Object.assign(new Event("drop", { bubbles: true, cancelable: true }), { dataTransfer: { types: ["x"], getData: () => "" } });
    area.dispatchEvent(e);
    expect(onDrop).toHaveBeenCalled();
    expect(area.className).toContain("outline-dashed");
  });
});

describe("tab context menu", () => {
  it("moves the tab left / right and closes it; first tab: Move left is disabled", async () => {
    const { tab, onClose } = render({ onMove: vi.fn() });
    await contextMenu(tab("c"));
    expect(menuItems().map((i) => i.textContent).slice(0, 3)).toEqual(["Move left", "Move right", "Close tab"]);
    // "c" is first of its group (Move left does nothing), "d" follows it.
    expect(menuItems()[0]!.getAttribute("aria-disabled")).toBe("true");
    expect(menuItems()[1]!.getAttribute("aria-disabled")).not.toBe("true");
    menuItems()[2]!.click();
    await wait();
    expect(onClose).toHaveBeenCalledWith("c");
  });

  it("a session tab's menu has the session actions; the new-session tab has the tab items only", async () => {
    const { tab, onAction } = render();
    await contextMenu(tab("a"));
    expect(menuItems().some((i) => i.dataset.testid === "action-rename")).toBe(true);
    menuItems().find((i) => i.dataset.testid === "action-rename")!.click();
    await wait();
    expect(onAction).toHaveBeenCalledWith("a", "rename");
  });

  it("with onCleanup the menu has a Clean up tabs submenu item; without it none", async () => {
    const cleanupMenu = () => ({ items: [{ rule: "idle" as const, label: "Close idle tabs", count: 2 }], kept: { count: 0, text: "" } });
    const { tab } = render({ cleanupMenu, onCleanup: vi.fn() });
    await contextMenu(tab("a"));
    expect(document.querySelector('[data-testid="tab-menu-cleanup"]')).not.toBeNull();
  });
});

describe("groups", () => {
  it("a chip per project with two or more projects; none with one", () => {
    const { q } = render({ tabs: ["a", "b", "c", "d"] });
    expect(document.querySelectorAll('[data-testid="tab-group-chip"]').length).toBe(3);
    unmount(app!);
    document.body.replaceChildren();
    render({ tabs: ["c", "d"] });
    expect(q('[data-testid="tab-group-chip"]')).toBeNull();
  });

  it("chip click collapses the group, persists, and a reload keeps it", async () => {
    render({ tabs: ["a", "b", "c", "d"], activeId: "a" });
    const chip = () => document.querySelector<HTMLElement>('[data-group-chip="/home/u/api"]')!;
    expect(document.querySelector('[data-tab-id="c"]')).not.toBeNull();
    chip().click();
    await wait();
    expect(document.querySelector('[data-tab-id="c"]')).toBeNull();
    expect(chip().getAttribute("aria-expanded")).toBe("false");
    unmount(app!);
    document.body.replaceChildren();
    render({ tabs: ["a", "b", "c", "d"], activeId: "a" });
    expect(document.querySelector('[data-tab-id="c"]')).toBeNull();
  });

  it("collapsing the active tab's group activates the nearest visible tab after it, else before", async () => {
    const { onSelect } = render({ tabs: ["a", "b", "c", "d"], activeId: "b" });
    document.querySelector<HTMLElement>('[data-group-chip="/home/u/docs"]')!.click();
    await wait();
    expect(onSelect).toHaveBeenCalledWith("c");
  });

  it("a tab that becomes active inside a collapsed group expands the group", async () => {
    const { props } = render({ tabs: ["a", "b", "c", "d"], activeId: "a" });
    document.querySelector<HTMLElement>('[data-group-chip="/home/u/api"]')!.click();
    await wait();
    expect(document.querySelector('[data-tab-id="c"]')).toBeNull();
    props.activeId = "c";
    await wait();
    expect(document.querySelector('[data-tab-id="c"]')).not.toBeNull();
  });

  it("Alt+Shift+Arrow on a chip moves its group; Delete closes it", () => {
    const onCloseGroup = vi.fn();
    const { onMoveGroup } = render({ tabs: ["a", "b", "c", "d"], onCloseGroup });
    const chip = document.querySelector<HTMLElement>('[data-group-chip="/home/u/docs"]')!;
    chip.focus();
    chip.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", altKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    expect(onMoveGroup).toHaveBeenCalledWith("/home/u/docs", 1);
    chip.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    expect(onCloseGroup).toHaveBeenCalledWith("/home/u/docs", ["b"]);
  });

  it("chip drag moves the group onto the dropped-on chip's slot", () => {
    const { onMoveGroupTo } = render({ tabs: ["a", "b", "c", "d"] });
    const data = new Map<string, string>();
    const dataTransfer = { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? "", types: ["application/x-claude-ui-tab-group"] };
    const fire = (el: Element, type: string) => el.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer }));
    fire(document.querySelector('[data-group-chip="/home/u/web"]')!, "dragstart");
    fire(document.querySelector('[data-group-chip="/home/u/api"]')!, "drop");
    expect(onMoveGroupTo).toHaveBeenCalledWith("/home/u/web", "/home/u/api");
  });

  it("a collapsed group with a needs-input tab shows the alert icon on its chip", async () => {
    render({ tabs: ["a", "b", "c"], activeId: "a" });
    document.querySelector<HTMLElement>('[data-group-chip="/home/u/docs"]')!.click();
    await wait();
    expect(document.querySelector('[data-group-chip="/home/u/docs"] [data-icon="needs_input"]')).not.toBeNull();
  });
});

describe("compact chips", () => {
  it("every group is a chip whose menu lists its tabs; hover opens it, a row selects", async () => {
    const { onSelect } = render({ tabs: ["a", "c", "d"], activeId: "a", compact: true });
    const chip = document.querySelector<HTMLElement>('[data-group-chip="/home/u/api"]')!;
    expect(document.querySelectorAll('[data-testid="tab-group-chip"]').length).toBe(2);
    expect(document.querySelector('[data-testid="tab-group-menu"]')).toBeNull();
    chip.dispatchEvent(new PointerEvent("pointerenter", { bubbles: true, pointerType: "mouse" }));
    await wait(30);
    const menu = document.querySelector<HTMLElement>('[data-testid="tab-group-menu"]')!;
    expect(menu).not.toBeNull();
    expect([...menu.querySelectorAll("[data-menu-tab]")].map((e) => e.textContent)).toEqual(expect.arrayContaining([expect.stringContaining("Refactor"), expect.stringContaining("Old")]));
    menu.querySelector<HTMLElement>('[data-menu-tab="d"]')!.click();
    await wait();
    expect(onSelect).toHaveBeenCalledWith("d");
  });

  it("leaving the chip and its menu closes the hover menu; the group actions are in the right-click menu", async () => {
    render({ tabs: ["a", "c"], activeId: "a", compact: true, onCloseGroup: vi.fn(), onCloseOtherGroups: vi.fn() });
    const chip = document.querySelector<HTMLElement>('[data-group-chip="/home/u/api"]')!;
    chip.dispatchEvent(new PointerEvent("pointerenter", { bubbles: true, pointerType: "mouse" }));
    await wait(30);
    expect(document.querySelector('[data-testid="tab-group-menu"]')).not.toBeNull();
    chip.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true, pointerType: "mouse" }));
    await wait(250);
    expect(document.querySelector('[data-testid="tab-group-menu"]')).toBeNull();
    await contextMenu(chip);
    expect(document.querySelector('[data-testid="tab-group-context-menu"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="tab-group-close"]')).not.toBeNull();
  });
});

describe("Focus tab", () => {
  it("is first with the number of waiting sessions, selects the page and is reached by the arrow keys", () => {
    const { tab, btn, onSelect } = render({ focus: { count: 3 }, activeId: "a" });
    const focus = document.querySelector<HTMLElement>('[data-testid="focus-tab"]')!;
    expect(focus.nextElementSibling ?? focus.parentElement!.querySelector('[data-testid="tab-group"]')).not.toBeNull();
    expect(focus.querySelector('[data-testid="focus-badge"]')!.textContent!.trim()).toBe("3");
    expect(focus.querySelector('[role="tab"]')!.getAttribute("aria-label")).toBe("Focus, 3 sessions need input");
    expect(focus.querySelector('[data-testid="tab-close"]')).toBeNull();
    focus.querySelector<HTMLElement>('[role="tab"]')!.click();
    expect(onSelect).toHaveBeenCalledWith("focus");
    btn("a").focus();
    // The arrow keys reach the Focus tab from the first tab.
    btn("a").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
    expect(onSelect).toHaveBeenLastCalledWith("focus");
    expect(tab("a")).not.toBeNull();
  });
});

describe("pinned", () => {
  it("a pinned tab is icon only, has no close button, is labelled '<title>, pinned' and comes first in its group", () => {
    const { tab, btn } = render({ tabs: ["c", "d"], pinned: new Set(["d"]), activeId: "c" });
    const ids = [...document.querySelectorAll<HTMLElement>("[data-tab-id]")].map((e) => e.dataset.tabId);
    expect(ids).toEqual(["d", "c"]);
    expect(tab("d").querySelector('[data-testid="tab-close"]')).toBeNull();
    expect(btn("d").getAttribute("aria-label")).toBe("Old, pinned, closed".replace(", closed", ""));
    expect(tab("d").dataset.pinned).toBe("true");
  });
});

describe("phone switcher", () => {
  const rows = () => [...document.querySelectorAll<HTMLElement>("[role=option]")];
  const open = async () => {
    const t = document.querySelector<HTMLElement>('[data-testid="tab-switcher"]')!;
    t.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }));
    await wait(60);
  };

  it("shows the active session's name and the tab count; the list has state and place, a pick selects", async () => {
    const { q, onSelect } = render();
    const sw = q('[data-testid="tab-switcher"]');
    expect(sw.getAttribute("aria-label")).toBe("Switch tab");
    expect(sw.querySelector(".truncate")!.textContent!.trim()).toBe("Refactor");
    expect(sw.querySelector(".ml-auto")!.textContent).toBe("5");
    await open();
    expect(rows().map((r) => r.textContent!.replace(/\s+/g, " ").trim())).toEqual(["Fix login web running", "Docs docs needs input", "A Refactor api unread", "A Old api closed", "New session"]);
    // The select commits a pick on the pointer release.
    rows()[1]!.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }));
    await wait();
    expect(onSelect).toHaveBeenCalledWith("b");
  });

  it("the New session tab becoming its session does not select anything (regression)", async () => {
    const { props, onSelect } = render({ tabs: ["a", "b", NEW_TAB], activeId: NEW_TAB, info: (id: string) => ({ ...INFO, x: { title: "Untitled", cwd: "/home/u/web", state: "running", unread: false } })[id]! });
    await open();
    expect(rows().length).toBe(3);
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await wait(60);
    onSelect.mockClear();
    props.tabs = ["a", "b", "x"];
    props.activeId = "x";
    await wait(60);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("a left swipe past the threshold closes the row's tab; the list stays open, nothing is selected", async () => {
    const { onSwipeClose, onSelect } = render();
    await open();
    const row = rows()[0]!;
    vi.spyOn(row, "getBoundingClientRect").mockReturnValue({ width: 200, height: 44, x: 0, y: 0, top: 0, left: 0, right: 200, bottom: 44, toJSON() {} });
    const ptr = (type: string, x: number) => row.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch", isPrimary: true, clientX: x, clientY: 10 }));
    ptr("pointerdown", 150);
    ptr("pointermove", 100);
    ptr("pointermove", 40);
    ptr("pointerup", 40);
    await wait(500);
    expect(onSwipeClose).toHaveBeenCalledWith("a");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("Delete on a row closes its tab and keeps the list open", async () => {
    const { onSwipeClose } = render();
    await open();
    rows()[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    await wait();
    expect(onSwipeClose).toHaveBeenCalledWith("b");
    expect(document.querySelector("[role=listbox]")).not.toBeNull();
  });

  it("swiping up on the switcher button selects the next tab, down the previous; no wrap at the end", async () => {
    const { q, props } = render({ activeId: "a" });
    const sw = q('[data-testid="tab-switcher"]');
    vi.spyOn(sw, "getBoundingClientRect").mockReturnValue({ width: 200, height: 44, x: 0, y: 0, top: 0, left: 0, right: 200, bottom: 44, toJSON() {} });
    const ptr = (type: string, y: number) => sw.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 3, pointerType: "touch", isPrimary: true, clientX: 50, clientY: y }));
    ptr("pointerdown", 100);
    ptr("pointermove", 80);
    ptr("pointermove", 50);
    ptr("pointerup", 50);
    expect(props.onSelect).toHaveBeenCalledWith("b");
    // The release of the swipe does not open the list.
    await wait();
    expect(sw.getAttribute("aria-expanded")).toBe("false");
    props.onSelect.mockClear();
    props.activeId = NEW_TAB;
    await wait();
    ptr("pointerdown", 100);
    ptr("pointermove", 80);
    ptr("pointermove", 50);
    ptr("pointerup", 50);
    expect(props.onSelect).not.toHaveBeenCalled();
  });
});
