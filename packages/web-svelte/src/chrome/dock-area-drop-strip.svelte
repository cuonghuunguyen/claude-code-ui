<script lang="ts">
  import type { DockArea, PaneId } from "@web/layout.ts";
  import type { DragEv } from "./dock-area.types.ts";

  interface Props {
    area: DockArea;
    over: boolean;
    onOver: () => void;
    onLeave: () => void;
    onDrop: (p: PaneId) => void;
    /** GH-402: other drags the strip takes (a strip tab, a docked session tab) and what dropping one does. */ accepts?: (e: DragEv) => boolean;
    onDropTab?: (e: DragEv) => void;
  }

  let { area, over, onOver, onLeave, onDrop, accepts, onDropTab }: Props = $props();
  void [area, over, onOver, onLeave, onDrop, accepts, onDropTab];
</script>

<div data-stub="dock-area-drop-strip"></div>
