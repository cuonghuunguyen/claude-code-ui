// Replaces useSplitDrop (split-drop-react.ts). `attach` is a Svelte attachment: `<div {@attach drop.attach}>`.
import { TAB_DRAG_TYPE } from "@web/tab-status.ts";
import { DOCKED_DRAG_TYPE, PANE_DRAG_TYPE } from "@web/dock-drag.ts";
import type { Drag } from "@web/pane-drop.ts";
import type { SplitRefusal } from "@web/split.ts";
import { dragOf, dropTarget, idOf, type DropState } from "@web/split-drop.ts";

/** `enabled`: a tab drop makes sense now (wide, a session shows). `dragged`: the dock or docked tab being dragged (dragover cannot read the data; App state). The callbacks are read at each event. */
export function splitDrop(on: { enabled: () => boolean; onDrop: (d: Drag, t: DropState) => void; refuse?: (d: Drag, t: DropState) => SplitRefusal | undefined; dragged?: () => Drag | undefined }) {
  let state = $state.raw<DropState>();
  const attach = (n: HTMLElement) => {
    const isDrag = (e: DragEvent) => !!e.dataTransfer && [TAB_DRAG_TYPE, PANE_DRAG_TYPE, DOCKED_DRAG_TYPE].some((t) => e.dataTransfer!.types.includes(t)) && on.enabled();
    const clear = () => (state = undefined);
    const over = (e: DragEvent) => {
      if (!isDrag(e)) return;
      e.preventDefault();
      // dragover cannot read the data: the strip tab sets `draggedTab`, App knows the dock tabs.
      const d = dragOf(e, on.dragged?.(), false);
      const t0 = dropTarget(n, e.clientX, e.clientY);
      const t = { ...t0, refused: d && idOf(d) ? on.refuse?.(d, t0) : undefined };
      e.dataTransfer!.dropEffect = t.refused ? "none" : "move";
      const s = state;
      if (!(s && s.zone === t.zone && s.over === t.over && s.refused === t.refused && s.box.width === t.box.width && s.box.height === t.box.height && s.box.left === t.box.left && s.box.top === t.box.top)) state = t;
    };
    const leave = (e: DragEvent) => !(e.relatedTarget instanceof Node && n.contains(e.relatedTarget)) && clear();
    const drop = (e: DragEvent) => {
      if (!isDrag(e)) return;
      const d = dragOf(e, on.dragged?.(), true);
      e.preventDefault();
      clear();
      if (!d || !idOf(d)) return;
      const target = dropTarget(n, e.clientX, e.clientY);
      if (!on.refuse?.(d, target)) on.onDrop(d, target);
    };
    n.addEventListener("dragover", over, true);
    n.addEventListener("dragleave", leave, true);
    n.addEventListener("drop", drop, true);
    // A drag that ends elsewhere or is cancelled with Esc.
    window.addEventListener("dragend", clear);
    window.addEventListener("drop", clear);
    return () => {
      n.removeEventListener("dragover", over, true);
      n.removeEventListener("dragleave", leave, true);
      n.removeEventListener("drop", drop, true);
      window.removeEventListener("dragend", clear);
      window.removeEventListener("drop", clear);
    };
  };
  return {
    get state() {
      return state;
    },
    attach,
  };
}
