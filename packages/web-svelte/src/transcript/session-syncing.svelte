<script lang="ts">
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import { t } from "@/lib/runes/i18n.svelte";

  /** A catch-up shorter than this shows nothing (no flash on a quick reconnect). */
  const SHOW_AFTER_MS = 300;

  interface Props {
    /** The session's reply or replay after a reconnect is still on its way (GH-1192). */
    syncing: boolean;
    class?: string;
  }

  let { syncing, class: className = "" }: Props = $props();
  let shown = $state(false);
  $effect(() => {
    if (!syncing) {
      shown = false;
      return;
    }
    const timer = setTimeout(() => (shown = true), SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  });
</script>

<!-- The status region stays mounted: a live region announces what appears inside it. -->
<span role="status" aria-live="polite" class={className}>
  {#if shown}
    <span class="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground" data-testid="session-syncing">
      <RefreshCwIcon aria-hidden="true" class="size-3 animate-spin motion-reduce:animate-none" />
      {t("session.syncing")}
    </span>
  {/if}
</span>
