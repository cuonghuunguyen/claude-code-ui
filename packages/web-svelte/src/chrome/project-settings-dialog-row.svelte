<script lang="ts">
  import type { Snippet } from "svelte";
  import RotateCcwIcon from "@lucide/svelte/icons/rotate-ccw";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { Change, Ids, Ui } from "./project-settings-dialog.types.ts";

  /** One row: label, hint, control, status and reset. `set`: the Project sets this field. `warning`: why the value does not work now. */
  type Props = { ui: Ui; id: string; label: string; hint: string; set: boolean; reset: Change; warning?: string; children: Snippet<[Ids]> };
  let { ui, id, label, hint, set, reset, warning, children }: Props = $props();

  const message = $derived(ui.error?.id === id ? ui.error.message : undefined);
  const describedBy = $derived(`${id}-hint${warning ? ` ${id}-warning` : ""}${message ? ` ${id}-error` : ""}`);
</script>

<div class="flex flex-col gap-1 border-t py-2" data-testid={id} data-set={set ? "project" : "global"}>
  <div class="flex gap-3 max-md:flex-col max-md:gap-1">
    <div class="min-w-0 flex-1">
      <span id={`${id}-label`} class="block text-sm">{label}</span>
      <span id={`${id}-hint`} class="block text-muted-foreground text-xs">{hint}</span>
      {#if warning}<span id={`${id}-warning`} class="block text-warning text-xs" data-testid={`${id}-warning`}>{warning}</span>{/if}
    </div>
    <div class="flex items-center gap-2 max-md:w-full">
      {@render children({ labelId: `${id}-label`, describedBy })}
      <span class={`w-12 shrink-0 text-xs ${set ? "font-medium text-foreground" : "text-muted-foreground"}`} data-testid={`${id}-status`}>{set ? t("projectSettings.project") : t("projectSettings.global")}</span>
      <button
        type="button"
        disabled={!set || ui.busy}
        onclick={() => void ui.save(id, reset)}
        aria-label={t("projectSettings.reset", { field: label })}
        title={t("projectSettings.reset", { field: label })}
        class={`grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-faint outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:size-11 ${set ? "" : "invisible"}`}
        data-testid={`${id}-reset`}
        tabindex={set ? 0 : -1}
      >
        <RotateCcwIcon class="size-4" aria-hidden="true" />
      </button>
    </div>
  </div>
  {#if message}
    <p role="alert" id={`${id}-error`} class="text-destructive text-xs" data-testid={`${id}-error`}>{message}</p>
  {/if}
</div>
