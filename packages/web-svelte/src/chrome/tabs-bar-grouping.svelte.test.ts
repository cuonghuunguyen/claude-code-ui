// @module-tag user-visible
// Ported from packages/web/src/tabs-bar-grouping.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// GH-135: the tab grouping setting in the tab strip (project / worktree / none).
import { WithContext, act, collapse, createRoot, h, settle as settleDom, squash } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import TabsBar from "./tabs-bar.svelte";
import GroupingTestHost from "./tabs-bar-grouping-test-host.svelte";
import { type TabInfo } from "./tabs-bar.ts";
import { setLabels } from "@web/labels.ts";
import { NEW_TAB } from "@web/tabs.ts";
import { SideLabel } from "@/lib/context.ts";

const INFO: Record<string, TabInfo> = {
  a: { title: "Fix login", cwd: "/home/u/web", state: "running", unread: false },
  b: { title: "Docs", cwd: "/home/u/docs", state: "needs_input", unread: true },
  c: { title: "Refactor", cwd: "/home/u/api", state: "idle", unread: true },
  d: { title: "Old", cwd: "/home/u/api", state: "closed", unread: false },
  [NEW_TAB]: { title: "New session", unread: false },
};
const W1: TabInfo = { title: "Registry", cwd: "/r/acme/.claude/worktrees/a", group: "/r/acme/.claude/worktrees/a", groupLabel: "a", groupSub: "acme · ACME-397-registry-adapt", groupColor: "/r/acme", state: "idle", unread: false };
const W2: TabInfo = { ...W1, title: "Adapter", cwd: "/r/acme/.claude/worktrees/b", group: "/r/acme/.claude/worktrees/b", groupLabel: "b", groupSub: "acme · ACME-400" };
const WINFO: Record<string, TabInfo> = { w1: W1, w2: W2, a: { ...INFO.a!, group: "/home/u/web" }, [NEW_TAB]: { title: "New session", unread: false } };

let root: ReturnType<typeof createRoot> | undefined;
beforeEach(() => localStorage.clear());
afterEach(() => setLabels(undefined));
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

it("by worktree: chips show the worktree name in the project color; details are in a tooltip, not a title", async () => {
  const el = await mount(h(TabsBar, { ...noop, tabs: ["w1", "w2", "a"], activeId: "a", info: (id: string) => WINFO[id]!, grouping: "worktree" }));
  const c = chips(el);
  expect(c.length).toBe(3);
  expect(c.map((x) => squash(x.textContent))).toEqual(["a1", "b1", "web1"].map((x) => squash(x as string)));
  expect(c[0]!.style.getPropertyValue("--av")).toBe(c[1]!.style.getPropertyValue("--av"));
  expect(c[0]!.getAttribute("aria-label")).toMatch(/^a \(acme · ACME-397-registry-adapt\), 1 tab/);
  expect(squash(document.getElementById(c[0]!.getAttribute("aria-describedby")!)?.textContent)).toBe(squash("/r/acme/.claude/worktrees/a"));
  for (const x of c) expect(x.hasAttribute("title")).toBe(false);
  // Keyboard focus opens the tooltip with "project · branch" and the path.
  c[0]!.focus(); await settleDom();
  await (new Promise((r) => setTimeout(r, 50))); await settleDom();
  const tip = document.querySelector('[data-slot="tooltip-content"]');
  expect(tip?.textContent).toContain("acme · ACME-397-registry-adapt");
  expect(tip?.textContent).toContain("/r/acme/.claude/worktrees/a");
});

it("by project: the chip tooltip shows the project name and path", async () => {
  const el = await mount(h(TabsBar, { ...noop, tabs: ["a", "b"], activeId: "a", info: (id: string) => ({ ...INFO[id]!, group: INFO[id]!.cwd }) }));
  const c = chip(el, "/home/u/docs");
  expect(c.hasAttribute("title")).toBe(false);
  expect(c.getAttribute("aria-label")).toMatch(/^docs, 1 tab/);
  expect(squash(document.getElementById(c.getAttribute("aria-describedby")!)?.textContent)).toBe(squash("/home/u/docs"));
  c.focus(); await settleDom();
  await (new Promise((r) => setTimeout(r, 50))); await settleDom();
  const tip = document.querySelector('[data-slot="tooltip-content"]');
  expect(tip?.textContent).toContain("docs");
  expect(tip?.textContent).toContain("/home/u/docs");
});

