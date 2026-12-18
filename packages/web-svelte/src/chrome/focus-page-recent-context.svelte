<script lang="ts">
  import { awaitingPermission, timeline, type SessionView } from "@web/store.ts";
  import { foldDescriptions, foldLabel, lastParagraph, signalItems, turnSummary } from "@web/signal.ts";
  import { promptPreview } from "@web/assistant-requests.ts";
  import { toolSummary } from "@web/tools.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    view: SessionView;
  }

  /** The last steps of the session in signal-only form, read-only: the last prompt onward, never the request itself. */
  let { view }: Props = $props();

  const LAST_ITEMS = 6;

  const model = $derived.by(() => {
    const tl = timeline(view);
    const lastTurn = tl.map((i) => i.kind === "part" && i.part.type === "user_text").lastIndexOf(true);
    const turn = tl.slice(Math.max(lastTurn, 0));
    const turnCalls = turn.flatMap((i) => (i.kind === "context" ? i.calls : i.part.type === "tool_call" ? [i.part] : []));
    // The waiting AskUserQuestion repeats the request itself: never part of the context.
    const shown = tl.flatMap((i): typeof tl => {
      if (i.kind === "context") {
        const calls = i.calls.filter((c) => c.tool !== "AskUserQuestion");
        return calls.length ? [{ ...i, calls }] : [];
      }
      return i.part.type === "tool_call" && i.part.tool === "AskUserQuestion" ? [] : [i];
    });
    const awaiting = awaitingPermission(view);
    const all = signalItems(shown, (c) => awaiting.has(c.toolUseId));
    const lastPrompt = all.map((i) => i.kind === "part" && i.part.type === "user_text").lastIndexOf(true);
    const items = all
      .slice(Math.max(lastPrompt, 0))
      .filter((i) => i.kind === "fold" || (i.kind === "part" && ["user_text", "assistant_text", "tool_call", "notice"].includes(i.part.type) && !(i.part.type === "tool_call" && awaiting.has(i.part.toolUseId))))
      .slice(-LAST_ITEMS);
    return { items, summary: turnSummary(turnCalls) };
  });
</script>

{#if !model.items.length}
  <p class="text-muted-foreground text-sm">{t("app.focusPage.noSteps")}</p>
{:else}
  <div class="flex flex-col gap-1.5">
    {#if model.summary}<p class="text-muted-foreground text-xs" data-testid="focus-turn-summary">{model.summary}</p>{/if}
    <ul class="flex flex-col gap-1.5" data-testid="focus-context">
      {#each model.items as item (item.kind === "part" ? item.part.id : item.kind === "fold" ? item.id : "")}
        {#if item.kind === "fold"}
          {@const d = foldDescriptions(item.calls)}
          {#if !d}
            <li class="font-mono text-muted-foreground text-xs">{foldLabel(item.calls)}</li>
          {:else}
            <li class="flex flex-col font-mono text-muted-foreground text-xs">
              {#each d.lines as l, n (n)}<span class="truncate">{l}</span>{/each}
              {#if d.more > 0}<span>{t("app.focusPage.moreCalls", { count: d.more })}</span>{/if}
            </li>
          {/if}
        {:else if item.kind === "part"}
          {@const part = item.part}
          {#if part.type === "user_text"}
            <li class="line-clamp-2 w-fit max-w-full rounded-lg bg-secondary px-2.5 py-1 text-sm [overflow-wrap:anywhere]">{promptPreview(part.text)}</li>
          {:else if part.type === "assistant_text"}
            <li class="line-clamp-4 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{lastParagraph(part.text)}</li>
          {:else if part.type === "tool_call"}
            <li class="truncate font-mono text-destructive text-xs">{part.tool} {toolSummary(part.input)} · {part.status}</li>
          {:else if part.type === "notice"}
            <li class="text-muted-foreground text-xs">{part.text}</li>
          {/if}
        {/if}
      {/each}
    </ul>
  </div>
{/if}
