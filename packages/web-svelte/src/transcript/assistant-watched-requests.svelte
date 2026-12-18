<script lang="ts">
  // Requests of the sessions this Assistant session watches (docs/spec.md "Assistant: origin"): no tool answers them, the user does, here.
  // One attention row per request (the Focus page's row), the picked one (else the oldest) with its answer card below.
  import { engineOf, type SessionListItem } from "@claude-ui/protocol";
  import { rowOfRequest, type Waiting } from "@web/focus.ts";
  import { displayTitle } from "@web/sessions.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import FocusPageAttentionRow from "../chrome/focus-page-attention-row.svelte";
  import { now as ticker } from "../chrome/focus-page.svelte.ts";
  import FocusPageSessionEngine from "../chrome/focus-page-session-engine.svelte";
  import PermissionPanel from "../composer/permission.svelte";
  import type { PermissionAnswer } from "../composer/permission.types.ts";
  import QuestionPanel from "../composer/question.svelte";

  interface Props {
    /** The watched sessions' unsettled requests (`watchedRequests`), in the Focus order. */
    waiting: Waiting[];
    list: SessionListItem[];
    onRespond: (requestId: string, answer: PermissionAnswer) => void;
    onAnswer: (requestId: string, answers: Record<string, string>, choices?: Record<string, string[]>) => void;
    onOpenSession: (sessionId: string) => void;
  }

  let { waiting, list, onRespond, onAnswer, onOpenSession }: Props = $props();

  const clock = ticker(1000);
  let selected = $state<string>();
  const current = $derived(waiting.find((w) => w.part.id === selected) ?? waiting[0]);
  const sessionOf = (id: string) => list.find((s) => s.id === id);
  const titleOf = (id: string) => displayTitle(sessionOf(id)?.title ?? "") || t("app.focusPage.untitled");
  const rows = $derived(waiting.map((w) => rowOfRequest(w, sessionOf(w.sessionId)?.cwd ?? "")));
  const session = $derived(current && sessionOf(current.sessionId));
  // The engine of the current request's session; Claude Code when the session is not in the list.
  const engine = $derived(session ? engineOf(session) : "claude");
</script>

{#if current}
  <section class="flex max-h-[50dvh] flex-col gap-1.5 overflow-y-auto rounded-lg border bg-card p-2" aria-label={t("assistant.origin.watchedLabel")} data-testid="assistant-watched-requests">
    <h2 class="px-1 font-medium text-muted-foreground text-xs" data-testid="assistant-watched-heading">{t("assistant.origin.watched", { count: waiting.length })}</h2>
    <ul class="flex flex-col gap-1">
      {#each rows as r (r.id)}
        <li><FocusPageAttentionRow row={r} title={titleOf(r.sessionId)} now={clock.current} selected={r.id === current.part.id} onSelect={() => (selected = r.id)} onAct={() => onOpenSession(r.sessionId)} /></li>
      {/each}
    </ul>
    {#key current.part.id}
      {@const part = current.part}
      {#if part.type === "permission_request"}
        <FocusPageSessionEngine {engine}>
          <PermissionPanel {part} tier={part.tier ?? "high"} onRespond={(a) => onRespond(part.requestId, a)} />
        </FocusPageSessionEngine>
      {:else}
        <QuestionPanel {part} onAnswer={(a, c) => onAnswer(part.requestId, a, c)} />
      {/if}
    {/key}
    <Button type="button" variant="ghost" size="sm" class="w-fit max-md:h-11 pointer-coarse:h-11" onclick={() => onOpenSession(current.sessionId)} data-testid="assistant-watched-open">
      {t("app.focusPage.openSession")}
    </Button>
  </section>
{/if}
