<script lang="ts" generics="T extends string">
  import { untrack, type Component, type Snippet } from "svelte";
  import { GHOST, runs } from "@web/toolbar-logic.ts";
  import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
  import type { ChooserItem } from "./toolbar.types.ts";
  import { focusHandler } from "@/components/ui/_attrs";

  /** A ghost-button select (model, effort, mode, agent). Typeahead on the closed trigger selects (bits-ui). */
  interface Props {
    label: string;
    value: T;
    items: ChooserItem<T>[];
    onChange: (v: T) => void;
    icon?: Component<{ class?: string }>;
    testId: string;
    class?: string;
    disabled?: boolean;
    /** Below the groups, not an option (GH-679: the model picker's link to the providers); gets a function that closes the popup. */
    footer?: Snippet<[() => void]>;
    /** A slash command (/models, /variants, /agents; GH-1310) asks the popup to open: each new number opens it. */
    openSeq?: number;
    /** Where the focus goes when a popup a slash command opened closes (default: its trigger). */
    returnFocus?: () => HTMLElement | null;
  }

  let { label, value, items, onChange, icon: Icon, testId, class: className = "", disabled = false, footer, openSeq, returnFocus }: Props = $props();
  const current = $derived(items.find((i) => i.value === value));
  // The name starts with the visible text (WCAG 2.5.3 Label in Name), then says what the control sets.
  const visible = $derived(current?.label ?? value);
  let open = $state(false);
  const close = () => (open = false);
  // Only a request that arrives after this mounted opens it: a chooser that mounts again (model change, layout switch) must not open by itself.
  let seen = untrack(() => openSeq);
  let byCommand = false;
  $effect(() => {
    if (openSeq !== undefined && openSeq !== seen) untrack(() => ((seen = openSeq), (byCommand = true), (open = !disabled)));
  });
  const closeFocus = focusHandler(() => (byCommand ? returnFocus?.() : true));
  const groups = $derived(runs(items));
</script>

{#snippet foot()}{@render footer?.(close)}{/snippet}
{#snippet row(i: ChooserItem<T>)}
  <SelectItem value={i.value} label={i.label} title={i.description} class="h-7 cursor-pointer gap-2 rounded-sm py-0 pr-8 pl-3 font-normal pointer-coarse:h-11 data-[selected]:font-medium data-[selected]:**:text-info!">
    {i.label}
  </SelectItem>
{/snippet}

<!-- Only the user's pick or typeahead changes the value. The parent owns it: a change it refuses, or has not taken yet, shows nowhere. -->
<Select items={items.map((i) => ({ value: i.value, label: i.label }))} bind:open bind:value={() => value as string, () => {}} {disabled} onValueChange={(v) => v !== "" && v !== value && onChange(v as T)}>
  <SelectTrigger aria-label={`${visible}, ${label}`} title={`${label}: ${current?.label ?? value}`} data-testid={testId} onpointerdown={() => (byCommand = false)} class="{GHOST} min-w-0 {className}">
    {#if Icon}<Icon class="size-4" />{/if}
    <SelectValue class="truncate">
      {#snippet children(v)}
        {@const item = items.find((i) => i.value === v)}
        {#if item?.trigger}
          <span><span class={item.trigger.shortClass}>{item.trigger.short}</span><span class={item.trigger.longClass}>{item.trigger.long}</span></span>
        {:else}
          {item?.label ?? v}
        {/if}
      {/snippet}
    </SelectValue>
  </SelectTrigger>
  <!-- OpenCode menu-v2: 2px padding, radius 12 (Select popup); item 28px (44px on touch), padding 0 12px, radius 4; selected item weight 530 in the accent colour. -->
  <SelectContent onCloseAutoFocus={closeFocus} alignItemWithTrigger={false} side="top" align="start" class="max-h-[min(20rem,var(--available-height))] w-auto min-w-44 p-0.5" footer={footer ? foot : undefined}>
    {#each groups as [group, run] (`${group ?? ""}:${run[0]!.value}`)}
      {#if group === undefined}
        {#each run as i (i.value)}{@render row(i)}{/each}
      {:else}
        <SelectGroup class="p-0">
          <SelectLabel class="px-3 py-1 text-xs text-muted-foreground">{group}</SelectLabel>
          {#each run as i (i.value)}{@render row(i)}{/each}
        </SelectGroup>
      {/if}
    {/each}
  </SelectContent>
</Select>
