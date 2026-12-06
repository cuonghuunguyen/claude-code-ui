// @module-tag user-visible
// Ported from packages/web/src/dock-area.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import type { ComponentProps } from "svelte";
import { act, createRoot, settle, squash } from "@/lib/test-root.svelte.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import DockHeader from "./dock-area.svelte";
import DropStrip from "./dock-area-drop-strip.svelte";
import PaneSlot from "./dock-area-pane-slot.svelte";
import { DOCKED_DRAG_TYPE, PANE_DRAG_TYPE } from "./dock-area.ts";
import type { DockArea, PaneId } from "@web/layout.ts";

let el: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
});
afterEach(() => (act(() => root.unmount()), el.remove()));

const h = (area: DockArea, over: Partial<ComponentProps<typeof DockHeader>> = {}) => {
  const fns = { onSelect: vi.fn(), onMove: vi.fn(), onFlipSide: vi.fn(), onReset: vi.fn(), onDrag: vi.fn(), onDropAt: vi.fn() };
  const props = { area, panes: (area === "side" ? ["changes", "files", "graph"] : ["terminal"]) as PaneId[], active: (area === "side" ? "files" : "terminal") as PaneId, changes: 3, side: "right" as const, ...fns, ...over };
  return { fns, render: () => act(async () => root.render(DockHeader, { ...props })) };
};
const doc = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;

it("renders a labelled tablist with the active pane selected; click selects; the side menu moves the active pane, flips the side and resets", async () => {
  const { fns, render } = h("side");
  await render();
  expect(el.querySelector('[role="tablist"]')!.getAttribute("aria-label")).toBe("Side panel");
  const tabs = [...el.querySelectorAll<HTMLElement>('[role="tab"]')];
  expect(tabs.map((t) => squash(t.textContent))).toEqual(["changes3", "files", "graph"]);
  expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual(["false", "true", "false"]);
  tabs[0]!.click(); await settle();
  expect(fns.onSelect).toHaveBeenCalledWith("changes");
  doc("dock-menu-side").click(); await settle();
  expect(doc("dock-move").textContent).toBe("Move Files to bottom panel");
  expect(doc("dock-side-flip").textContent).toBe("Move side panel to left");
  doc("dock-move").click(); await settle();
  expect(fns.onMove).toHaveBeenCalledWith("files", "bottom");
  doc("dock-menu-side").click(); await settle();
  doc("dock-side-flip").click(); await settle();
  expect(fns.onFlipSide).toHaveBeenCalled();
  doc("dock-menu-side").click(); await settle();
  doc("dock-reset").click(); await settle();
  expect(fns.onReset).toHaveBeenCalled();
});

const fire = (target: Element, type: string, types: string[] = [PANE_DRAG_TYPE], data = new Map<string, string>()) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { dataTransfer: { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? "", types, dropEffect: "", effectAllowed: "" } });
  target.dispatchEvent(e);
  return e;
};

it("DropStrip names its area and takes the dropped pane", async () => {
  const onDrop = vi.fn();
  root.render(DropStrip, { area: "bottom", over: false, onOver: () => {}, onLeave: () => {}, onDrop: onDrop }); await settle();
  expect(el.textContent).toBe("Bottom panel");
  const data = new Map([[PANE_DRAG_TYPE, "files"]]);
  await fire(el.firstElementChild!, "drop", [PANE_DRAG_TYPE], data); await settle();
  expect(onDrop).toHaveBeenCalledWith("files");
});

it("a menu opened from the keyboard focuses its first item; a pointer-opened one does not", async () => {
  const { render } = h("side");
  await render();
  // click() has detail 0, like Enter or Space on the focused trigger.
  doc("dock-menu-side").click(); await settle();
  await (new Promise((r) => setTimeout(r, 50))); await settle();
  expect(document.activeElement).toBe(doc("dock-move"));
});

