<script lang="ts">
  import ShieldCheckIcon from "@lucide/svelte/icons/shield-check";
  import type { Part } from "@claude-ui/protocol";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  /** The Assistant asks for more access to a Project (docs/spec.md "Assistant: access"): Approve or Deny; the card always reaches the user, in every permission mode. */
  interface Props {
    part: Extract<Part, { type: "access_request" }>;
    /** Sends the user's answer; rejects with the daemon's error. Undefined: no buttons (the session cannot be answered from here). */
    answer?: (requestId: string, approve: boolean) => Promise<unknown>;
  }

  let { part, answer }: Props = $props();
  let busy = $state(false);
  let error = $state<string>();

  const send = async (approve: boolean) => {
    if (!answer || busy) return;
    busy = true;
    error = undefined;
    try {
      await answer(part.id, approve);
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = false;
    }
  };
</script>

<div class="my-3 flex flex-col gap-2 rounded-lg border bg-card px-3 py-2 text-card-foreground text-sm" data-testid="access-request-card">
  <div class="flex items-center gap-2">
    <ShieldCheckIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    <span class="min-w-0 font-medium [overflow-wrap:anywhere]">{part.side ? t("assistant.access.titleSide", { project: part.project, side: part.side }) : t("assistant.access.title", { project: part.project })}</span>
  </div>
  {#if part.reason}<p class="text-muted-foreground text-xs [overflow-wrap:anywhere]" data-testid="access-request-reason">{part.reason}</p>{/if}
  <p class="text-muted-foreground text-xs [overflow-wrap:anywhere]">{part.cwd}</p>
  {#if part.settled}
    <p class="text-xs {part.approved ? 'text-success' : 'text-muted-foreground'}" data-testid="access-request-result">{t(part.approved ? "assistant.access.approved" : "assistant.access.denied")}</p>
  {:else if answer}
    <div class="flex flex-wrap gap-2">
      <Button type="button" size="sm" disabled={busy} class="max-md:h-11" onclick={() => send(true)} data-testid="access-request-approve">{t("assistant.access.approve")}</Button>
      <Button type="button" size="sm" variant="outline" disabled={busy} class="max-md:h-11" onclick={() => send(false)} data-testid="access-request-deny">{t("assistant.access.deny")}</Button>
    </div>
  {/if}
  {#if error}<p class="text-destructive text-xs" role="alert" data-testid="access-request-error">{error}</p>{/if}
</div>
