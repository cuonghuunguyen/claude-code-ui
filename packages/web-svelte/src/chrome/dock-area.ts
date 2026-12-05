// Pure exports of dock-area.tsx for the Svelte side: drag helpers, area drop listeners and the stable pane hosts.
import type { Attachment } from "svelte/attachments";
import { PANE_IDS, isPaneId, type PaneId } from "@web/layout.ts";
import { PANE_DRAG_TYPE } from "@web/dock-drag.ts";

export { DOCKED_DRAG_TYPE, PANE_DRAG_TYPE } from "@web/dock-drag.ts";
export type { DockedCommand, DockedSession, DragEv, DropAt } from "./dock-area.types.ts";

/** Only drags that carry a pane (a session tab's drag has another type). */
export const isPaneDrag = (e: { dataTransfer: DataTransfer | null }) => !!e.dataTransfer?.types.includes(PANE_DRAG_TYPE);
/** The pane a drop carries, when it is one. */
export const droppedPane = (e: { dataTransfer: DataTransfer | null }): PaneId | undefined => {
  const p = e.dataTransfer?.getData(PANE_DRAG_TYPE);
  return isPaneId(p) ? p : undefined;
};

export type DropHandlers = {
  over: (e: DragEvent) => void;
  leave: (e: DragEvent) => void;
  drop: (e: DragEvent) => void;
};

/**
 * Replaces useAreaDrop: `{@attach areaDrop(() => handlers)}` on an area section. Native listeners, because the pane contents sit in a host inside
 * this section's DOM. Drags over a pane tab are the tab's. The handlers are read when an event fires.
 */
export const areaDrop =
  (on: () => DropHandlers): Attachment<HTMLElement> =>
  (node) => {
    const f = (k: keyof DropHandlers) => (e: Event) => !(e.target as Element).closest?.("[data-pane-tab]") && on()[k](e as DragEvent);
    const fs = { dragover: f("over"), dragleave: f("leave"), drop: f("drop") };
    for (const [t, h] of Object.entries(fs)) node.addEventListener(t, h);
    return () => {
      for (const [t, h] of Object.entries(fs)) node.removeEventListener(t, h);
    };
  };

/**
 * Replaces usePaneHosts. One stable element per pane: its content is moved into it once and the element moves between slots (PaneSlot),
 * so a move never remounts the pane. `const hostsOf = paneHosts(); const hosts = $derived(hostsOf(addonPanes))`.
 */
export function paneHosts(): (addonIds?: readonly string[]) => Record<PaneId, HTMLDivElement> {
  const hosts = new Map<string, HTMLDivElement>();
  return (addonIds = []) => {
    // Addon panes come and go with their addons: a host is made when its pane first listed, and kept (the content moves, never remounts).
    for (const p of [...PANE_IDS, ...addonIds])
      if (!hosts.has(p)) {
        const d = document.createElement("div");
        d.style.display = "contents";
        d.dataset.paneHost = p;
        hosts.set(p, d);
      }
    return Object.fromEntries(hosts) as Record<PaneId, HTMLDivElement>;
  };
}
