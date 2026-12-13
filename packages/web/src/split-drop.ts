// Drag a tab onto the session area (GH-356, docs/spec.md "Split view"): an overlay shows what the drop does; native capture listeners, because xterm and previews inside the area swallow React's drag events (same reason as `useAreaDrop`).
import { TAB_DRAG_TYPE, draggedTab } from "./tab-status.ts";
import { DOCKED_DRAG_TYPE, PANE_DRAG_TYPE } from "./dock-drag.ts";
import { isPaneId, type PaneId } from "./layout.ts";
import type { Drag } from "./pane-drop.ts";
import { type DropZone, type SplitRefusal, dropZone } from "./split.ts";

/** Overlay rectangle in px relative to the area. */
export type DropState = { zone: DropZone; box: { left: number; top: number; width: number; height: number }; /** Index of the split under the pointer (centre zone), -1 when none. */ over: number; /** Why a drop here does nothing (the overlay shows it). */ refused?: SplitRefusal };

const rel = (r: DOMRect, a: DOMRect) => ({ left: r.left - a.left, top: r.top - a.top, width: r.width, height: r.height });

/** Where a tab dropped at (x, y) lands in `area`, and the rectangle the overlay shows. */
export function dropTarget(area: HTMLElement, x: number, y: number): DropState {
  const a = area.getBoundingClientRect();
  const zone = dropZone(a, x, y);
  // Screen order (the `order` style), the order of `Split.ids`.
  const splits = [...area.querySelectorAll<HTMLElement>('[data-testid="split"]')].sort((x, y) => +x.style.order - +y.style.order);
  const over = zone === "center" ? splits.findIndex((s) => { const r = s.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; }) : -1;
  const full = { left: 0, top: 0, width: a.width, height: a.height };
  const box =
    zone === "left" ? { ...full, width: a.width / 2 }
    : zone === "right" ? { ...full, left: a.width / 2, width: a.width / 2 }
    : zone === "top" ? { ...full, height: a.height / 2 }
    : zone === "bottom" ? { ...full, top: a.height / 2, height: a.height / 2 }
    : over >= 0 ? rel(splits[over]!.getBoundingClientRect(), a)
    : full;
  return { zone, box, over };
}

/** The drag an event carries, by its type: a strip tab, a dock pane tab or a docked session tab (`read`: the data, only readable in a drop). */
export const dragOf = (e: DragEvent, known: Drag | undefined, read: boolean): Drag | undefined => {
  const t = e.dataTransfer;
  if (!t) return undefined;
  const get = (type: string) => (read ? t.getData(type) : "");
  if (t.types.includes(TAB_DRAG_TYPE)) return { tab: (read ? get(TAB_DRAG_TYPE) : draggedTab() || t.getData(TAB_DRAG_TYPE)) || "" };
  if (t.types.includes(PANE_DRAG_TYPE)) {
    const p = read ? get(PANE_DRAG_TYPE) : known && "pane" in known ? known.pane : "";
    return isPaneId(p) ? { pane: p } : undefined;
  }
  if (t.types.includes(DOCKED_DRAG_TYPE)) return { docked: read ? get(DOCKED_DRAG_TYPE) : known && "docked" in known ? known.docked : "" };
  return undefined;
};
export const idOf = (d: Drag) => ("tab" in d ? d.tab : "pane" in d ? d.pane : d.docked);