it("no grouping: no chips, every tab shows its avatar, and tabs move across projects", async () => {
  localStorage.setItem("claude-ui.tab-groups-collapsed", '["/home/u/api"]');
  const onMove = vi.fn();
  const el = await mount(h(TabsBar, { ...noop, onMove: onMove, tabs: ["a", "b", "c", "d"], activeId: "c", info: (id: string) => ({ ...INFO[id]!, group: "" }), grouping: "none" }));
  const tab = (id: string) => el.querySelector<HTMLElement>(`[data-tab-id="${id}"]`)!;
  expect(chips(el).length).toBe(0);
  expect(tab("c")).not.toBeNull();
  expect(tab("d")).not.toBeNull();
  expect(squash(tab("d").textContent)).toMatch(/^AOld/);
  tab("a").querySelector('[role="tab"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", altKey: true, shiftKey: true, bubbles: true })); await settleDom();
  expect(onMove).toHaveBeenCalledWith("a", "b");
  expect(tab("b").hasAttribute("data-first")).toBe(false);
});

it("switching the grouping regroups the open tabs at once and keeps every tab and the active one", async () => {
  const el = await mount(h(GroupingTestHost, { winfo: WINFO, handlers: noop }));
  const ids = () => [...el.querySelectorAll<HTMLElement>("[data-tab-id]")].map((t) => t.dataset.tabId);
  const check = () => {
    expect([...ids()].sort()).toEqual(["a", "w1", "w2"]);
    expect(el.querySelector('[data-tab-id="w2"] [role="tab"]')!.getAttribute("aria-selected")).toBe("true");
  };
  expect(ids()).toEqual(["w1", "w2", "a"]);
  expect(chips(el).map((c) => squash(c.textContent))).toEqual(["acme2", "web1"].map((x) => squash(x as string)));
  check();
  el.querySelector<HTMLElement>('[data-testid="flip"]')!.click(); await settleDom();
  expect(chips(el).length).toBe(3);
  check();
  el.querySelector<HTMLElement>('[data-testid="flip"]')!.click(); await settleDom();
  expect(chips(el).length).toBe(0);
  check();
});

it("collapsed state follows the grouping mode", async () => {
  const Host = ({ grouping }: { grouping: "project" | "worktree" }) => (
    h(TabsBar, { ...noop, tabs: ["w1", "w2", "a"], activeId: "a", grouping: grouping, info: (id: string) => (grouping === "project" && id !== "a" ? { ...WINFO[id]!, group: "/r/acme", groupSub: undefined } : WINFO[id]!) })
  );
  const el = await mount(Host({ grouping: "project" }));
  const show = (g: "project" | "worktree") => act(async () => root!.render(Host({ grouping: g })));
  const expanded = () => chips(el).map((c) => c.getAttribute("aria-expanded"));
  chip(el, "/r/acme").click(); await settleDom();
  expect(expanded()).toEqual(["false", "true"]);
  await show("worktree");
  expect(expanded()).toEqual(["true", "true", "true"]);
  await show("project");
  expect(expanded()).toEqual(["false", "true"]);
  expect(localStorage.getItem("claude-ui.tab-groups-collapsed.worktree")).toBeNull();
});

// GH-277: close one session from the group chip menu (compact dropdown and chip context menu).
const TI = (title: string, cwd: string): TabInfo => ({ title, cwd, group: cwd, state: "idle", unread: false });
const INFO2: Record<string, TabInfo> = { [NEW_TAB]: { title: "New session", unread: false }, a1: TI("First", "/p/alpha"), a2: TI("Second", "/p/alpha"), a3: TI("Third", "/p/alpha"), b1: TI("Other", "/p/beta") };
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const closers = () => [...document.querySelectorAll<HTMLElement>("[data-menu-close]")];
const menu = () => document.querySelector('[data-testid="tab-group-menu"]');
const keydown = (el: Element, k: string) => act(async () => void el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })));
const A = "/p/alpha";
function CloseHost({ onClose = () => {}, onSelect = () => {}, onCloseGroup = () => {} }: { onClose?: (id: string) => void; onSelect?: (id: string) => void; onCloseGroup?: (k: string, ids: string[]) => void }) {
  let tabs = $state(["a1", "a2", "a3", "b1"]); const setTabs = (next: any | ((prev: any) => any)) => (tabs = typeof next === "function" ? (next as (prev: any) => any)(tabs) : next);
  return h(TabsBar, { ...noop, compact: true, get tabs() { return tabs; }, activeId: "b1", info: (id: string) => INFO2[id]!, onSelect: onSelect, onCloseGroup: onCloseGroup, get onClose() { return (id: string) => { onClose(id); setTabs((t: any) => t.filter((x: string) => x !== id)); }; } });
}

