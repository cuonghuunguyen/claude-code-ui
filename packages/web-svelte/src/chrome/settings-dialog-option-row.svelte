<script lang="ts">
  import { optionType } from "@claude-ui/protocol";
  import type { OptionState } from "@web/theme.ts";
  import Switch from "@/components/app/switch.svelte";
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

  /** One control of a theme option, by type: switch (boolean), select, slider with its value (range) or colour input. The label is the manifest's; every control is a native or labelled element, so it is keyboard accessible; 44 px tall below md. */
  let { o, onSet }: { o: OptionState; onSet: (v: boolean | string | number) => void } = $props();
  const option = $derived(o.option);
  const value = $derived(o.value);
  const type = $derived(optionType(option));
  const tid = $derived(`settings-theme-option-${o.id}`);
  const row = "flex items-center gap-3 border-t py-2 max-md:min-h-11";
</script>

{#if type === "boolean"}
  <div class={row}>
    <span class="min-w-0 flex-1 text-sm">{o.label}</span>
    <Switch on={value === true} label={o.label} held={false} onToggle={onSet} title={o.label} testId={tid} />
  </div>
{:else}
  <div class={row}>
    <span id="{tid}-label" class="min-w-0 flex-1 text-sm">{o.label}</span>
    {#if option.type === "select"}
      <Select value={String(value)} items={option.choices} onValueChange={(v) => v && onSet(v)}>
        <SelectTrigger aria-labelledby="{tid}-label" data-testid={tid} class="w-44 max-md:data-[size=default]:h-11">
          <SelectValue>{#snippet children(v)}{option.choices.find((c) => c.value === v)?.label ?? v}{/snippet}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {#each option.choices as c (c.value)}
            <SelectItem value={c.value} label={c.label} data-testid="{tid}-{c.value}">
              {c.label}
            </SelectItem>
          {/each}
        </SelectContent>
      </Select>
    {/if}
    {#if option.type === "range"}
      <input
        type="range"
        aria-labelledby="{tid}-label"
        min={option.min}
        max={option.max}
        step={option.step}
        value={Number(value)}
        oninput={(e) => onSet(e.currentTarget.valueAsNumber)}
        data-testid={tid}
        class="h-5 w-32 cursor-pointer accent-primary max-md:h-11"
      />
      <output aria-hidden="true" class="w-10 text-right text-muted-foreground text-xs tabular-nums" data-testid="{tid}-value">
        {String(value)}
      </output>
    {/if}
    {#if option.type === "color"}
      <input
        type="color"
        aria-labelledby="{tid}-label"
        value={String(value)}
        oninput={(e) => onSet(e.currentTarget.value)}
        data-testid={tid}
        class="h-8 w-10 cursor-pointer rounded-md border bg-transparent p-0.5 max-md:h-11 max-md:w-11"
      />
    {/if}
  </div>
{/if}
