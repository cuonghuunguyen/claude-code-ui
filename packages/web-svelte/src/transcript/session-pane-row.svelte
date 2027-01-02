<script lang="ts">
  import BotIcon from "@lucide/svelte/icons/bot";
  import RotateCcwIcon from "@lucide/svelte/icons/rotate-ccw";
  import UsersIcon from "@lucide/svelte/icons/users";
  import { ASSISTANT_NOTICE, capabilitiesOf, continuedOf, PEER_LINK, peerMessageOf, quickCompactOf, type Discussion, type DiscussionPoint, type Part, type RewindMode, type RewindPreview, type SessionInfo, type Settings } from "@claude-ui/protocol";
  import { markFields, markOf, staleTurns, type ReplyFields } from "@web/back-marks.ts";
  import { carriedOf, discussionsOfPart, foldedTag, openDiscussion, pointTag, questionOf } from "@web/discussions.ts";
  import { scheduledPromptOf } from "@claude-ui/protocol";
  import { fromAssistant } from "@web/assistant-requests.ts";
  import { splitUploads } from "@web/mentions.ts";
  import { stripPasted } from "@web/pasted-text.ts";
  import type { SignalItem } from "@web/signal.ts";
  import { awaitingPermission, turnText, type SessionView } from "@web/store.ts";
  import { MessageAction, MessageActions } from "@/components/ai-elements/message";
  import { t } from "@/lib/runes/i18n.svelte";
  import BackButton from "./back-panel-back-button.svelte";
  import BackPanel from "./back-panel.svelte";
  import BriefRow from "./back-panel-brief-row.svelte";
  import DiscussButton from "./discuss-button.svelte";
  import { discussionParts } from "./discussion-parts.svelte";
  import PeerMessage from "./peer-message.svelte";
  import QuickCompactCard from "./quick-compact-card.svelte";
  import ContinuedCard from "./continued-card.svelte";
  import HandoffRow from "./handoff-row.svelte";
  import QuoteAction from "./quote-button-quote-action.svelte";
  import FoldRow from "./signal-fold.svelte";
  import { goTo } from "./session-pane.svelte.ts";
  import { noticeMarker } from "./session-pane.ts";
  import UnsupportedAction from "./session-pane-unsupported-action.svelte";
  import PartView from "./timeline-part-view.svelte";
  import RewindPanel from "./timeline-rewind-panel.svelte";
  import CopyAction from "./timeline-copy-action.svelte";
  import Timeline from "./timeline.svelte";
  import UserMessage from "./timeline-user-message.svelte";
  import { resultOf } from "./timeline.ts";
  import ContextGroup from "./tool-card-context-group.svelte";
  import type { BackRequest } from "./session-pane.types.ts";

  type UserTextPart = Extract<Part, { type: "user_text" }>;
  interface Props {
    item: SignalItem;
    index: number;
    /** The items shown (after signal folding and brief folding): the row looks at its next item and its turn. */
    items: SignalItem[];
    session: SessionInfo;
    view: SessionView;
    coordinator?: boolean;
    turnRunning: boolean;
    /** The answer of each folded brief or outcome prompt (back-marks `foldBriefTurns`). */
    answers: Map<string, string>;
    /** The turn-end replies by part id (back-marks `turnReplies`). */
    replies: Map<string, ReplyFields>;
    /** Discussion mode: undefined where the session cannot fork. */
    discussion?: { request: (m: Record<string, unknown>) => Promise<unknown>; onStart: (d: { partId: string; title: string; reply: string }) => void; onOpenPoint: (p: DiscussionPoint) => void };
    discussionsAll: Settings["discussion"]["byOwner"];
    backMarks: Settings["back"]["marks"];
    onBack?: BackRequest;
    onNotice?: (message: string) => void;
    /** The user message whose rewind panel is open. */
    rewinding?: string;
    onRewinding: (id?: string) => void;
    onRewindPreview: (userMessageId: string) => Promise<RewindPreview>;
    onRewindRun: (prompt: UserTextPart, mode: RewindMode) => Promise<void>;
  }

  let { item, index, items, session, view, coordinator, turnRunning, answers, replies, discussion, discussionsAll, backMarks, onBack, onNotice, rewinding, onRewinding, onRewindPreview, onRewindRun }: Props = $props();

  // A finished turn (not running; the next top-level item is a prompt, or it is the last) ends with Copy response, with or without a usage footer: a restored transcript has none.
  const copyText = $derived.by(() => {
    const next = items[index + 1];
    return (next ? next.kind === "part" && (next.part.type === "user_text" || next.part.type === "bash") : !turnRunning && !view.externalTurn) ? turnText(items, index) : "";
  });
  const part = $derived(item.kind === "part" ? item.part : undefined);
  const mark = $derived(part?.type === "assistant_text" ? markOf(backMarks, session.id, part.id) : undefined);
  const discussed = $derived(part?.type === "assistant_text" && discussion ? discussionsOfPart(discussionsAll, session.id, part.id) : []);
  // A turn-end reply of a session that can fork carries its Points' highlights and takes a selection as a Point (`data-discuss-part`).
  const replyD = $derived(part?.type === "assistant_text" && discussion ? replies.get(part.id) : undefined);
  const reply = $derived(copyText && onBack ? markFields(items, index) : undefined);
  const openD = $derived(discussion ? openDiscussion(discussionsAll, session.id) : undefined);
  const caps = $derived(capabilitiesOf(session));