it("GH-277 compact: each group menu row has a visible close item labelled Close <title>", { tags: ["regression"] }, async () => {
  const el = await mount(h(TabsBar, { ...noop, compact: true, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO2[id]! }));
  chip(el, A).click(); await settleDom();
  await settle();
  expect(closers().map((c) => c.getAttribute("aria-label"))).toEqual(["Close First", "Close Second"]);
  for (const c of closers()) {
    expect(c.getAttribute("role")).toBe("menuitem");
    expect(c.querySelector("svg")).not.toBeNull();
    expect(c.hasAttribute("hidden")).toBe(false);
    expect(c.getAttribute("aria-hidden")).toBeNull();
    expect(c.className).toContain("pointer-coarse:w-11");
    expect(c.className).toContain("pointer-coarse:h-11");
  }
});

it("GH-277 compact: clicking a row's close item calls onClose with that id only, not Close group, and keeps the menu open", { tags: ["regression"] }, async () => {
  const onClose = vi.fn();
  const onSelect = vi.fn();
  const onCloseGroup = vi.fn();
  const el = await mount(h(TabsBar, { ...noop, compact: true, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO2[id]!, onClose: onClose, onSelect: onSelect, onCloseGroup: onCloseGroup }));
  chip(el, A).click(); await settleDom();
  await settle();
  closers()[1]!.click(); await settleDom();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledWith("a2");
  expect(onSelect).not.toHaveBeenCalled();
  expect(onCloseGroup).not.toHaveBeenCalled();
  expect(menu()).not.toBeNull();
});

it("GH-277 compact: closing one row updates the menu and the chip count drops by one", { tags: ["regression"] }, async () => {
  const el = await mount(CloseHost({}));
  expect(squash(chip(el, A).textContent)).toMatch(/3$/);
  chip(el, A).click(); await settleDom();
  await settle();
  closers()[0]!.click(); await settleDom();
  await settle();
  expect(menu()).not.toBeNull();
  expect([...document.querySelectorAll<HTMLElement>("[data-menu-tab]")].map((n) => n.dataset.menuTab)).toEqual(["a2", "a3"]);
  expect(squash(chip(el, A).textContent)).toMatch(/2$/);
  expect(chip(el, A).getAttribute("aria-label")).toMatch(/, 2 tabs/);
});

