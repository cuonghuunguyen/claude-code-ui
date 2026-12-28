<script lang="ts">
  // A field of the Scheduled form: a visible label, a hint and the error under the control.
  import type { Snippet } from "svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  type Control = { id: string; labelId: string; describedBy: string | undefined; invalid: boolean };
  type Props = { id: string; label: string; optional?: boolean; hint?: string; error?: string; children: Snippet<[Control]> };
  let { id, label, optional, hint, error, children }: Props = $props();
  const describedBy = $derived([hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined);
</script>

<div class="flex min-w-0 flex-col gap-1">
  <label id="{id}-label" for={id} class="font-medium text-sm">
    {label}
    {#if optional}<span class="font-normal text-muted-foreground">{t("schedule.form.optional")}</span>{/if}
  </label>
  {@render children({ id, labelId: `${id}-label`, describedBy, invalid: !!error })}
  {#if hint}<p id="{id}-hint" class="text-muted-foreground text-xs">{hint}</p>{/if}
  {#if error}<p id="{id}-error" class="text-destructive text-xs [overflow-wrap:anywhere]" data-testid="{id}-error">{error}</p>{/if}
</div>
