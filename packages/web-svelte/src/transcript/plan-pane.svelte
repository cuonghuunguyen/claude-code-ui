<script lang="ts">
  import CircleAlert from "@lucide/svelte/icons/circle-alert";
  import type { SessionView } from "@web/store.ts";
  import { latestPlan, planWaiting } from "@web/viewer.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import MessageResponse from "@/markdown/message-response.svelte";

  /** The approval itself stays in the session: this pane only points to it. */
  interface Props {
    view: SessionView | undefined;
    /** Main tab: "Plan · <title>"; dock: "Plan". */
    label: string;
    onGoToRequest: () => void;
    /** The session's subscribe failed: no view will come on its own. */
    failed?: boolean;
  }

  let { view, label, onGoToRequest, failed }: Props = $props();
  const plan = $derived(view && latestPlan(view));
  const waiting = $derived(view ? planWaiting(view) : false);
</script>

{#if !view}
  {#if failed}
    <p class="m-auto text-muted-foreground text-sm" data-testid="plan-failed">{t("session.planPane.failed")}</p>
  {:else}
    <p class="m-auto text-muted-foreground text-sm">{t("session.planPane.loading")}</p>
  {/if}
{:else if !plan}
  <p class="m-auto text-muted-foreground text-sm" data-testid="plan-empty">{t("session.planPane.empty")}</p>
{:else}
  <section data-testid="plan-pane" aria-label={label} tabindex="-1" class="flex min-h-0 flex-1 flex-col outline-none">
    {#if waiting}
      <div role="status" data-testid="plan-waiting" class="flex flex-wrap items-center gap-2 border-b bg-muted px-3 py-2 text-sm">
        <CircleAlert aria-hidden="true" class="size-4 shrink-0 text-warning" />
        <span class="min-w-0 flex-1">{t("session.planPane.waiting")}</span>
        <Button type="button" size="sm" variant="outline" class="max-md:h-11 pointer-coarse:h-11" data-testid="plan-go-to-request" onclick={onGoToRequest}>
          {t("session.planPane.goTo")}
        </Button>
      </div>
    {/if}
    <div class="min-h-0 flex-1 overflow-auto p-3">
      <MessageResponse children={plan} />
    </div>
  </section>
{/if}