it("GH-277 compact, keyboard: ArrowDown reaches the close item, Enter closes that tab, focus moves to the next row's close item", { tags: ["regression"] }, async () => {
  const el = await mount(CloseHost({}));
  chip(el, A).focus(); await settleDom();
  await keydown(chip(el, A), "ArrowDown");
  await settle();
  expect((document.activeElement as HTMLElement).dataset.menuTab).toBe("a1");
  await keydown(document.activeElement!, "ArrowDown");
  expect(document.activeElement).toBe(closers()[0]);
  await keydown(document.activeElement!, "Enter");
  await settle();
  expect([...document.querySelectorAll<HTMLElement>("[data-menu-tab]")].map((n) => n.dataset.menuTab)).toEqual(["a2", "a3"]);
  expect((document.activeElement as HTMLElement).dataset.menuClose).toBe("a2");
  // Navigation continues from the refocused item.
  await keydown(document.activeElement!, "ArrowDown");
  expect((document.activeElement as HTMLElement).dataset.menuTab).toBe("a3");
  await keydown(document.activeElement!, "ArrowUp");
  expect((document.activeElement as HTMLElement).dataset.menuClose).toBe("a2");
  // Space closes too.
  await keydown(document.activeElement!, " ");
  await settle();
  expect([...document.querySelectorAll<HTMLElement>("[data-menu-tab]")].map((n) => n.dataset.menuTab)).toEqual(["a3"]);
  expect(document.activeElement).not.toBe(document.body);
});

it("GH-277 compact: closing the last tab of a group with its close item leaves focus on a control", { tags: ["regression"] }, async () => {
  function Host() {
    let tabs = $state(["a1", "b1"]); const setTabs = (next: any | ((prev: any) => any)) => (tabs = typeof next === "function" ? (next as (prev: any) => any)(tabs) : next);
    return h(TabsBar, { ...noop, compact: true, get tabs() { return tabs; }, get activeId() { return tabs[tabs.length - 1]; }, get onClose() { return (id: string) => setTabs((t: any) => t.filter((x: string) => x !== id)); }, info: (id: string) => INFO2[id]! });
  }
  const el = await mount(Host());
  chip(el, A).click(); await settleDom();
  await settle();
  closers()[0]!.click(); await settleDom();
  await settle();
  expect(chip(el, A)).toBeNull();
  expect(document.activeElement).not.toBe(document.body);
});

it("GH-277 not compact: the chip context menu lists the group's tabs with close items; closing one keeps the menu open", { tags: ["regression"] }, async () => {
  const onClose = vi.fn();
  const onSelect = vi.fn();
  const el = await mount(h(TabsBar, { ...noop, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO2[id]!, onClose: onClose, onSelect: onSelect }));
  const ctx = () => act(async () => void chip(el, A).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })));
  await ctx();
  await settle();
  expect(closers().map((c) => c.getAttribute("aria-label"))).toEqual(["Close First", "Close Second"]);
  document.querySelector<HTMLElement>('[data-menu-tab="a1"]')!.click(); await settleDom();
  expect(onSelect).toHaveBeenCalledWith("a1");
  await ctx();
  await settle();
  closers()[0]!.click(); await settleDom();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledWith("a1");
  expect(menu()).not.toBeNull();
});

it("GH-277 not compact: a collapsed group's context menu still lists its tabs", { tags: ["regression"] }, async () => {
  const el = await mount(h(TabsBar, { ...noop, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO2[id]! }));
  chip(el, A).click(); await settleDom();
  chip(el, A).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
  await settle();
  expect(closers().length).toBe(2);
});

// GH-359: Close other groups in the chip menus.
it("GH-359 not compact: the chip context menu has Close other groups before Close group and calls onCloseOtherGroups(key)", async () => {
  const onCloseOtherGroups = vi.fn();
  const el = await mount(h(TabsBar, { ...noop, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO2[id]!, onCloseOtherGroups: onCloseOtherGroups }));
  chip(el, A).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
  await settle();
  const labels = [...document.querySelectorAll('[data-testid="tab-group-menu"] [role="menuitem"]')].map((i) => i.textContent);
  expect(labels.slice(-2)).toEqual(["Close other groups", "Close group"]);
  document.querySelector<HTMLElement>('[data-testid="tab-group-close-others"]')!.click(); await settleDom();
  expect(onCloseOtherGroups).toHaveBeenCalledWith(A);
});

