<script lang="ts">
  // GH-722: the one-time Local history hint in the confirm of Reset hard, stash drop and rollback (recommendation `localHistory`, inline).
  // React `useLocalHistoryHint(trigger, open)`: render it as a child of the dialog.
  import XIcon from "@lucide/svelte/icons/x";
  import { offer } from "@web/recommendations.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  /** `trigger`: the confirm shows the replacing action; `open`: the dialog is open (closing clears the hint). */
  let { trigger, open }: { trigger: boolean; open: boolean } = $props();
  let hint = $state(false);
  $effect(() => {
    if (!open) hint = false;
    else if (trigger && offer("localHistory", {})) hint = true;
  });
</script>

{#if hint}
  <p class="flex items-center gap-2 text-sm" data-testid="rec-local-history">
    <span class="min-w-0 flex-1">{t("rec.localHistory")}</span>
    <button type="button" onclick={() => (hint = false)} aria-label={t("app.toast.dismiss")} class="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:size-11" data-testid="rec-local-history-close">
      <XIcon class="size-4" aria-hidden="true" />
    </button>
  </p>
{/if}
