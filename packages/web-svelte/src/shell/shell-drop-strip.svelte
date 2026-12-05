<script lang="ts">
  // The drop strip of an empty or hidden dock while a pane tab or session tab is dragged (App.tsx 4012-4016, 4805-4807).
  import type { DockArea } from "@web/layout.ts";
  import DropStrip from "@/chrome/dock-area-drop-strip.svelte";
  import { useApp } from "./app-context.ts";

  let { area }: { area: DockArea } = $props();
  const app = useApp();
  const d = $derived(app.docks);
  const shown = $derived(app.panels.panelTarget && app.ws.lg && d.dragging(area) && app.panels.panelHost && !(area === "side" ? app.panels.sideShown : app.panels.bottomShown));
</script>

{#if shown}
  <DropStrip {area} over={d.dropAt?.area === area} onOver={() => (d.dropAt = { area })} onLeave={() => (d.dropAt = undefined)} onDrop={d.dropPane(area)} accepts={d.takes(area)} onDropTab={() => d.dropTab(area)} />
{/if}
