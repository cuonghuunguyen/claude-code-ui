<script lang="ts">
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { Ids, Option, Ui } from "./project-settings-dialog.types.ts";

  /** Select whose first option is "Global (<value>)" = unset. */
  type Props = { ui: Ui; id: string; value: string | undefined; globalValue: string; options: Option[]; onChange: (v: string | undefined) => void; p: Ids };
  let { ui, id, value, globalValue, options, onChange, p }: Props = $props();

  const GLOBAL = "__global__";
  const CONTROL = "w-44 max-md:w-full";
  const shown = $derived(value ?? GLOBAL);
  const label = (v: string) => (v === GLOBAL ? t("projectSettings.globalValue", { value: globalValue }) : (options.find((x) => x.value === v)?.label ?? v));
  const items = $derived([{ value: GLOBAL, label: label(GLOBAL) }, ...options]);
</script>

<Select value={shown} onValueChange={(v) => v && v !== shown && onChange(v === GLOBAL ? undefined : v)} disabled={ui.busy} {items}>
  <SelectTrigger aria-labelledby={p.labelId} aria-describedby={p.describedBy} data-testid={`${id}-select`} class={`${CONTROL} max-md:data-[size=default]:h-11`}>
    <SelectValue>
      {#snippet children(v)}{label(v ?? "")}{/snippet}
    </SelectValue>
  </SelectTrigger>
  <SelectContent>
    {#each items as x (x.value)}
      <SelectItem value={x.value} label={x.label} data-testid={`${id}-${x.value}`}>{x.label}</SelectItem>
    {/each}
  </SelectContent>
</Select>
