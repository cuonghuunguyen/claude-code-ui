<script lang="ts">
  import type { Snippet } from "svelte";
  import type { DockArea, PaneId, DockSide, Area } from "@web/layout.ts";
  import type { DropAt, DragEv, DockedSession, DockedCommand } from "./dock-area.types.ts";

  interface Props {
    area: DockArea;
    panes: PaneId[];
    active?: PaneId;
    changes: number;
    side?: DockSide;
    onSelect: (p: PaneId) => void;
    onMove: (p: PaneId, to: Area, before?: PaneId) => void;
    onFlipSide?: () => void;
    onReset: () => void;
    extra?: Snippet;
    /** The pane being dragged, and where it would land (App state: browsers hide drag data until the drop). */
    drag?: PaneId;
    dropAt?: DropAt;
    onDrag: (p?: PaneId) => void;
    onDropAt: (d?: DropAt) => void;
    /** GH-402: drags other than a dock pane tab (a strip tab, a docked session tab) that a pane tab accepts, and what dropping one before pane tab `before` does. `"before"`: the drop honours the position (marks the tab); `true`: it lands in the area (the whole area is the target). Absent: only dock pane tabs. */
    accepts?: (e: DragEv) => boolean | "before";
    onDropTab?: (e: DragEv, before: PaneId) => void;
    /** GH-402: a docked session tab starts (id) or ends (undefined) a drag. */
    onDragDocked?: (id?: string) => void;
    /** GH-401: sessions docked here, in strip order: a tab each after the pane tabs; `activeSession` is the selected one (no pane tab is then). */
    sessions?: DockedSession[];
    activeSession?: string;
    onSelectSession?: (id: string) => void;
    onSessionCommand?: (id: string, c: DockedCommand) => void;
  }

  let { area, panes, active, changes, side, onSelect, onMove, onFlipSide, onReset, extra, drag, dropAt, onDrag, onDropAt, accepts, onDropTab, onDragDocked, sessions, activeSession, onSelectSession, onSessionCommand }: Props = $props();
  void [area, panes, active, changes, side, onSelect, onMove, onFlipSide, onReset, extra, drag, dropAt, onDrag, onDropAt, accepts, onDropTab, onDragDocked, sessions, activeSession, onSelectSession, onSessionCommand];
</script>

<div data-stub="dock-area"></div>