it.each([
  ["Shift+F10", { key: "F10", shiftKey: true }],
  ["the Menu key", { key: "ContextMenu" }],
])("%s on a focused pane tab opens its context menu with the first item focused, then Enter moves the pane", async (_n, key) => {
  const { fns, render } = h("side");
  await render();
  const tab = el.querySelector<HTMLElement>('[data-pane-tab="graph"]')!;
  tab.focus();
  // The browser's sequence: keydown, then a contextmenu event at the element (Chrome sends button 2, others 0).
  tab.dispatchEvent(new KeyboardEvent("keydown", { ...key, bubbles: true, cancelable: true })); await settle();
  tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 0, clientY: 0 })); await settle();
  await vi.waitFor(() => expect(document.activeElement).toBe(doc("pane-move")));
  doc("pane-move").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await settle();
  expect(fns.onMove).toHaveBeenCalledWith("graph", "bottom");
});

it("a right click on a pane tab does not take the focus into the menu", async () => {
  const { render } = h("side");
  await render();
  const tab = el.querySelector<HTMLElement>('[data-pane-tab="graph"]')!;
  tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 4, clientY: 4 })); await settle();
  await (new Promise((r) => setTimeout(r, 80))); await settle();
  expect(document.activeElement).not.toBe(doc("pane-move"));
});

it("a menu closed without a move does not send the focus to the tab of an earlier move", async () => {
  const { render } = h("side");
  await render();
  el.querySelector('[data-pane-tab="graph"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 4, clientY: 4 })); await settle();
  doc("pane-move").click(); await settle(); // a move: the ref now names graph
  const trigger = doc("dock-menu-side");
  trigger.focus();
  trigger.click(); await settle();
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settle();
  await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
});

it("GH-395 GH-396 the area menu offers Move Plan to main area only while Plan is the active pane, not with Changes active", async () => {
  const { fns, render } = h("side", { panes: ["changes", "plan"] as PaneId[], active: "plan" });
  await render();
  doc("dock-menu-side").click(); await settle();
  expect(doc("dock-move-main").textContent).toBe("Move Plan to main area");
  doc("dock-move-main").click(); await settle();
  expect(fns.onMove).toHaveBeenCalledWith("plan", "main");
  const changes = h("side", { panes: ["changes", "files"] as PaneId[], active: "changes" });
  await changes.render();
  doc("dock-menu-side").click(); await settle();
  expect(document.querySelectorAll('[data-testid="dock-move-main"]').length).toBe(0);
});

it("GH-395 GH-396 Plan, Files and Git graph tab menus offer Move to main area; the Changes tab menu does not", async () => {
  const { fns, render } = h("side", { panes: ["changes", "files", "graph", "plan"] as PaneId[] });
  await render();
  const open = (pane: string) => act(async () => void el.querySelector(`[data-pane-tab="${pane}"]`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 4, clientY: 4 })));
  const close = () => act(async () => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  await open("changes");
  expect(document.querySelectorAll('[data-testid="pane-move-main"]').length).toBe(0);
  await close();
  for (const p of ["files", "graph", "plan"]) {
    await open(p);
    expect(document.querySelectorAll('[data-testid="pane-move-main"]').length).toBe(1);
    expect(doc("pane-move-main").textContent).toBe("Move to main area");
    doc("pane-move-main").click(); await settle();
    expect(fns.onMove).toHaveBeenLastCalledWith(p, "main");
    await vi.waitFor(() => expect(document.querySelectorAll('[data-testid="pane-move-main"]').length).toBe(0));
  }
});

// GH-401: docked sessions are tabs after the pane tabs.
const sess = [
  { id: "s1", title: "First", cwd: "/p/a", unread: false, state: "running" as const },
  { id: "s2", title: "Second", cwd: "/p/b", unread: true },
  { id: "s3", title: "Third", cwd: "/p/c", unread: false, state: "needs_input" as const },
];
const sessionTabs = () => [...el.querySelectorAll<HTMLElement>('[data-docked-tab]')];