it("GH-359 Shift+F10 on a focused chip opens its context menu", async () => {
  const el = await mount(h(TabsBar, { ...noop, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO2[id]! }));
  chip(el, A).focus();
  chip(el, A).dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "F10", shiftKey: true })); await settleDom();
  await settle();
  expect(menu()).not.toBeNull();
});

// GH-378: Clean up group in the chip menus.
const cleanupFor = (count: number) => ({ cleanupMenu: vi.fn((scope?: string[]) => ({ items: [{ rule: "idle" as const, label: "Close idle tabs", count: scope ? count : 99 }], kept: { count: 0, text: "" } })), onCleanup: vi.fn() });

it("GH-378 not compact: the chip context menu has Clean up group before Close other groups and calls onCleanup('idle', group ids)", async () => {
  const c = cleanupFor(2);
  const el = await mount(h(TabsBar, { ...noop, tabs: ["a1", "a2", "b1"], activeId: "b1", info: (id: string) => INFO2[id]!, onCloseOtherGroups: () => {}, ...c }));
  chip(el, A).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settleDom();
  await settle();
  const labels = [...document.querySelectorAll('[data-testid="tab-group-menu"] [role="menuitem"]')].map((i) => collapse(i.textContent));
  expect(labels.slice(-3)).toEqual(["Clean up group 2", "Close other groups", "Close group"]);
  document.querySelector<HTMLElement>('[data-testid="tab-group-cleanup"]')!.click(); await settleDom();
  expect(c.onCleanup).toHaveBeenCalledWith("idle", ["a1", "a2"]);
});

const chevron = (c: HTMLElement) => c.querySelector("svg.lucide-chevron-down");

it("a chip shows the project icon instead of the chevron when the project has one; without one it keeps the chevron", async () => {
  setLabels({ projects: { "/home/u/docs": { icon: "📚" } }, sides: {} });
  const el = await mount(h(TabsBar, { ...noop, tabs: ["a", "b"], activeId: "a", info: (id: string) => ({ ...INFO[id]!, group: INFO[id]!.cwd }) }));
  const withIcon = chip(el, "/home/u/docs");
  expect(squash(withIcon.querySelector('[data-icon="project"]')?.textContent)).toBe(squash("📚"));
  expect(chevron(withIcon)).toBeNull();
  const plain = chip(el, "/home/u/web");
  expect(plain.querySelector('[data-icon="project"]')).toBeNull();
  expect(chevron(plain)).not.toBeNull();
});

it("by worktree: the chip shows the icon of the project in groupColor", async () => {
  setLabels({ projects: { "/r/acme": { icon: "🚀" } }, sides: {} });
  const el = await mount(h(TabsBar, { ...noop, tabs: ["w1", "w2", "a"], activeId: "a", info: (id: string) => WINFO[id]!, grouping: "worktree" }));
  for (const c of chips(el).slice(0, 2)) {
    expect(squash(c.querySelector('[data-icon="project"]')?.textContent)).toBe(squash("🚀"));
    expect(chevron(c)).toBeNull();
  }
  expect(chevron(chips(el)[2]!)).not.toBeNull();
});

it("a merged project across Sides (GH-1051): one chip with the summed count; every tab and popover item shows its Side badge in place of the avatar, the engine stays in the tooltip", async () => {
  const side = (cwd: string) => (cwd.startsWith("/srv") ? { label: "SSH box", short: "SSH" } : { label: "This machine", short: "Local" });
  const key = "repo:github.com/o/acme";
  const T = (title: string, cwd: string): TabInfo => ({ title, cwd, group: key, groupLabel: "acme", groupColor: "/r/acme", groupSides: true, engine: "opencode", state: "idle", unread: false });
  const merged: Record<string, TabInfo> = { x: T("Local one", "/r/acme"), y: T("Remote one", "/srv/acme-code"), z: T("Remote two", "/srv/acme-code") };
  const el = await mount(
    h(WithContext, { setup: () => SideLabel.set(side), child: h(TabsBar, { ...noop, tabs: ["x", "y", "z"], activeId: "x", info: (id: string) => ({ ...merged[id]!, ...(id === "x" && { group: key }) }), compact: true }) }),
  );
  const c = chips(el);
  expect(c.length).toBe(1);
  expect(squash(c[0]!.textContent)).toBe(squash("acme3"));
  c[0]!.click(); await settleDom();
  const items = [...document.querySelectorAll<HTMLElement>("[data-menu-tab]")];
  expect(items.map((i) => collapse(i.querySelector('[data-testid="side-badge"]')?.textContent))).toEqual(["Local", "SSH", "SSH"]);
  expect(items[1]!.title).toBe("Remote one\nSSH box\nOpenCode\n/srv/acme-code");
  const head = document.querySelector('[data-testid="tab-group-menu"]')!;
  expect(head.textContent).toContain("acme");
  expect(head.textContent).not.toContain("/r/acme");
});

