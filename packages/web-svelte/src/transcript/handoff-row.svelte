<script lang="ts">
  import { HANDOFF_TAG } from "@claude-ui/protocol";
  import ArrowRightLeft from "@lucide/svelte/icons/arrow-right-left";
  import { displayTitle } from "@web/sessions.ts";
  import { QuickCompactSourceContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";

  /** The handoff turn's folded prompt in the source session (GH-725): one line, and the link to the session it continued in. The agent's reply stays a normal message below. */
  let { text, sessionId }: { text: string; sessionId: string } = $props();
  const source = QuickCompactSourceContext.get();
  const id = $derived(HANDOFF_TAG.exec(text.split("\n")[0] ?? "")?.[1]);
  const to = $derived(id ? source?.link?.(sessionId, id) : undefined);
  const target = $derived(to ? displayTitle(source?.title(to.sessionId) ?? to.title ?? t("app.continue.onUntitled")) : undefined);
</script>

<div class="my-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border bg-card px-3 py-2 text-card-foreground text-sm" data-testid="handoff-row">
  <ArrowRightLeft class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
  <span class="text-muted-foreground">{t("app.continue.handoffRowPlain")}</span>
  {#if to}
    <button type="button" class="min-w-0 cursor-pointer text-left text-primary underline-offset-2 hover:underline max-md:min-h-11 [overflow-wrap:anywhere]" onclick={() => source?.open(to.sessionId)} data-testid="continued-on">
      {t("app.continue.on", { side: to.sideLabel, title: target ?? "" })}
    </button>
  {:else}
    <span class="text-muted-foreground text-xs" data-testid="handoff-not-sent">{t("app.continue.notSent")}</span>
  {/if}
</div>
