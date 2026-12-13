<script lang="ts">
  import type { Split } from "@web/split.ts";
  import { splitRatioAt, splitRatioKey, splitTotal } from "@web/app-layout.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  /** Drag handle (or arrow keys) between the two splits; it takes the gap between them. */
  interface Props {
    split: Split;
    onResize: (ratio: number) => void;
  }
  let { split, onResize }: Props = $props();
  const row = $derived(split.dir === "row");
  const box = (el: HTMLElement) => el.parentElement!.getBoundingClientRect();
</script>

<!-- A focusable separator is a window splitter (WAI-ARIA); Svelte lints it as a non-interactive element. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  role="separator"
  aria-orientation={row ? "vertical" : "horizontal"}
  aria-label={t("app.main.resizeSplit")}
  aria-valuenow={Math.round(split.ratio * 100)}
  aria-valuemin={15}
  aria-valuemax={85}
  aria-controls={`split-${split.ids[0]}`}
  tabindex="0"
  class={`shrink-0 touch-none rounded-full hover:bg-primary/30 focus-visible:bg-primary/30 focus-visible:outline-2 focus-visible:outline-ring ${row ? "w-2 cursor-col-resize" : "h-2 cursor-row-resize"}`}
  style="order: 1"
  data-testid="split-resizer"
  onpointerdown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
  onpointermove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && onResize(splitRatioAt(split.dir, e, box(e.currentTarget)))}
  ondblclick={() => onResize(0.5)}
  onkeydown={(e) => {
    const r = splitRatioKey(split.dir, split.ratio, e.key, splitTotal(split.dir, box(e.currentTarget)));
    if (r !== undefined) {
      e.preventDefault();
      onResize(r);
    }
  }}
></div>