it("GH-1179 compact: a Side without an icon keeps its full text badge in the chip menu row; the lead grows instead of clipping it on the left", { tags: ["regression"] }, async () => {
  const side = () => ({ label: "remote-host1", short: "remote-host1" });
  const key = "repo:github.com/o/acme";
  const T = (title: string): TabInfo => ({ title, cwd: "/srv/acme", group: key, groupLabel: "acme", groupColor: "/r/acme", groupSides: true, state: "idle", unread: false });
  const el = await mount(h(WithContext, { setup: () => SideLabel.set(side), child: h(TabsBar, { ...noop, tabs: ["x"], activeId: "x", info: () => T("A very long session title that has to truncate with an ellipsis"), compact: true }) }));
  chips(el)[0]!.click(); await settleDom();
  const item = document.querySelector<HTMLElement>("[data-menu-tab]")!;
  expect(collapse(item.querySelector('[data-testid="side-badge"]')?.textContent)).toBe("remote-host1");
  const lead = item.querySelector('[data-testid="side-badge"]')!.parentElement!.parentElement!;
  expect(lead.classList.contains("min-w-9")).toBe(true);
  expect(lead.classList.contains("w-9")).toBe(false);
});

it("a merged project across Sides (GH-1051): strip tabs show the Side badge, not the avatar, and name Side and Engine; a running tab keeps its status icon", async () => {
  const side = (cwd: string) => (cwd.startsWith("/srv") ? { label: "SSH box", short: "SSH" } : { label: "This machine", short: "Local" });
  const T = (title: string, cwd: string, groupSides: boolean, state: TabInfo["state"] = "idle"): TabInfo => ({ title, cwd, group: "repo:o/acme", groupLabel: "acme", groupSides, engine: "claude", state, unread: false });
  const merged: Record<string, TabInfo> = { x: T("Local one", "/r/acme", true), y: T("Remote one", "/srv/acme-code", true, "running"), w: { ...T("Plain", "/p/web", false), group: "/p/web", groupLabel: "web" } };
  const el = await mount(
    h(WithContext, { setup: () => SideLabel.set(side), child: h(TabsBar, { ...noop, tabs: ["x", "y", "w"], activeId: "x", info: (id: string) => merged[id] ?? { title: "New session", unread: false } }) }),
  );
  const tab = (id: string) => el.querySelector<HTMLElement>(`[data-tab-id="${id}"]`)!;
  expect(squash(tab("x").querySelector('[data-testid="side-badge"]')?.textContent)).toBe(squash("Local"));
  expect(squash(tab("x").textContent)).toBe(squash("LocalLocal one"));
  expect(tab("x").querySelector('[role="tab"]')!.getAttribute("aria-label")).toBe("Local one, This machine, Claude");
  expect(tab("x").title).toContain("Claude");
  expect(squash(tab("y").querySelector('[data-testid="side-badge"]')?.textContent)).toBe(squash("SSH"));
  expect(tab("y").querySelector("svg.animate-spin")).not.toBeNull();
  // A single-Side group is unchanged: the avatar, no badge, no engine in the label.
  expect(tab("w").querySelector('[data-testid="side-badge"]')).toBeNull();
  expect(squash(tab("w").textContent)).toMatch(/^WPlain/);
});
