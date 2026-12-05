<script lang="ts">
  // Drag handle (or arrow keys) between the file sidebar and the diff; double click restores the default width.
  import { clampListWidth } from "@web/changes-panel-prefs.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    /** The file sidebar element: `bind:list={el}`. */
    list: HTMLDivElement | null;
    width: number | undefined;
    onResize: (w: number | undefined) => void;
    label?: string;
    testId?: string;
  }

  let { list = $bindable(), width, onResize, label, testId = "changes-list-resizer" }: Props = $props();

  // 160px up to the panel width less 240px for the diff.
  const clamp = (w: number) => clampListWidth(w, list?.parentElement?.clientWidth || Infinity);
  const now = () => width ?? (list?.offsetWidth || 240);
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  role="separator"
  aria-orientation="vertical"
  aria-label={label ?? t("files.changes.resizeList")}
  aria-valuenow={now()}
  tabindex="0"
  class="-ml-1 w-1 shrink-0 cursor-col-resize touch-none hover:bg-primary/30 focus-visible:bg-primary/30"
  data-testid={testId}
  onpointerdown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
  onpointermove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && list && onResize(clamp(e.clientX - list.getBoundingClientRect().left))}
  ondblclick={() => onResize(undefined)}
  onkeydown={(e) => {
    const d = ({ ArrowLeft: -32, ArrowRight: 32 } as Record<string, number>)[e.key];
    if (d) {
      e.preventDefault();
      onResize(clamp(now() + d));
    }
  }}
></div>