</script>

{#snippet row()}
  {#if item.kind === "fold"}
    <FoldRow id={item.id} calls={item.calls}>
      <Timeline {view} items={item.items} />
    </FoldRow>
  {:else if item.kind === "context"}
    <ContextGroup calls={item.calls} result={(c) => resultOf(view, c)} awaiting={(c) => awaitingPermission(view).has(c.toolUseId)} />
  {:else if item.part.type === "user_text" && coordinator && noticeMarker(item.part.text)}
    <div class="flex {index ? 'mt-3' : ''}" data-testid="orchestration-notice">
      <span class="inline-flex max-w-full items-center gap-1.5 rounded-full bg-secondary px-2 py-0.5 text-muted-foreground text-xs">
        {#if item.part.text.startsWith(ASSISTANT_NOTICE)}
          <BotIcon class="size-3.5 shrink-0" aria-hidden="true" />
          <span class="sr-only">{t("assistant.origin.notice")} </span>
        {:else}
          <UsersIcon class="size-3.5 shrink-0" aria-hidden="true" />
          <span class="sr-only">{t("app.prompt.orchestration")} </span>
        {/if}
        <span class="min-w-0 [overflow-wrap:anywhere]">{item.part.text.slice(noticeMarker(item.part.text)!.length).trim()}</span>
      </span>
    </div>
  {:else if item.part.type === "user_text" && peerMessageOf(item.part.text)}
    {@const m = peerMessageOf(item.part.text)!}
    <PeerMessage direction="from" name={m.name} sessionId={m.from} text={m.text} />
  {:else if item.part.type === "user_text" && item.part.text.startsWith(PEER_LINK)}
    <PeerMessage direction="link" text={item.part.text.slice(PEER_LINK.length).trim()} />
  {:else if item.part.type === "user_text" && quickCompactOf(item.part.text)}
    <QuickCompactCard text={item.part.text} />
  {:else if item.part.type === "user_text" && continuedOf(item.part.text)}
    <ContinuedCard text={item.part.text} />
  {:else if item.part.type === "user_text" && foldedTag(item.part.text)}
    {#if foldedTag(item.part.text) === "handoff"}
      <HandoffRow text={item.part.text} sessionId={session.id} />
    {:else if foldedTag(item.part.text) === "outcome"}
      {@const OutcomeRow = discussionParts.current?.OutcomeRow}
      {#if OutcomeRow}<OutcomeRow answer={answers.get(item.part.id)} />{/if}
    {:else if foldedTag(item.part.text) === "discussion"}
      {@const DiscussionRow = discussionParts.current?.DiscussionRow}
      {#if DiscussionRow}<DiscussionRow text={item.part.text} />{/if}
      <!-- The message the user typed with it is a normal bubble; the agent's reply below stays in the timeline. -->
      {#if carriedOf(item.part.text)}
        <UserMessage part={{ ...item.part, id: `${item.part.id}:carry`, text: carriedOf(item.part.text)!, images: [] }} {view} index={index + 1} actions={null} />
      {/if}
    {:else}
      <BriefRow answer={answers.get(item.part.id)} />
    {/if}
  {:else if item.part.type === "user_text"}
    {@const origin = fromAssistant(item.part.text)}
    {@const scheduled = scheduledPromptOf(item.part.text)}
    {@const p = origin !== undefined ? { ...item.part, text: origin } : scheduled ? { ...item.part, text: scheduled.text } : item.part}
    {#snippet actions()}
      <CopyAction text={stripPasted(p.text)} />
      <QuoteAction text={splitUploads(stripPasted(p.text)).text} />
      <!-- No tooltip prop: its trigger renders a button around this button. -->
      {#if caps.rewind}
        <MessageAction class="pointer-coarse:size-11" title={t("app.prompt.rewind")} label={t("app.prompt.rewindLabel")} disabled={turnRunning} onclick={() => onRewinding(rewinding === p.id ? undefined : p.id)}>
          <RotateCcwIcon />
        </MessageAction>
      {:else}
        <UnsupportedAction label={t("app.prompt.rewindLabel")} reason={t("engine.unsupported")}>
          <RotateCcwIcon />
        </UnsupportedAction>
      {/if}
    {/snippet}
    <UserMessage part={pointTag(p.text) ? { ...p, text: questionOf(p.text) } : p} {view} {index} {actions} fromAssistant={origin !== undefined} scheduledBy={scheduled ? (scheduled.task ?? "") : undefined}>
      <!-- Closed while a turn runs: the daemon rejects a rewind until the session is idle. -->
      {#if rewinding === p.id && !turnRunning}
        <RewindPanel cwd={session.cwd} preview={() => onRewindPreview(p.id)} rewind={(mode) => onRewindRun(p, mode)} onCancel={() => onRewinding(undefined)} />
      {/if}
    </UserMessage>
  {:else}
    <PartView part={item.part} {view} />
  {/if}
{/snippet}

<!-- The reply shows at once; the highlights and the selection button come with the Discussion chunk (React Suspense fallback = children). -->
{#if replyD && discussion && discussionParts.current}
  {@const PointAnchor = discussionParts.current.PointAnchor}
  <PointAnchor ownerId={session.id} partId={replyD.partId} title={replyD.title} discussions={discussed} request={(m) => discussion.request({ ...m, sessionId: session.id })} onOpenPoint={(p) => discussion.onOpenPoint(p)} {onNotice}>
    {@render row()}
  </PointAnchor>
{:else}
  {@render row()}
{/if}
{#if mark}
  <BackPanel
    sessionId={session.id}
    {mark}
    stale={staleTurns(view.order.map((id) => view.parts.get(id)!), mark.partId)}
    held={view.queue?.held}
    request={(m) => onBack!(m)}
    {onNotice}
    onRemoved={() => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-back-button="${CSS.escape(mark.partId)}"]`)?.focus())}
  />
{/if}
{#each discussed as d (d.id)}
  {@const DiscussionPanel = discussionParts.current?.DiscussionPanel}
  {#if DiscussionPanel}<DiscussionPanel discussion={d} request={(m) => discussion!.request({ ...m, sessionId: session.id })} onOpenPoint={(p) => discussion!.onOpenPoint(p)} {onNotice} />{/if}
{/each}
{#if copyText}
  <MessageActions class="mt-1">
    <CopyAction text={copyText} label={t("app.prompt.copyResponse")} class="max-md:size-11" />
    {#if reply}
      <BackButton
        partId={reply.partId}
        marked={!!markOf(backMarks, session.id, reply.partId)}
        onMark={() => void onBack!({ type: "back.set", sessionId: session.id, ...reply }).catch((e: Error) => onNotice?.(t("app.back.markFailed", { reason: e.message })))}
        onGo={() => goTo("backPanel", reply.partId)}
      />
    {/if}
    {#if reply && discussion}
      <DiscussButton
        partId={reply.partId}
        points={openD?.partId === reply.partId ? openD.points.length : 0}
        onStart={() => discussion.onStart({ partId: reply.partId, title: reply.title, reply: copyText.slice(0, 4000) })}
        onGo={() => goTo("discussionPanel", reply.partId)}
      />
    {/if}
  </MessageActions>
{/if}
