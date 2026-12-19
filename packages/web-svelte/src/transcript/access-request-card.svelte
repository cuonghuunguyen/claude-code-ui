<script lang="ts">
  import ShieldCheckIcon from "@lucide/svelte/icons/shield-check";
  import { assistantProviderLabel, type Part } from "@claude-ui/protocol";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  /** The Assistant asks for more access to a Project (docs/spec.md "Assistant: access"): Approve or Deny; the card always reaches the user, in every permission mode. */
  interface Props {
    part: Extract<Part, { type: "access_request" }>;
    /** Sends the user's answer; rejects with the daemon's error. Undefined: no buttons (the session cannot be answered from here). */
    answer?: (requestId: string, approve: boolean, items?: string[]) => Promise<unknown>;
  }

  let { part, answer }: Props = $props();
  let busy = $state(false);
  let error = $state<string>();

  // A card with items (GH-1288): one tickable row per project.
  const items = $derived(part.items);
  let ticked = $state<Record<string, boolean>>({});
  const isTicked = (id: string) => ticked[id] ?? true;
  const tickedIds = $derived((items ?? []).filter((it) => isTicked(it.id)).map((it) => it.id));

  const send = async (approve: boolean, only?: string[]) => {
    if (!answer || busy) return;
    busy = true;
    error = undefined;
    try {
      await answer(part.id, approve, only);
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
    <span class="min-w-0 font-medium [overflow-wrap:anywhere]">{items ? t("assistant.access.titleMany", { count: items.length }) : part.side ? t("assistant.access.titleSide", { project: part.project, side: part.side }) : t("assistant.access.title", { project: part.project })}</span>
  </div>
  {#if part.provider && part.provider !== "claude"}<p class="text-xs" data-testid="access-request-provider">{t("assistant.access.provider", { provider: assistantProviderLabel(part.provider) })}</p>{/if}
  {#if part.reason}<p class="text-muted-foreground text-xs [overflow-wrap:anywhere]" data-testid="access-request-reason">{part.reason}</p>{/if}
  {#if items}
    <ul class="flex flex-col rounded-md border" data-testid="access-request-rows">
      {#each items as it (it.id)}
        <li class="px-2 py-1.5">
          {#if part.settled}
            <div class="flex flex-wrap items-center gap-x-2" data-testid="access-request-row-result">
              <span class="font-medium [overflow-wrap:anywhere]">{it.project}</span>
              {#if it.side}<span class="rounded bg-muted px-1.5 text-xs">{it.side}</span>{/if}
              {#if it.error}<span class="text-destructive text-xs">{it.error}</span>
              {:else}<span class="text-xs {it.approved ? 'text-success' : 'text-muted-foreground'}">{t(it.approved ? "assistant.access.approved" : "assistant.access.denied")}</span>{/if}
            </div>
          {:else}
            <label class="flex cursor-pointer items-start gap-2 max-md:min-h-11">
              <input type="checkbox" class="mt-0.5 size-4 shrink-0 accent-primary" checked={isTicked(it.id)} onchange={(e) => (ticked[it.id] = e.currentTarget.checked)} disabled={busy || !answer} data-testid="access-request-row" />
              <span class="flex min-w-0 flex-col">
                <span class="flex flex-wrap items-center gap-1.5">
                  <span class="font-medium [overflow-wrap:anywhere]">{it.project}</span>
                  {#if it.side}<span class="rounded bg-muted px-1.5 text-xs">{it.side}</span>{/if}
                </span>
                <span class="text-muted-foreground text-xs [overflow-wrap:anywhere]">{it.cwd}</span>
              </span>
            </label>
          {/if}
        </li>
      {/each}
    </ul>
    {#if !part.settled && answer}
      <div class="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy || !tickedIds.length} class="max-md:h-11" onclick={() => send(true, tickedIds)} data-testid="access-request-approve">{t("assistant.access.approveTicked")}</Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} class="max-md:h-11" onclick={() => send(false)} data-testid="access-request-deny">{t("assistant.access.denyAll")}</Button>
      </div>
    {/if}
  {:else}
  <p class="text-muted-foreground text-xs [overflow-wrap:anywhere]">{part.cwd}</p>
  {#if part.settled}
    <p class="text-xs {part.approved ? 'text-success' : 'text-muted-foreground'}" data-testid="access-request-result">{t(part.approved ? "assistant.access.approved" : "assistant.access.denied")}</p>
  {:else if answer}
    <div class="flex flex-wrap gap-2">
      <Button type="button" size="sm" disabled={busy} class="max-md:h-11" onclick={() => send(true)} data-testid="access-request-approve">{t("assistant.access.approve")}</Button>
      <Button type="button" size="sm" variant="outline" disabled={busy} class="max-md:h-11" onclick={() => send(false)} data-testid="access-request-deny">{t("assistant.access.deny")}</Button>
    </div>
  {/if}
  {/if}
  {#if error}<p class="text-destructive text-xs" role="alert" data-testid="access-request-error">{error}</p>{/if}
</div>