it("GH-401 sessions render a tab each after the pane tabs; the active one is selected; marks show; click selects", async () => {
  const onSelectSession = vi.fn();
  const { render } = h("side", { sessions: sess, activeSession: "s2", onSelectSession });
  await render();
  const tabs = [...el.querySelectorAll<HTMLElement>('[role="tab"]')];
  expect(tabs.map((t) => t.dataset.dockedTab ?? t.dataset.paneTab)).toEqual(["changes", "files", "graph", "s1", "s2", "s3"]);
  // The pane tab is not selected while a session tab is.
  expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual(["false", "false", "false", "false", "true", "false"]);
  expect(sessionTabs().map((t) => squash(t.textContent))).toEqual(["Firstrunning", "BSecondunread", "Thirdneedsinput"]);
  sessionTabs()[0]!.click(); await settle();
  expect(onSelectSession).toHaveBeenCalledWith("s1");
});

it("GH-401 the session tab menu moves it to the other panel or the main area, or closes it", async () => {
  const onSessionCommand = vi.fn();
  const { render } = h("side", { sessions: sess, activeSession: "s1", onSessionCommand });
  await render();
  const open = () => act(async () => void sessionTabs()[1]!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })));
  await open();
  expect(doc("docked-move").textContent).toBe("Move to bottom panel");
  doc("docked-move").click(); await settle();
  expect(onSessionCommand).toHaveBeenLastCalledWith("s2", "moveBottom");
  await open();
  doc("docked-move-main").click(); await settle();
  expect(onSessionCommand).toHaveBeenLastCalledWith("s2", "main");
  await open();
  doc("docked-close").click(); await settle();
  expect(onSessionCommand).toHaveBeenLastCalledWith("s2", "close");
});

it("GH-401 the bottom panel's session menu offers the side panel; without sessions the header is unchanged", async () => {
  const onSessionCommand = vi.fn();
  const b = h("bottom", { sessions: [sess[0]!], onSessionCommand });
  await b.render();
  sessionTabs()[0]!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 })); await settle();
  expect(doc("docked-move").textContent).toBe("Move to side panel");
  doc("docked-move").click(); await settle();
  expect(onSessionCommand).toHaveBeenCalledWith("s1", "moveSide");
  await h("bottom").render();
  expect(sessionTabs()).toHaveLength(0);
  expect([...el.querySelectorAll('[role="tab"]')].map((t) => squash(t.textContent))).toEqual(["terminal"]);
});

const TAB = "application/x-claude-ui-tab";

it("GH-402 a docked session tab is draggable, carries its id and reports the drag start and end", async () => {
  const onDragDocked = vi.fn();
  const { render } = h("side", { sessions: sess, activeSession: "s1", onDragDocked });
  await render();
  const data = new Map<string, string>();
  expect(sessionTabs()[0]!.getAttribute("draggable")).toBe("true");
  await fire(sessionTabs()[0]!, "dragstart", [], data); await settle();
  expect(data.get(DOCKED_DRAG_TYPE)).toBe("s1");
  expect(onDragDocked).toHaveBeenCalledWith("s1");
  await fire(sessionTabs()[0]!, "dragend", []); await settle();
  expect(onDragDocked).toHaveBeenLastCalledWith(undefined);
});

it("GH-402 `accepts` returning true fills the whole area (no insertion mark); \"before\" marks the tab", async () => {
  const { fns, render } = h("side", { accepts: (e: { dataTransfer: DataTransfer | null }) => !!e.dataTransfer?.types.includes(TAB) });
  await render();
  fire(el.querySelector('[data-pane-tab="changes"]')!, "dragover", [TAB]);
  expect(fns.onDropAt).toHaveBeenLastCalledWith({ area: "side", before: undefined });
  const marked = h("side", { accepts: () => "before" });
  await marked.render();
  fire(el.querySelector('[data-pane-tab="changes"]')!, "dragover", [TAB]);
  expect(marked.fns.onDropAt).toHaveBeenLastCalledWith({ area: "side", before: "changes" });
});

