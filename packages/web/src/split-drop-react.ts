import { useCallback, useRef, useState } from "react";
import { TAB_DRAG_TYPE } from "./tab-status.ts";
import { DOCKED_DRAG_TYPE, PANE_DRAG_TYPE } from "./dock-drag.ts";
import type { Drag } from "./pane-drop.ts";
import type { SplitRefusal } from "./split.ts";
import { dragOf, dropTarget, idOf, type DropState } from "./split-drop.ts";

/** Ref callback for the session area. `enabled`: a tab drop makes sense now (wide, a session shows). `dragged`: the dock or docked tab being dragged (dragover cannot read the data; App state). */
export function useSplitDrop(on: { enabled: () => boolean; onDrop: (d: Drag, t: DropState) => void; refuse?: (d: Drag, t: DropState) => SplitRefusal | undefined; dragged?: () => Drag | undefined }) {
  const latest = useRef(on);
  latest.current = on;
  const [state, setState] = useState<DropState>();
  const ref = useCallback((n: HTMLElement | null) => {
    if (!n) return;
    const isDrag = (e: DragEvent) => !!e.dataTransfer && [TAB_DRAG_TYPE, PANE_DRAG_TYPE, DOCKED_DRAG_TYPE].some((t) => e.dataTransfer!.types.includes(t)) && latest.current.enabled();
    const clear = () => setState(undefined);
    const over = (e: DragEvent) => {
      if (!isDrag(e)) return;
      e.preventDefault();
      // dragover cannot read the data: the strip tab sets `draggedTab`, App knows the dock tabs.
      const d = dragOf(e, latest.current.dragged?.(), false);
      const t0 = dropTarget(n, e.clientX, e.clientY);
      const t = { ...t0, refused: d && idOf(d) ? latest.current.refuse?.(d, t0) : undefined };
      e.dataTransfer!.dropEffect = t.refused ? "none" : "move";
      setState((s) => (s && s.zone === t.zone && s.over === t.over && s.refused === t.refused && s.box.width === t.box.width && s.box.height === t.box.height && s.box.left === t.box.left && s.box.top === t.box.top ? s : t));
    };
    const leave = (e: DragEvent) => !(e.relatedTarget instanceof Node && n.contains(e.relatedTarget)) && clear();
    const drop = (e: DragEvent) => {
      if (!isDrag(e)) return;
      const d = dragOf(e, latest.current.dragged?.(), true);
      e.preventDefault();
      clear();
      if (!d || !idOf(d)) return;
      const target = dropTarget(n, e.clientX, e.clientY);
      if (!latest.current.refuse?.(d, target)) latest.current.onDrop(d, target);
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
  }, []);
  return { state, ref };
}
