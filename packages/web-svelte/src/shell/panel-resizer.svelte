<script lang="ts">
  import type { DockSide } from "@web/layout.ts";
  import { clampPanelWidth, panelKeyDelta, panelWidthAt } from "@web/app-layout.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  /** Drag handle (or arrow keys) between the session and the side panel on wide screens. */
  interface Props {
    width: number;
    onResize: (w: number) => void;
    side: DockSide;
  }
  let { width, onResize, side }: Props = $props();
</script>

<!-- Right: the panel ends at the window edge; left: it starts at its own left edge (the element before the resizer). -->
<!-- A focusable separator is a window splitter (WAI-ARIA); Svelte lints it as a non-interactive element. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  role="separator"
  aria-orientation="vertical"
  aria-label={t("app.main.resizeSidePanel")}
  aria-valuenow={width}
  tabindex="0"
  class={`hidden w-1.5 shrink-0 cursor-col-resize touch-none ${side === "left" ? "border-r" : "border-l"} bg-border/40 hover:bg-primary/30 focus-visible:bg-primary/30 lg:block`}
  onpointerdown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
  onpointermove={(e) =>
    e.currentTarget.hasPointerCapture(e.pointerId) &&
    onResize(panelWidthAt(side, e.clientX, { viewport: window.innerWidth, panelLeft: side === "left" ? e.currentTarget.previousElementSibling!.getBoundingClientRect().left : 0 }))}
  onkeydown={(e) => {
    const d = panelKeyDelta(side, e.key);
    if (d) onResize(clampPanelWidth(width + d, window.innerWidth));
  }}
></div>
