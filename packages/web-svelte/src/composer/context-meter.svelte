<script lang="ts">
  import { untrack } from "svelte";
  import type { ContextUsage } from "@claude-ui/protocol";
  import type { Totals } from "@web/status-totals.ts";
  import { compact, costText, full } from "@web/context-meter-logic.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import { Popover, PopoverTrigger } from "@/components/ui/popover";
  import Ring from "./context-meter-ring.svelte";
  import ContextPopup from "./context-meter-context-popup.svelte";

  /** Context window meter (OpenCode context ring + Context Breakdown): used / max tokens and percent; click shows the categories. */
  interface Props {
    usage: ContextUsage;
    stats?: Totals;
    /** `/context`: each new number opens the popover. */
    openSeq?: number;
    /** Where the focus goes when a popup a slash command opened closes (default: its trigger). */
    returnFocus?: () => HTMLElement | null;
  }

  let { usage, stats, openSeq, returnFocus }: Props = $props();
  let open = $state(false);
  let byCommand = $state(false);
  // Only a request that arrives after this mounted opens it.
  let seen = untrack(() => openSeq);
  $effect(() => {
    if (openSeq !== undefined && openSeq !== seen) untrack(() => ((seen = openSeq), (byCommand = true), (open = true)));
  });
  const tip = $props.id();
  const rows = $derived<[string, string][]>([
    [t("app.context.rowTokens"), `${full.format(usage.totalTokens)} / ${full.format(usage.maxTokens)}`],
    [t("app.context.rowUsage"), `${usage.percentage}%`],
    ...(stats?.cost === undefined ? [] : ([[t("app.context.rowCost"), costText(stats)]] as [string, string][])),
  ]);
</script>

<Popover bind:open>
  <!-- OpenCode context tooltip (rows name / value) on hover and keyboard focus, so used / max shows where the toolbar has room only for the percent. -->
  <span class="group relative flex shrink-0">
    <span
      id={tip}
      role="tooltip"
      class="pointer-events-none absolute right-0 bottom-full z-50 mb-2 hidden w-max min-w-40 flex-col gap-1 rounded-md bg-popover px-3 py-2 text-[12px] text-popover-foreground tabular-nums shadow-floating ring-[0.5px] ring-foreground/15 group-hover:flex group-has-focus-visible:flex group-has-data-popup-open:hidden! pointer-coarse:hidden!"
    >
      {#each rows as [name, value] (name)}
        <span class="flex items-center gap-4">
          <span class="text-muted-foreground">{name}</span>
          <span class="ml-auto">{value}</span>
        </span>
      {/each}
    </span>
    <PopoverTrigger
      aria-label={t("app.context.meterLabel", { used: full.format(usage.totalTokens), max: full.format(usage.maxTokens), percent: usage.percentage })}
      aria-describedby={tip}
      data-testid="context-meter"
      onpointerdown={() => (byCommand = false)}
      data-part="context-meter"
      class="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-muted-foreground text-xs tabular-nums hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring outline-none data-popup-open:bg-accent data-popup-open:text-foreground pointer-coarse:h-11"
    >
      <Ring percent={usage.percentage} />
      <!-- Narrow toolbar (phone, pane beside panels): percent only, so the choosers keep one row; tooltip and popover have the numbers. -->
      <span class="hidden @[40rem]:inline">{`${compact.format(usage.totalTokens)} / ${compact.format(usage.maxTokens)} · `}</span>
      {`${usage.percentage}%`}
    </PopoverTrigger>
  </span>
  <ContextPopup {usage} side="top" {stats} finalFocus={byCommand ? () => returnFocus?.() : undefined} />
</Popover>
