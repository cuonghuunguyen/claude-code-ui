<script lang="ts">
  import { focusOnMount } from "@/lib/focus-on-mount";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import XIcon from "@lucide/svelte/icons/x";
  import { isImeKey } from "@web/ime.ts";
  import { Button } from "@/components/ui/button";
  import { t as tr } from "@/lib/runes/i18n.svelte";

  /** A list of strings, edited like VS Code's settings UI: a row per entry with Edit and Remove, "Add item" opens an input with OK / Cancel. Every OK saves the whole array. */
  type Props = { id: string; label: string; hint: string; value: string[]; saving: boolean; onSave: (next: string[]) => Promise<void> };
  let { id, label, hint, value, saving, onSave }: Props = $props();

  // index of the entry being edited; value.length = a new entry.
  let at = $state<number>();
  let text = $state("");
  const open = (i: number) => ((at = i), (text = value[i] ?? ""));
  const cancel = () => (at = undefined);
  const commit = async () => {
    const t = text.trim();
    if (at === undefined || t === "") return cancel();
    const next = [...value];
    next[at] = t;
    try {
      await onSave(next);
      at = undefined;
    } catch {}
  };
  const remove = (i: number) => void onSave(value.filter((_, j) => j !== i)).catch(() => {});
  const onkeydown = (e: KeyboardEvent) => {
    if (isImeKey(e)) return;
    if (e.key === "Enter") void commit();
    else if (e.key === "Escape") {
      e.stopPropagation();
      cancel();
    }
  };
  const iconBtn = "flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:size-11";
</script>

{#snippet input()}
  <div class="flex items-center gap-2">
    <input
      {@attach focusOnMount}
      bind:value={text}
      aria-label={label}
      disabled={saving}
      {onkeydown}
      class="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11"
      data-testid={`${id}-input`}
    />
    <Button size="sm" class="cursor-pointer max-md:h-11" disabled={saving} onclick={() => void commit()} data-testid={`${id}-ok`}>OK</Button>
    <Button variant="outline" size="sm" class="cursor-pointer max-md:h-11" disabled={saving} onclick={cancel} data-testid={`${id}-cancel`}>{tr("list.cancel")}</Button>
  </div>
{/snippet}

<div role="group" aria-labelledby={`${id}-label`} class="flex flex-col gap-1 border-t py-2" data-testid={id}>
  <span id={`${id}-label`} class="block text-sm">{label}</span>
  <span id={`${id}-hint`} class="block text-muted-foreground text-xs">{hint}</span>
  <ul class="flex flex-col">
    {#each value as v, i (`${i}:${v}`)}
      <li class="flex items-center gap-1 py-0.5" data-testid={`${id}-item`}>
        {#if at === i}
          <div class="min-w-0 flex-1">{@render input()}</div>
        {:else}
          <span class="min-w-0 flex-1 truncate font-mono text-xs" title={v}>{v}</span>
          <button type="button" aria-label={tr("list.editItem", { item: v })} title={tr("list.edit")} disabled={saving} onclick={() => open(i)} class={iconBtn} data-testid={`${id}-edit`}><PencilIcon class="size-3.5" /></button>
          <button type="button" aria-label={tr("list.removeItem", { item: v })} title={tr("list.remove")} disabled={saving} onclick={() => remove(i)} class={iconBtn} data-testid={`${id}-remove`}><XIcon class="size-3.5" /></button>
        {/if}
      </li>
    {/each}
  </ul>
  {#if at === value.length}
    {@render input()}
  {:else}
    <div>
      <Button variant="outline" size="sm" class="cursor-pointer max-md:h-11" disabled={saving} onclick={() => open(value.length)} data-testid={`${id}-add`}>{tr("list.add")}</Button>
    </div>
  {/if}
</div>
