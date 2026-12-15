// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.
import type { DockArea, PaneId } from "@web/layout.ts";
import type { TabInfo } from "@web/tab-status.ts";

export type DropAt = { area: DockArea; before?: PaneId };
export type DragEv = { dataTransfer: DataTransfer | null };
export type DockedSession = TabInfo & { id: string };
export type DockedCommand = "moveSide" | "moveBottom" | "main" | "popup" | "close";
