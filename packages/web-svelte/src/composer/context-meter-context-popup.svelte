<script lang="ts">
  import type { ContextUsage } from "@claude-ui/protocol";
  import type { Totals } from "@web/status-totals.ts";
  import { colorOf, costText, full, share } from "@web/context-meter-logic.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import { PopoverContent, PopoverTitle } from "@/components/ui/popover";
  import ContextBar from "./context-meter-context-bar.svelte";

  /** The breakdown popup; a Popover child (context meter, status bar). `stats`: the session's token totals, shown like OpenCode's Context tab stats; none before the first turn result. */
  interface Props {
    usage: ContextUsage;
    side: "top" | "bottom";
    finalFocus?: () => HTMLElement | null | undefined;
    stats?: Totals;
  }

  let { usage, side, stats, finalFocus }: Props = $props();
  const tokens = $derived(t("app.context.total", { used: full.format(usage.totalTokens), max: full.format(usage.maxTokens), percent: usage.percentage }));
  const rows = $derived(
    stats
      ? [
          [t("app.context.inputTokens"), full.format(stats.uncached)],
          [t("app.context.outputTokens"), full.format(stats.output)],
          [t("app.context.cacheTokens"), `${full.format(stats.cached)} / ${full.format(stats.cacheWrite)}`],
          [t("app.context.totalCost"), costText(stats)],
        ]
      : [],
  );
</script>

<PopoverContent
  {side}
  {finalFocus}
  align="end"
  sideOffset={6}
  positionerClass="z-50"
  data-testid="context-breakdown"
  class="w-72 max-w-[calc(100vw-32px)] origin-(--transform-origin) rounded-2xl border bg-popover p-3 text-popover-foreground text-sm shadow-floating outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 motion-reduce:animate-none"
>
  <PopoverTitle class="font-medium">{t("app.context.title")}</PopoverTitle>
  <p class="mt-0.5 text-[12px] text-muted-foreground tabular-nums">{tokens}</p>
  {#if stats}
    <!-- OpenCode Context tab Stat: 12px label (weak) over 12px value (strong), two columns. -->
    <div data-testid="context-stats" class="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[12px] tabular-nums">
      {#each rows as [label, value] (label)}
        <div class="flex flex-col gap-0.5">
          <span class="text-muted-foreground">{label}</span>
          <span class="font-medium">{value}</span>
        </div>
      {/each}
    </div>
  {/if}
  <ContextBar {usage} />
  <ul class="mt-3 flex flex-col gap-1.5">
    {#each usage.categories as c (c.name)}
      <li class="flex items-center gap-2 text-[12px]">
        <span class="size-2 shrink-0 rounded-full" style:background={colorOf(c)} aria-hidden="true"></span>
        <span class="min-w-0 flex-1 truncate">{c.name}</span>
        <span class="tabular-nums">{full.format(c.tokens)}</span>
        <span class="w-12 text-right text-muted-foreground tabular-nums">{share(c.tokens, usage.maxTokens)}</span>
      </li>
    {/each}
  </ul>
</PopoverContent>
