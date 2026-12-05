// @module-tag user-visible
import type { DockArea, PaneId } from "@web/layout.ts";
import { flushSync, mount, tick, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DOCKED_DRAG_TYPE, PANE_DRAG_TYPE } from "./dock-area.ts";
import DockHeader from "./dock-area.svelte";
import DropStrip from "./dock-area-drop-strip.svelte";
import SlotsHost from "./dock-area-slots-host.svelte";

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

type Props = Record<string, unknown>;
const header = (area: DockArea, over: Props = {}) => {
  const fns = { onSelect: vi.fn(), onMove: vi.fn(), onFlipSide: vi.fn(), onReset: vi.fn(), onDrag: vi.fn(), onDropAt: vi.fn() };
  const props = { area, panes: (area === "side" ? ["changes", "files", "graph"] : ["terminal"]) as PaneId[], active: (area === "side" ? "files" : "terminal") as PaneId, changes: 3, side: "right" as const, ...fns, ...over };
  app = mount(DockHeader, { target: document.body, props: props as never });
  flushSync();
  return fns;
};
const doc = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
const tabEl = (pane: string) => document.querySelector<HTMLElement>(`[data-pane-tab="${pane}"]`)!;
const settle = async () => (await tick(), await new Promise((r) => setTimeout(r, 30)), flushSync());
// bits-ui opens a menu on pointerdown (left button), a context menu on contextmenu.
const openMenu = async (trigger: HTMLElement) => {
  trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }));
  await settle();
};
const openContext = async (target: Element) => {
  target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 4, clientY: 4 }));
  await settle();
};
const choose = async (id: string) => (doc(id).click(), await settle());

const fire = (target: Element, type: string, types: string[] = [PANE_DRAG_TYPE], data = new Map<string, string>()) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { dataTransfer: { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? "", types, dropEffect: "", effectAllowed: "" } });
  target.dispatchEvent(e);
  flushSync();
  return e;
};

