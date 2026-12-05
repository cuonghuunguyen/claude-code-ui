<script lang="ts">
  // Allow and retry (GH-711): a text button (the action needs words), 44 px high below md.
  import { t } from "@/lib/runes/i18n.svelte";

  let { allowed, pending, onClick }: { allowed: boolean; pending: boolean; onClick: () => void } = $props();
</script>

<button
  type="button"
  data-testid="allow-and-retry"
  disabled={allowed || pending}
  aria-busy={pending}
  onclick={onClick}
  class="flex h-7 shrink-0 cursor-pointer items-center rounded-md border px-2 text-xs font-medium text-foreground outline-none hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-info disabled:cursor-default disabled:opacity-50 max-md:min-h-11 pointer-coarse:min-h-11"
>
  {allowed ? t("session.toolCard.allowedOnce") : t("session.toolCard.allowAndRetry")}
</button>
