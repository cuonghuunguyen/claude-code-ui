// @module-tag user-visible
import { afterEach, expect, it, vi } from "vitest";
import { type Component, flushSync, mount, unmount } from "svelte";
import type { ConnectionStatus } from "@web/client.ts";
import App from "../App.svelte";
import ConnectionBadge from "./connection-badge.svelte";
import PanelResizer from "./panel-resizer.svelte";
import SplitResizer from "./split-resizer.svelte";
import SidebarResizer from "./sidebar-resizer.svelte";
import TerminalResizer from "./terminal-resizer.svelte";
import ListResizer from "../git/changes-panel-list-resizer.svelte";

let cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.forEach((c) => c());
  cleanups = [];
  document.body.innerHTML = "";
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function render(C: Component<any>, props: Record<string, unknown>) {
  const target = document.body.appendChild(document.createElement("div"));
  const app = mount(C, { target, props } as never);
  flushSync();
  cleanups.push(() => void unmount(app));
  return target;
}
const pointer = (el: Element, type: string, clientX: number, clientY = 0) => el.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX, clientY }), { pointerId: 1 }));
// jsdom has no pointer capture: the element holds it from pointerdown on.
function capture(el: Element) {
  let held = false;
  Object.assign(el, { setPointerCapture: () => (held = true), hasPointerCapture: () => held });
}

it("dragging the side panel resizer sets the width from the window edge, within the limits", () => {
  const onResize = vi.fn();
  const el = render(PanelResizer, { width: 480, side: "right", onResize }).querySelector<HTMLElement>('[role="separator"]')!;
  capture(el);
  pointer(el, "pointermove", 700);
  expect(onResize).not.toHaveBeenCalled();
  pointer(el, "pointerdown", 700);
  pointer(el, "pointermove", window.innerWidth - 400);
  expect(onResize).toHaveBeenLastCalledWith(400);
  pointer(el, "pointermove", 50);
  expect(onResize).toHaveBeenLastCalledWith(window.innerWidth - 480);
  el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  expect(onResize).toHaveBeenLastCalledWith(512);
});

it("split resizer keys move the ratio and Enter resets it", () => {
  const onResize = vi.fn();
  const el = render(SplitResizer, { split: { dir: "row", ids: ["a", "b"], at: 0, ratio: 0.3 }, onResize }).querySelector<HTMLElement>('[data-testid="split-resizer"]')!;
  expect(el.getAttribute("aria-valuenow")).toBe("30");
  el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  expect(onResize).toHaveBeenLastCalledWith(0.5);
  el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
  expect(onResize).toHaveBeenCalledTimes(1);
});

it("every pane resizer shares the hover line look: no tinted strip, bar or border at rest", { tags: ["regression"] }, () => {
  const onResize = vi.fn();
  const handles = [
    render(SidebarResizer, { width: 300, onResize }),
    render(PanelResizer, { width: 480, side: "right", onResize }),
    render(PanelResizer, { width: 480, side: "left", onResize }),
    render(SplitResizer, { split: { dir: "row", ids: ["a", "b"], at: 0, ratio: 0.5 }, onResize }),
    render(SplitResizer, { split: { dir: "column", ids: ["a", "b"], at: 0, ratio: 0.5 }, onResize }),
    render(TerminalResizer, { height: 300, onResize }),
    render(ListResizer, { list: null, width: 240, onResize }),
  ].map((t) => t.querySelector<HTMLElement>('[role="separator"]')!);
  for (const el of handles) {
    expect(el.hasAttribute("data-resize-handle")).toBe(true);
    expect(el.className).not.toMatch(/(^|\s)(\S+:)*(bg-|border|rounded|outline)/);
  }
});

it.each<[ConnectionStatus, string]>([
  ["connected", "Connected"],
  ["reconnecting", "Reconnecting"],
  ["offline", "Offline"],
  ["unauthorized", "Not paired"],
])("connection badge shows %s", (status, text) => {
  const badge = render(ConnectionBadge, { status }).querySelector('[data-testid="connection-status"]')!;
  expect(badge.getAttribute("data-status")).toBe(status);
  expect(badge.textContent?.trim().toLowerCase()).toContain(text.toLowerCase().split(" ")[0]);
});

it("the app shell mounts without props and keeps the test ids", () => {
  const el = render(App, {});
  for (const id of ["titlebar", "sidebar", "work-area", "session-area", "side-panel", "toast-region", "attention-status", "connection-status"]) expect(el.querySelector(`[data-testid="${id}"]`), id).not.toBeNull();
});
