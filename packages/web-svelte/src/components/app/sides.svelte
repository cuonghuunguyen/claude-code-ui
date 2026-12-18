<script lang="ts">
  // SideBadge. `short`: the short form, full label as tooltip, for narrow rows like the sidebar. `iconOnly`: the Side's icon alone (the short form when it has none), for tab leads.
  import { cn } from "@web/lib/utils";
  import { assistantCwd } from "@/lib/runes/assistant-cwd.svelte";
  import { SideLabel } from "@/lib/context";
  import LabelIcon from "./label-icon.svelte";

  let { cwd, short = false, iconOnly = false }: { cwd: string; short?: boolean; iconOnly?: boolean } = $props();
  const labelOf = SideLabel.get();
  // The Assistant folder is no project of any Side.
  const folder = assistantCwd();
  const b = $derived(folder.current === cwd ? undefined : labelOf(cwd));
</script>

{#if b && iconOnly && b.icon}
  <span class="inline-flex shrink-0" role="img" title={b.label} aria-label={b.label} data-testid="side-badge"><LabelIcon icon={b.icon} class="inline-grid size-4 shrink-0 text-[12px]" /></span>
{:else if b}
  <span class={cn("inline-flex h-4 shrink-0 select-none items-center gap-1 whitespace-nowrap rounded-xs border-[0.5px] bg-muted px-1 font-[530] text-[11px] text-muted-foreground leading-none tracking-[0.05px] tabular-nums", short ? "max-w-24" : "max-w-40")} title={b.label} aria-label={b.label} data-testid="side-badge">
    {#if b.icon}<LabelIcon icon={b.icon} class="inline-grid size-3 shrink-0 text-[10px]" />{/if}
    <span class="min-w-0 truncate">{short ? b.short : b.label}</span>
  </span>
{/if}
