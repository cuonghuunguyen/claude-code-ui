// Layout and resizer math of the app shell (App.tsx): React-free, so the Svelte shell uses the same numbers.
import { type DockSide, type PaneId } from "./layout.ts";
import { ratioFor, SPLIT_MIN_H, SPLIT_MIN_W, type SplitDir } from "./split.ts";

/** A pane or panel surface: rounded card with border and raised shadow. */
export const CARD = "flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-raised";

/** Pixels one arrow key moves a resizer. */
export const RESIZE_STEP = 32;

/** A pane tab key of the narrow tab row: "session" or a dock pane. */
export type PaneTabKey = "session" | PaneId;

/** The app command a pane tab runs (the guided tour spotlights it); only the Files, Changes and Graph panes have one. */
export const paneCommand = (p: PaneTabKey): string | undefined => (p === "files" || p === "changes" || p === "graph" ? `pane.${p}` : undefined);

/** Side panel width: 280 px up to the window minus 480 px for the session. */
export const clampPanelWidth = (w: number, viewport: number) => Math.round(Math.max(280, Math.min(w, viewport - 480)));
/** Arrow key step of the side panel resizer (the panel grows away from its window edge). */
export const panelKeyDelta = (side: DockSide, key: string): number | undefined => (side === "left" ? { ArrowLeft: -RESIZE_STEP, ArrowRight: RESIZE_STEP } : { ArrowLeft: RESIZE_STEP, ArrowRight: -RESIZE_STEP })[key];
/** Panel width at a pointer x: right: the panel ends at the window edge; left: it starts at its own left edge. */
export const panelWidthAt = (side: DockSide, clientX: number, o: { viewport: number; panelLeft: number }) => clampPanelWidth(side === "left" ? clientX - o.panelLeft : o.viewport - clientX, o.viewport);

export const SIDEBAR_DEFAULT_WIDTH = 288;
/** Sessions sidebar width: 200 px to 560 px, at most half the window. */
export const clampSidebarWidth = (w: number, viewport: number) => Math.round(Math.max(200, Math.min(w, 560, viewport / 2)));
export const sidebarKeyDelta = (key: string): number | undefined => ({ ArrowLeft: -RESIZE_STEP, ArrowRight: RESIZE_STEP } as Record<string, number>)[key];

/** Bottom panel height (OpenCode): 100 px to 60% of the window. */
export const clampTerminalHeight = (h: number, viewport: number) => Math.round(Math.max(100, Math.min(h, viewport * 0.6)));
export const terminalKeyDelta = (key: string): number | undefined => ({ ArrowUp: RESIZE_STEP, ArrowDown: -RESIZE_STEP } as Record<string, number>)[key];
/** Bottom panel height at a pointer y: from the pointer to the bottom of the work area, minus half the handle. */
export const terminalHeightAt = (clientY: number, o: { viewport: number; areaBottom: number }) => clampTerminalHeight(o.areaBottom - clientY - 4, o.viewport);

/** Gap between the two splits; the resizer takes it. */
export const SPLIT_GAP = 8;
export const splitMin = (dir: SplitDir) => (dir === "row" ? SPLIT_MIN_W : SPLIT_MIN_H);
type Box = { left: number; top: number; width: number; height: number };
/** Usable length of the split container along its direction. */
export const splitTotal = (dir: SplitDir, box: Box) => (dir === "row" ? box.width : box.height) - SPLIT_GAP;
/** Ratio of the first split at a pointer position. */
export const splitRatioAt = (dir: SplitDir, pointer: { clientX: number; clientY: number }, box: Box) =>
  dir === "row" ? ratioFor(pointer.clientX - box.left - SPLIT_GAP / 2, box.width - SPLIT_GAP, splitMin(dir)) : ratioFor(pointer.clientY - box.top - SPLIT_GAP / 2, box.height - SPLIT_GAP, splitMin(dir));
export const splitKeyDelta = (dir: SplitDir, key: string): number | undefined => (dir === "row" ? ({ ArrowLeft: -RESIZE_STEP, ArrowRight: RESIZE_STEP } as Record<string, number>) : ({ ArrowUp: -RESIZE_STEP, ArrowDown: RESIZE_STEP } as Record<string, number>))[key];
/** Ratio after a key on the split resizer; undefined: the key is not one of the resizer's. */
export function splitRatioKey(dir: SplitDir, ratio: number, key: string, total: number): number | undefined {
  const d = splitKeyDelta(dir, key);
  const min = splitMin(dir);
  if (d) return ratioFor(ratio * total + d, total, min);
  if (key === "Home") return ratioFor(0, total, min);
  if (key === "End") return ratioFor(total, total, min);
  if (key === "Enter") return 0.5;
  return undefined;
}
