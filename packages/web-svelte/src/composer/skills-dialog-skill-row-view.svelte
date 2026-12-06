<script lang="ts">
  import type { SkillRow, SlashCommand } from "@claude-ui/protocol";
  import { skillMeta, type Row } from "@web/skills.ts";
  import { locale as localeRune } from "@/lib/runes/i18n.svelte";
  import StateControl from "./skills-dialog-state-control.svelte";

  type Props = { row: Row; saving?: string; engineStates: boolean; onRun: (c: SlashCommand) => void; onChange: (s: SkillRow) => void };
  let { row, saving, engineStates, onRun, onChange }: Props = $props();
  const loc = localeRune(); // skillMeta reads the language without a rune
  const cls = "min-h-11 min-w-0 flex-1 rounded-md px-3 py-1 text-left md:min-h-10";
</script>

<!-- The extension shows a skill's source and cost in the description's place; the description is the tooltip. -->
{#snippet body()}
  <span class="block truncate font-medium text-[13px]">{row.label}</span><span class="block truncate text-[13px] text-muted-foreground">{row.skill ? (loc.locale, skillMeta(row.skill)) : row.description}</span>
{/snippet}

<div class="flex items-center gap-2 rounded-md hover:bg-secondary" data-testid="skills-row">
  {#if row.command}
    {@const command = row.command}
    <button type="button" class="{cls} outline-none focus-visible:ring-2 focus-visible:ring-ring" title={row.description} onclick={() => onRun(command)}>
      {@render body()}
    </button>
  {:else}
    <div class="{cls} flex flex-col justify-center" title={row.description} data-testid="skills-inert">
      {@render body()}
    </div>
  {/if}
  {#if row.skill}
    <StateControl skill={row.skill} label={row.label} {saving} {engineStates} {onChange} />
  {/if}
</div>