describe("DockHeader", () => {
  it("renders a labelled tablist with the active pane selected; click selects", () => {
    const fns = header("side");
    expect(document.querySelector('[role="tablist"]')!.getAttribute("aria-label")).toBe("Side panel");
    const tabs = [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
    expect(tabs.map((t) => t.textContent!.replace(/\s+/g, ""))).toEqual(["changes3", "files", "graph"]);
    expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual(["false", "true", "false"]);
    tabs[0]!.click();
    expect(fns.onSelect).toHaveBeenCalledWith("changes");
  });

  it("the side menu moves the active pane, flips the side and resets", async () => {
    const fns = header("side");
    await openMenu(doc("dock-menu-side"));
    expect(doc("dock-move").textContent!.trim()).toBe("Move Files to bottom panel");
    expect(doc("dock-side-flip").textContent!.trim()).toBe("Move side panel to left");
    await choose("dock-move");
    expect(fns.onMove).toHaveBeenCalledWith("files", "bottom");
    await openMenu(doc("dock-menu-side"));
    await choose("dock-side-flip");
    expect(fns.onFlipSide).toHaveBeenCalled();
    await openMenu(doc("dock-menu-side"));
    await choose("dock-reset");
    expect(fns.onReset).toHaveBeenCalled();
  });

  it("the bottom menu has no side flip and moves its pane to the side panel", async () => {
    const fns = header("bottom");
    await openMenu(doc("dock-menu-bottom"));
    expect(doc("dock-side-flip")).toBeNull();
    expect(doc("dock-move").textContent!.trim()).toBe("Move Terminal to side panel");
    await choose("dock-move");
    expect(fns.onMove).toHaveBeenCalledWith("terminal", "side");
  });

  it("a tab's context menu moves that pane", async () => {
    const fns = header("side");
    await openContext(tabEl("graph"));
    expect(doc("pane-move").textContent!.trim()).toBe("Move to bottom panel");
    await choose("pane-move");
    expect(fns.onMove).toHaveBeenCalledWith("graph", "bottom");
  });

  it("the area menu offers Move to main area only for a pane that can go there, not for Changes", async () => {
    const fns = header("side", { panes: ["changes", "plan"], active: "plan" });
    await openMenu(doc("dock-menu-side"));
    expect(doc("dock-move-main").textContent!.trim()).toBe("Move Plan to main area");
    await choose("dock-move-main");
    expect(fns.onMove).toHaveBeenCalledWith("plan", "main");
    unmount(app!);
    document.body.innerHTML = "";
    header("side", { panes: ["changes", "files"], active: "changes" });
    await openMenu(doc("dock-menu-side"));
    expect(doc("dock-move-main")).toBeNull();
  });

  it("dragging a tab carries the pane; dropping on another tab inserts before it; dragend clears", () => {
    const fns = header("side");
    const data = new Map<string, string>();
    fire(tabEl("files"), "dragstart", [], data);
    expect(data.get(PANE_DRAG_TYPE)).toBe("files");
    expect(fns.onDrag).toHaveBeenCalledWith("files");
    expect(fire(tabEl("changes"), "dragover").defaultPrevented).toBe(true);
    expect(fns.onDropAt).toHaveBeenCalledWith({ area: "side", before: "changes" });
    fire(tabEl("changes"), "drop", [PANE_DRAG_TYPE], data);
    expect(fns.onMove).toHaveBeenCalledWith("files", "side", "changes");
    fire(tabEl("files"), "dragend");
    expect(fns.onDrag).toHaveBeenLastCalledWith(undefined);
  });

  describe("docked sessions", () => {
    const sess = [
      { id: "s1", title: "First", cwd: "/p/a", unread: false, state: "running" as const },
      { id: "s2", title: "Second", cwd: "/p/b", unread: true },
      { id: "s3", title: "Third", cwd: "/p/c", unread: false, state: "needs_input" as const },
    ];
    const sessionTabs = () => [...document.querySelectorAll<HTMLElement>("[data-docked-tab]")];

    it("render a tab each after the pane tabs; the active one is selected; marks show; click selects", () => {
      const onSelectSession = vi.fn();
      header("side", { sessions: sess, activeSession: "s2", onSelectSession });
      const tabs = [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
      expect(tabs.map((t) => t.dataset.dockedTab ?? t.dataset.paneTab)).toEqual(["changes", "files", "graph", "s1", "s2", "s3"]);
      // The pane tab is not selected while a session tab is.
      expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual(["false", "false", "false", "false", "true", "false"]);
      expect(sessionTabs().map((t) => t.querySelector(".sr-only")?.textContent)).toEqual(["running", "unread", "needs input"]);
      sessionTabs()[0]!.click();
      expect(onSelectSession).toHaveBeenCalledWith("s1");
    });

    it("the tab menu moves it to the other panel or the main area, or closes it", async () => {
      const onSessionCommand = vi.fn();
      header("side", { sessions: sess, activeSession: "s1", onSessionCommand });
      await openContext(sessionTabs()[1]!);
      expect(doc("docked-move").textContent!.trim()).toBe("Move to bottom panel");
      await choose("docked-move");
      expect(onSessionCommand).toHaveBeenLastCalledWith("s2", "moveBottom");
      await openContext(sessionTabs()[1]!);
      await choose("docked-move-main");
      expect(onSessionCommand).toHaveBeenLastCalledWith("s2", "main");
      await openContext(sessionTabs()[1]!);
      await choose("docked-close");
      expect(onSessionCommand).toHaveBeenLastCalledWith("s2", "close");
    });

    it("a docked session tab is draggable, carries its id and reports the drag start and end", () => {
      const onDragDocked = vi.fn();
      header("side", { sessions: sess, activeSession: "s1", onDragDocked });
      const data = new Map<string, string>();
      expect(sessionTabs()[0]!.getAttribute("draggable")).toBe("true");
      fire(sessionTabs()[0]!, "dragstart", [], data);
      expect(data.get(DOCKED_DRAG_TYPE)).toBe("s1");
      expect(onDragDocked).toHaveBeenCalledWith("s1");
      fire(sessionTabs()[0]!, "dragend", []);
      expect(onDragDocked).toHaveBeenLastCalledWith(undefined);
    });
  });

  describe("drags of other kinds (accepts)", () => {
    const TAB = "application/x-claude-ui-tab";

    it("a pane tab with `accepts` takes a strip tab drag: insertion bar, drop calls onDropTab with the tab it is before", () => {
      const onDropTab = vi.fn();
      const fns = header("side", { accepts: (e: { dataTransfer: DataTransfer | null }) => (e.dataTransfer?.types.includes(TAB) ? "before" : false), onDropTab, dropAt: { area: "side", before: "graph" } });
      expect(tabEl("graph").hasAttribute("data-drop-before")).toBe(true);
      expect(tabEl("files").hasAttribute("data-drop-before")).toBe(false);
      expect(fire(tabEl("changes"), "dragover", [TAB]).defaultPrevented).toBe(true);
      expect(fns.onDropAt).toHaveBeenCalledWith({ area: "side", before: "changes" });
      fire(tabEl("changes"), "drop", [TAB]);
      expect(onDropTab).toHaveBeenCalledWith(expect.anything(), "changes");
      expect(fns.onMove).not.toHaveBeenCalled();
    });

    it("`accepts` returning true fills the whole area (no insertion mark)", () => {
      const fns = header("side", { accepts: (e: { dataTransfer: DataTransfer | null }) => !!e.dataTransfer?.types.includes(TAB) });
      fire(tabEl("changes"), "dragover", [TAB]);
      expect(fns.onDropAt).toHaveBeenLastCalledWith({ area: "side", before: undefined });
    });

    it("without `accepts` a strip tab drag stays ignored on pane tabs", () => {
      const fns = header("side");
      expect(fire(tabEl("changes"), "dragover", [TAB]).defaultPrevented).toBe(false);
      expect(fns.onDropAt).not.toHaveBeenCalled();
    });
  });
});

describe("DropStrip", () => {
  const mountStrip = (over: Props = {}) => {
    const fns = { onOver: vi.fn(), onLeave: vi.fn(), onDrop: vi.fn(), onDropTab: vi.fn() };
    app = mount(DropStrip, { target: document.body, props: { area: "bottom" as DockArea, over: false, ...fns, ...over } as never });
    flushSync();
    return { fns, strip: document.body.firstElementChild! };
  };
  const TAB = "application/x-claude-ui-tab";

  it("names its area and takes the dropped pane", () => {
    const { fns, strip } = mountStrip();
    expect(strip.textContent!.trim()).toBe("Bottom panel");
    fire(strip, "drop", [PANE_DRAG_TYPE], new Map([[PANE_DRAG_TYPE, "files"]]));
    expect(fns.onDrop).toHaveBeenCalledWith("files");
  });

  it("ignores a strip tab drag without `accepts`, takes it with `accepts`", () => {
    const plain = mountStrip();
    expect(fire(plain.strip, "dragover", [TAB]).defaultPrevented).toBe(false);
    unmount(app!);
    document.body.innerHTML = "";
    const { fns, strip } = mountStrip({ accepts: (e: { dataTransfer: DataTransfer | null }) => !!e.dataTransfer?.types.includes(TAB) });
    expect(fire(strip, "dragover", [TAB]).defaultPrevented).toBe(true);
    expect(fns.onOver).toHaveBeenCalled();
    fire(strip, "drop", [TAB]);
    expect(fns.onDropTab).toHaveBeenCalled();
  });
});

describe("PaneSlot", () => {
  it("a pane host moves between slots without remounting its content", () => {
    let files!: HTMLElement;
    const props = $state<{ slot: 0 | 1; onHosts: (h: Record<string, HTMLElement>) => void }>({ slot: 0, onHosts: (h) => (files = h.files!) });
    app = mount(SlotsHost, { target: document.body, props: props as never });
    flushSync();
    const content = files.appendChild(document.createElement("span"));
    expect(document.querySelector('[data-testid="a"]')!.contains(content)).toBe(true);
    props.slot = 1;
    flushSync();
    expect(document.querySelector('[data-testid="b"]')!.contains(content)).toBe(true);
    expect(files.firstElementChild).toBe(content);
  });
});
