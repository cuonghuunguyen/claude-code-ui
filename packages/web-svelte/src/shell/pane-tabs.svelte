<script lang="ts" module>
  import type { PaneTabKey } from "@web/app-layout.ts";
  export type Pane = PaneTabKey;
</script>

<script lang="ts">
  import { paneCommand } from "@web/app-layout.ts";
  import { paneTabText, type PaneId } from "@web/layout.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import OverflowTabs from "./overflow-tabs.svelte";

  /** `changes`: the changed file count, shown on the changes tab like OpenCode's "Files Changed N". */
  interface Props {
    panes: Pane[];
    value: Pane;
    onChange: (p: Pane) => void;
    changes?: number;
  }
  let { panes, value, onChange, changes = 0 }: Props = $props();
  const text = (p: string) => (p === "session" ? t("app.dock.tab.session") : paneTabText(p as PaneId));
</script>

{#snippet count(p: string)}
  {#if p === "changes" && changes > 0}<span class="text-muted-foreground tabular-nums">{changes}</span>{/if}
{/snippet}

<OverflowTabs
  keys={panes}
  selected={value}
  label={t("app.main.panes")}
  class="pointer-coarse:gap-2"
  menuItem={(k) => ({ onSelect: () => onChange(k as Pane), testId: `pane-${k}`, command: paneCommand(k as Pane) })}
>
  {#snippet tab(p)}
    <Button size="sm" variant={p === value ? "secondary" : "ghost"} class="pointer-coarse:h-11" role="tab" aria-selected={p === value} onclick={() => onChange(p as Pane)} data-testid={`pane-${p}`} data-overflow-key={p} data-command={paneCommand(p as Pane)}>
      {text(p)}
      {@render count(p)}
    </Button>
  {/snippet}
  {#snippet menuLabel(k)}
    {text(k)}{@render count(k)}
  {/snippet}
</OverflowTabs>
