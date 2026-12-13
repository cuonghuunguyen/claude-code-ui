<script lang="ts">
  import { clampSidebarWidth, SIDEBAR_DEFAULT_WIDTH, sidebarKeyDelta } from "@web/app-layout.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  /** Drag handle (or arrow keys) on the sessions sidebar's right edge on md and up; it sits in the gap beside the sidebar. */
  interface Props {
    width: number;
    onResize: (w: number) => void;
  }
  let { width, onResize }: Props = $props();
</script>

<!-- A focusable separator is a window splitter (WAI-ARIA); Svelte lints it as a non-interactive element. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  role="separator"
  aria-orientation="vertical"
  aria-label={t("app.main.resizeSidebar")}
  aria-valuenow={width}
  tabindex="0"
  class="-mx-2 hidden w-2 shrink-0 cursor-col-resize touch-none rounded-full hover:bg-primary/30 focus-visible:bg-primary/30 md:block"
  data-testid="sidebar-resizer"
  onpointerdown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
  onpointermove={(e) =>
    e.currentTarget.hasPointerCapture(e.pointerId) && onResize(clampSidebarWidth(e.clientX - e.currentTarget.previousElementSibling!.getBoundingClientRect().left, window.innerWidth))}
  ondblclick={() => onResize(SIDEBAR_DEFAULT_WIDTH)}
  onkeydown={(e) => {
    const d = sidebarKeyDelta(e.key);
    if (d) {
      e.preventDefault();
      onResize(clampSidebarWidth(width + d, window.innerWidth));
    }
  }}
></div>
