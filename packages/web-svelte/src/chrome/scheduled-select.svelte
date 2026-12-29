<script lang="ts">
  // A choice of the Scheduled form. With `unset`, the first option is "not set" (value undefined).
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

  type Option = { value: string; label: string; detail?: string; disabled?: boolean };
  type Props = { id: string; labelId: string; describedBy?: string; invalid?: boolean; value: string | undefined; options: Option[]; unset?: string; onChange: (v: string | undefined) => void };
  let { id, labelId, describedBy, invalid, value, options, unset, onChange }: Props = $props();

  const UNSET = "__unset__";
  const items = $derived<Option[]>(unset === undefined ? options : [{ value: UNSET, label: unset }, ...options]);
  const shown = $derived(value ?? (unset === undefined ? "" : UNSET));
  const label = (v: string) => items.find((x) => x.value === v)?.label ?? v;
</script>

<Select value={shown} onValueChange={(v) => v && v !== shown && onChange(v === UNSET ? undefined : v)} {items}>
  <SelectTrigger {id} aria-labelledby={labelId} aria-describedby={describedBy} aria-invalid={invalid || undefined} data-testid="{id}-select" class="w-full min-w-0 max-md:data-[size=default]:h-11 pointer-coarse:data-[size=default]:h-11">
    <SelectValue>
      {#snippet children(v)}<span class="truncate">{label(v ?? "")}</span>{/snippet}
    </SelectValue>
  </SelectTrigger>
  <SelectContent class="max-w-[calc(100vw-2rem)]">
    {#each items as x (x.value)}
      <SelectItem value={x.value} label={x.label} disabled={x.disabled} class="max-md:min-h-11" data-testid="{id}-{x.value}">
        <span class="flex min-w-0 flex-col">
          <span class="truncate">{x.label}</span>
          {#if x.detail}<span class="truncate text-muted-foreground text-xs">{x.detail}</span>{/if}
        </span>
      </SelectItem>
    {/each}
  </SelectContent>
</Select>
