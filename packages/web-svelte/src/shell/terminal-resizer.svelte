<script lang="ts">
  import { clampTerminalHeight, terminalHeightAt, terminalKeyDelta } from "@web/app-layout.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  /** Drag handle (or arrow keys) between the work area and the bottom panel on wide screens (OpenCode: 100px to 60% of the window). */
  interface Props {
    height: number;
    onResize: (h: number) => void;
  }
  let { height, onResize }: Props = $props();
</script>

<!-- A focusable separator is a window splitter (WAI-ARIA); Svelte lints it as a non-interactive element. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  role="separator"
  aria-orientation="horizontal"
  aria-label={t("app.main.resizeTerminal")}
  aria-valuenow={height}
  tabindex="0"
  class="hidden h-2 shrink-0 cursor-row-resize touch-none rounded-full hover:bg-primary/30 focus-visible:bg-primary/30 lg:block"
  onpointerdown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
  onpointermove={(e) =>
    e.currentTarget.hasPointerCapture(e.pointerId) &&
    onResize(terminalHeightAt(e.clientY, { viewport: window.innerHeight, areaBottom: e.currentTarget.parentElement!.getBoundingClientRect().bottom }))}
  onkeydown={(e) => {
    const d = terminalKeyDelta(e.key);
    if (d) {
      e.preventDefault();
      onResize(clampTerminalHeight(height + d, window.innerHeight));
    }
  }}
></div>