it("GH-402 a pane tab with `accepts` takes a strip tab drag: insertion bar, drop calls onDropTab with the tab it is before", async () => {
  const onDropTab = vi.fn();
  const { fns, render } = h("side", { accepts: (e) => (e.dataTransfer?.types.includes(TAB) ? "before" : false), onDropTab, dropAt: { area: "side", before: "graph" } });
  await render();
  expect(el.querySelector('[data-pane-tab="graph"]')!.hasAttribute("data-drop-before")).toBe(true);
  expect(el.querySelector('[data-pane-tab="files"]')!.hasAttribute("data-drop-before")).toBe(false);
  const over = fire(el.querySelector('[data-pane-tab="changes"]')!, "dragover", [TAB]);
  expect(over.defaultPrevented).toBe(true);
  expect(fns.onDropAt).toHaveBeenCalledWith({ area: "side", before: "changes" });
  await fire(el.querySelector('[data-pane-tab="changes"]')!, "drop", [TAB]); await settle();
  expect(onDropTab).toHaveBeenCalledWith(expect.anything(), "changes");
  expect(fns.onMove).not.toHaveBeenCalled();
});

it("GH-402 without `accepts` a strip tab drag stays ignored on pane tabs and on DropStrip", async () => {
  const { fns, render } = h("side");
  await render();
  expect(fire(el.querySelector('[data-pane-tab="changes"]')!, "dragover", [TAB]).defaultPrevented).toBe(false);
  expect(fns.onDropAt).not.toHaveBeenCalled();
  root.render(DropStrip, { area: "bottom", over: false, onOver: () => {}, onLeave: () => {}, onDrop: () => {} }); await settle();
  expect(fire(el.firstElementChild!, "dragover", [TAB]).defaultPrevented).toBe(false);
});

it("GH-402 DropStrip with `accepts` takes a strip tab drag", async () => {
  const onDropTab = vi.fn();
  const onOver = vi.fn();
  root.render(DropStrip, { area: "bottom", over: false, onOver: onOver, onLeave: () => {}, onDrop: () => {}, accepts: (e: { dataTransfer: DataTransfer | null }) => !!e.dataTransfer?.types.includes(TAB), onDropTab: onDropTab }); await settle();
  expect(fire(el.firstElementChild!, "dragover", [TAB]).defaultPrevented).toBe(true);
  expect(onOver).toHaveBeenCalled();
  await fire(el.firstElementChild!, "drop", [TAB]); await settle();
  expect(onDropTab).toHaveBeenCalled();
});

it("GH-512 a narrow side header puts the last panes into the more menu; the active pane stays a tab", { tags: ["regression"] }, async () => {
  const RO = globalThis.ResizeObserver;
  const ow = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
  const cw = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth");
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 60 });
  Object.defineProperty(Element.prototype, "clientWidth", { configurable: true, get: () => 200 });
  try {
    const { fns, render } = h("side", { panes: ["changes", "files", "graph", "plan", "artifacts"], active: "artifacts" });
    await render();
    expect([...el.querySelectorAll<HTMLElement>('[role="tab"]')].map((t) => t.dataset.paneTab)).toEqual(["changes", "artifacts"]);
    doc("pane-overflow").click(); await settle();
    expect([...document.querySelectorAll<HTMLElement>('[role="menuitem"][data-testid^="pane-"]')].map((i) => i.dataset.testid)).toEqual(["pane-files", "pane-graph", "pane-plan"]);
    doc("pane-graph").click(); await settle();
    expect(fns.onSelect).toHaveBeenCalledWith("graph");
  } finally {
    globalThis.ResizeObserver = RO;
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", ow!);
    Object.defineProperty(Element.prototype, "clientWidth", cw!);
  }
});
