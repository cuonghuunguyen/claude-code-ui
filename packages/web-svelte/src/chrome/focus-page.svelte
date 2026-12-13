<script lang="ts">
  import { untrack } from "svelte";
  import { engineOf, type SessionListItem, type Worktree, type BackMark, type Discussion } from "@claude-ui/protocol";
  import ArrowLeft from "@lucide/svelte/icons/arrow-left";
  import ArrowRight from "@lucide/svelte/icons/arrow-right";
  import Check from "@lucide/svelte/icons/check";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import CircleAlert from "@lucide/svelte/icons/circle-alert";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import type { SessionView } from "@web/store.ts";
  import { answeredLabel, backRows, attentionRows, BLOCKING, capRows, discussionRows, focusSubtitle, KIND_LABEL, loadFocusCollapsed, nestRows, nextWaiting, QUIET_SHOWN_MS, quietLabel, rowTodos, saveFocusCollapsed, waitLabel, workingRows, type AttentionRow, type FocusGroup, type Waiting, type WorkingRow } from "@web/focus.ts";
  import { loadDraft, saveDraft } from "@web/drafts.ts";
  import { announceDraft, flushDrafts } from "@web/use-draft.ts";
  import { keyLabels } from "@web/shortcuts.ts";
  import { displayTitle, timeAgo, worktreeName } from "@web/sessions.ts";
  import { projectName } from "@web/tabs.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import { keymap } from "@/lib/runes/keymap.svelte";
  import { hold } from "@/lib/runes/lifecycle.svelte";
  import PermissionPanel from "../composer/permission.svelte";
  import type { PermissionAnswer } from "../composer/permission.types.ts";
  import QuestionPanel from "../composer/question.svelte";
  import { now as ticker } from "./focus-page.svelte.ts";
  import FocusPageAttentionRow from "./focus-page-attention-row.svelte";
  import FocusPageBackRow from "./focus-page-back-row.svelte";
  import FocusPageDiscussionRow from "./focus-page-discussion-row.svelte";
  import FocusPageRecentContext from "./focus-page-recent-context.svelte";
  import FocusPageSessionEngine from "./focus-page-session-engine.svelte";
  import FocusPageTaskList from "./focus-page-task-list.svelte";
  import TabsBarProjectAvatar from "./tabs-bar-project-avatar.svelte";

  interface Props {
    list: SessionListItem[];
    views: Record<string, SessionView | undefined>;
    worktrees: Record<string, Worktree[]>;
    /** Requests waiting, oldest first (focus.ts waitingRequests). */
    waiting: Waiting[];
    /** The selected row's id (a request's part id, else `${kind}:${sessionId}`); the first waiting request when it is absent or gone. */
    selected?: string;
    onSelect: (requestId: string | undefined) => void;
    onRespond: (requestId: string, answer: PermissionAnswer) => void;
    onAnswer: (requestId: string, answers: Record<string, string>) => void;
    onOpenSession: (sessionId: string) => void;
    /** Sessions with an unseen finish or error (unread.ts). */
    unread: ReadonlySet<string>;
    /** Last activity of a session (ms): the last live event this browser saw, else the list's. */
    activity: (sessionId: string) => number;
    onCancelContinue: (sessionId: string) => void;
    /** GH-622 "Come back to": the Back marks per session, Open of one (scrolls to its reply), and back.set for Snooze and Dismiss. */
    marks?: Record<string, BackMark[]>;
    onOpenBack?: (sessionId: string, partId: string) => void;
    onBack?: (m: Record<string, unknown>) => Promise<unknown>;
    /** GH-1117 "Discussions": the Discussions per session, Open of one (scrolls to its panel), and discussion.end / discussion.update for End and Send update. */
    discussions?: Record<string, Discussion[]>;
    onOpenDiscussion?: (sessionId: string, partId: string) => void;
    onDiscussion?: (m: Record<string, unknown>) => Promise<unknown>;
  }

  let { list, views, worktrees, waiting, selected, onSelect, onRespond, onAnswer, onOpenSession, unread, activity, onCancelContinue, marks, onOpenBack, onBack, discussions, onOpenDiscussion, onDiscussion }: Props = $props();

  /** A request answered while the page was shown: its row shrinks to one line until the page is left. */
  type Answered = { id: string; sessionId: string; since: number; label: string };
  type SectionKey = "needs" | "working" | "finished";
  type Item = AttentionRow | WorkingRow;

  const clock = ticker(1000);
  const now = $derived(clock.current);
  let expanded = $state<Record<SectionKey, boolean>>({ needs: false, working: false, finished: false });
  const titleOf = (id: string) => displayTitle(list.find((s) => s.id === id)?.title || "") || t("app.focusPage.untitled");

  // Rows answered while this page is shown, anywhere (here or in the session): one line each until the page is left.
  let answered = $state.raw<Answered[]>([]);
  let previous = untrack(() => waiting);
  $effect(() => {
    const current = waiting;
    untrack(() => {
      const gone = previous.filter((p) => !current.some((w) => w.part.id === p.part.id));
      previous = current;
      if (!gone.length) return;
      const a = answered;
      answered = [
        ...a,
        ...gone.flatMap((g) => {
          const part = views[g.sessionId]?.parts.get(g.part.id);
          return part && (part.type === "permission_request" || part.type === "question") && part.settled && !a.some((x) => x.id === g.part.id)
            ? [{ id: g.part.id, sessionId: g.sessionId, since: g.since, label: answeredLabel(part, list.find((s) => s.id === g.sessionId)?.cwd) }]
            : [];
        }),
      ];
    });
  });

  const input = $derived({ list, views, waiting, unread, activity, now });
  const attention = $derived(attentionRows(input));
  const working = $derived(workingRows(input, attention));
  const requestRows = $derived(attention.filter((r) => r.request));
  const current = $derived(attention.find((r) => r.id === selected) ?? requestRows[0]);
  const req = $derived(current?.request ? waiting.find((w) => w.part.id === current.id) : undefined);

  // Below md one column: the queue, or the detail of a picked row with a way back.
  let detail = $state(untrack(() => !!selected));
  let prevSelected = untrack(() => selected);
  $effect.pre(() => {
    const s = selected;
    if (s !== prevSelected) {
      prevSelected = s;
      if (s) detail = true;
    }
  });

  let card = $state<HTMLDivElement | null>(null);
  // After an answer the next request's first action takes the focus, so the keyboard flow goes on.
  let refocus = false;
  $effect(() => {
    void current?.id;
    if (!refocus) return;
    refocus = false;
    card?.querySelector<HTMLElement>("form input[type=radio], form input[type=checkbox], form button:not([data-testid$='-stop'])")?.focus();
  });
  const moveOn = (w: Waiting) => {
    refocus = true;
    const at = waiting.findIndex((x) => x.part.id === w.part.id);
    onSelect((waiting[at + 1] ?? waiting.find((x) => x.part.id !== w.part.id))?.part.id);
  };

  const needs = $derived(
    capRows(
      attention.filter((r) => r.kind !== "finished"),
      expanded.needs,
    ),
  );
  const finished = $derived(
    capRows(
      attention.filter((r) => r.kind === "finished"),
      expanded.finished,
    ),
  );
  const workingShown = $derived(capRows(working, expanded.working));
  const back = $derived(backRows(list, marks ?? {}));
  const talks = $derived(discussionRows(list, discussions ?? {}));
  // The rows are in the displayed order already (kind, then time); the answered lines lead.
  const needsEmpty = $derived(!answered.length && !needs.shown.length);
  const select = (id: string) => {
    detail = true;
    onSelect(id);
  };

  // A row's Cancel continue removes the row (when the daemon confirms): the focus goes to the next row's button, else the previous one, else the heading.
  const shownIds = $derived([...needs.shown.map((r) => r.id), ...finished.shown.map((r) => r.id)]);
  let heading = $state<HTMLHeadingElement | null>(null);
  let page = $state<HTMLDivElement | null>(null);
  let pendingFocus: { id: string; before: string[] } | undefined;
  $effect(() => {
    const ids = shownIds;
    const p = pendingFocus;
    if (!p || ids.includes(p.id)) return;
    pendingFocus = undefined;
    const at = p.before.indexOf(p.id);
    const target = [...p.before.slice(at + 1), ...p.before.slice(0, at).reverse()].find((id) => ids.includes(id));
    const button = target && [...page!.querySelectorAll<HTMLElement>("[data-row-id]")].find((b) => b.dataset.rowId === target);
    (button || heading)?.focus();
  });

  // The suggestion goes into the session's draft (after a blank line when there is one); a box that mounts reads it, a mounted one on the announcement.
  const pickSuggestion = (id: string, text: string) => {
    flushDrafts(); // a mounted box saves what the user typed first
    const d = loadDraft(id);
    saveDraft(id, d ? `${d}\n\n${text}` : text);
    announceDraft(id);
    onOpenSession(id);
  };
  const act = (r: AttentionRow) => {
    if (r.action === "cancel_continue") {
      pendingFocus = { id: r.id, before: shownIds };
      onCancelContinue(r.sessionId);
    } else onOpenSession(r.sessionId);
  };

  // Worker rows nest under their coordinator (the display only; Next waiting keeps the flat order). Folded groups are kept per browser.
  let collapsed = $state.raw(loadFocusCollapsed());
  const fold = (root: string) => {
    const next = new Set(collapsed);
    if (!next.delete(root)) next.add(root);
    collapsed = next;
    saveFocusCollapsed(next, list);
  };
  const needsGroups = $derived(nestRows(needs.shown, list, (r) => r.sessionId));
  const finishedGroups = $derived(nestRows(finished.shown, list, (r) => r.sessionId));
  const workingGroups = $derived(nestRows(workingShown.shown, list, (w) => w.session.id));

  const next = $derived(nextWaiting(waiting, req?.part.id));
  const spec = keymap();
  const nextKey = $derived(spec("focus.next"));
  const keys = $derived(nextKey ? keyLabels(nextKey) : []);
  const session = $derived(current && list.find((s) => s.id === current.sessionId));
  const view = $derived(current && views[current.sessionId]);
  const tasks = $derived(view ? (rowTodos(view).length ? rowTodos(view) : view.lastTodos) : []);
  const n = $derived(waiting.length ? new Set(waiting.map((w) => w.sessionId)).size : 0);
  const opened = hold(() => 1);

  const workerWord = (x: Item) => ("session" in x ? t("app.focusPage.workingKind") : KIND_LABEL[x.kind]);
  const itemKey = (x: Item) => ("session" in x ? x.session.id : x.id);
</script>

{#snippet more(key: SectionKey, count: number)}
  {#if count > 0 || expanded[key]}
    <button type="button" class="mt-1 w-full cursor-pointer rounded-lg px-2.5 py-1.5 text-left text-muted-foreground text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 pointer-coarse:min-h-11" onclick={() => (expanded[key] = !expanded[key])} data-testid="focus-more">
      {expanded[key] ? t("app.focusPage.showLess") : t("app.focusPage.more", { count })}
    </button>
  {/if}
{/snippet}

{#snippet row(r: AttentionRow)}
  <li>
    <FocusPageAttentionRow row={r} title={titleOf(r.sessionId)} {now} selected={r.id === current?.id} onSelect={() => select(r.id)} onAct={() => act(r)} />
    {#if r.suggestion}
      <button type="button" title={r.suggestion} class="mt-1 ml-2.5 flex max-w-[calc(100%-0.625rem)] cursor-pointer items-center rounded-full border px-2.5 py-1 text-left text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 pointer-coarse:min-h-11" onclick={() => pickSuggestion(r.sessionId, r.suggestion!)} data-testid="focus-suggestion">
        <span class="truncate">{t("app.focusPage.nextForYou", { suggestion: r.suggestion })}</span>
      </button>
    {/if}
  </li>
{/snippet}

{#snippet runningRow(w: WorkingRow)}
  {@const s = w.session}
  <li>
    <button type="button" class="flex w-full cursor-pointer flex-col rounded-lg px-2.5 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11" onclick={() => onOpenSession(s.id)} data-testid="focus-running-row">
      <span class="flex items-center gap-2">
        <LoaderCircle class="size-4 shrink-0 animate-spin text-faint motion-reduce:animate-none" aria-hidden="true" />
        <span class="min-w-0 flex-1 truncate">{displayTitle(s.title) || t("app.focusPage.untitled")}</span>
        <span class="shrink-0 text-muted-foreground text-xs">{w.quietMs > QUIET_SHOWN_MS ? quietLabel(w.quietMs) : timeAgo(s.lastActivity, now)}</span>
      </span>
      <span class="truncate pl-6 text-muted-foreground text-xs" data-testid="focus-now">{w.now}</span>
      {#if w.progress}<span class="truncate pl-6 text-muted-foreground text-xs" data-testid="focus-progress">{w.progress}</span>{/if}
    </button>
  </li>
{/snippet}

{#snippet item(x: Item)}
  {#if "session" in x}{@render runningRow(x)}{:else}{@render row(x)}{/if}
{/snippet}

{#snippet groups(gs: FocusGroup<Item>[])}
  {#each gs as g (g.root)}
    {#if !g.workers.length}
      {#each g.own as x (itemKey(x))}{@render item(x)}{/each}
    {:else}
      {@const open = !collapsed.has(g.root)}
      {@const label = t(open ? "app.focusPage.collapseWorkers" : "app.focusPage.expandWorkers", { title: titleOf(g.root) })}
      <li data-testid="focus-group">
        {#if g.own.length}
          <div class="flex items-start gap-1">
            <button type="button" aria-expanded={open} aria-label={label} class="mt-1.5 flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 max-md:min-w-11 pointer-coarse:min-h-11 pointer-coarse:min-w-11" onclick={() => fold(g.root)} data-testid="focus-group-toggle">
              {#if open}<ChevronDown class="size-4" aria-hidden="true" />{:else}<ChevronRight class="size-4" aria-hidden="true" />{/if}
            </button>
            <ul class="flex min-w-0 flex-1 flex-col gap-1.5">
              {#each g.own as x (itemKey(x))}{@render item(x)}{/each}
            </ul>
          </div>
        {:else}
          <button type="button" aria-expanded={open} aria-label={label} class="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 pointer-coarse:min-h-11" onclick={() => fold(g.root)} data-testid="focus-group-toggle">
            {#if open}<ChevronDown class="size-4 shrink-0" aria-hidden="true" />{:else}<ChevronRight class="size-4 shrink-0" aria-hidden="true" />{/if}
            <span class="min-w-0 flex-1 truncate font-medium">{titleOf(g.root)}</span>
            <span class="shrink-0 text-muted-foreground text-xs">{t("app.focusPage.workerKind", { workers: t("app.focusPage.workers", { count: g.workers.length }), kind: workerWord(g.workers[0]!) })}</span>
          </button>
        {/if}
        {#if open}
          <ul class="mt-1 flex flex-col gap-1.5 border-l pl-3 max-md:ml-2" data-testid="focus-workers">
            {#each g.workers as x (itemKey(x))}{@render item(x)}{/each}
          </ul>
        {/if}
      </li>
    {/if}
  {/each}
{/snippet}

<div bind:this={page} class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border bg-card shadow-raised" data-testid="focus-page" data-part="focus-page" data-focus-opened={opened.current ? "" : undefined}>
  <header class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-3">
    <div class="min-w-0 flex-1">
      <h1 bind:this={heading} tabindex="-1" class="font-medium text-base outline-none">{t("app.focusPage.title")}</h1>
      <p class="truncate text-muted-foreground text-sm" data-testid="focus-subtitle">
        {focusSubtitle(attention, working.length)}
      </p>
    </div>
    {#if n > 0}
      <Button type="button" variant="outline" class="max-md:h-11 pointer-coarse:h-11" onclick={() => next && onSelect(next.part.id)} data-testid="focus-next">
        {t("app.focusPage.nextWaiting")}
        <span class="flex gap-0.5 max-md:hidden" aria-hidden="true">
          {#each keys as k (k)}<kbd class="rounded border px-1 font-mono text-[10px]">{k}</kbd>{/each}
        </span>
      </Button>
    {/if}
  </header>
  <div class="grid min-h-0 flex-1 md:grid-cols-[minmax(260px,360px)_1fr]">
    <div class="flex min-h-0 flex-col gap-4 overflow-y-auto border-r p-3 max-md:border-r-0 {detail && current ? 'max-md:hidden' : ''}" data-testid="focus-queue" data-part="focus-queue">
      {#if !needsEmpty}
        <section aria-labelledby="focus-needs">
          <h2 id="focus-needs" class="mb-1.5 px-1 font-medium text-muted-foreground text-xs">{t("app.focusPage.needsYou", { count: attention.filter((r) => r.kind !== "finished").length })}</h2>
          <ul class="flex flex-col gap-1.5">
            {#each answered as a (a.id)}
              <li class="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-muted-foreground text-sm pointer-coarse:min-h-11" data-testid="focus-answered">
                <Check class="size-4 shrink-0 text-success" aria-hidden="true" />
                <span class="min-w-0 flex-1 truncate" title="{titleOf(a.sessionId)}: {a.label}">{a.label}</span>
              </li>
            {/each}
            {@render groups(needsGroups)}
          </ul>
          {@render more("needs", needs.more)}
        </section>
      {:else}
        <section class="px-1 py-6 text-center" data-testid="focus-empty">
          <Check class="mx-auto mb-2 size-6 text-success" aria-hidden="true" />
          <p class="font-medium">{t("app.focusPage.nothingNeedsYou")}</p>
          <p class="text-muted-foreground text-sm">{working.length ? t("app.focusPage.stillWorking") : t("app.focusPage.noneRunning")}</p>
        </section>
      {/if}
      {#if working.length > 0}
        <section aria-labelledby="focus-running">
          <h2 id="focus-running" class="mb-1.5 px-1 font-medium text-muted-foreground text-xs">{t("app.focusPage.working", { count: working.length })}</h2>
          <ul class="flex flex-col gap-1">
            {@render groups(workingGroups)}
          </ul>
          {@render more("working", workingShown.more)}
        </section>
      {/if}
      {#if finished.shown.length > 0}
        <section aria-labelledby="focus-finished">
          <h2 id="focus-finished" class="mb-1.5 px-1 font-medium text-muted-foreground text-xs">{t("app.focusPage.finished", { count: attention.filter((r) => r.kind === "finished").length })}</h2>
          <ul class="flex flex-col gap-1.5">{@render groups(finishedGroups)}</ul>
          {@render more("finished", finished.more)}
        </section>
      {/if}
      {#if talks.length > 0}
        <section aria-labelledby="focus-discussions" data-testid="focus-discussion-list">
          <h2 id="focus-discussions" class="mb-1.5 px-1 font-medium text-muted-foreground text-xs">{t("app.discussion.focusHeading", { count: talks.length })}</h2>
          <ul class="flex flex-col gap-1.5">
            {#each talks as r (`${r.sessionId}:${r.discussion.id}`)}
              <FocusPageDiscussionRow row={r} title={titleOf(r.sessionId)} {now} onOpen={() => onOpenDiscussion?.(r.sessionId, r.discussion.partId)} onAct={(type) => void onDiscussion?.({ type, sessionId: r.sessionId, id: r.discussion.id })?.catch?.(() => {})} />
            {/each}
          </ul>
        </section>
      {/if}
      {#if back.length > 0}
        <section aria-labelledby="focus-back" data-testid="focus-back-list">
          <h2 id="focus-back" class="mb-1.5 px-1 font-medium text-muted-foreground text-xs">{t("app.back.focusHeading", { count: back.length })}</h2>
          <ul class="flex flex-col gap-1.5">
            {#each back as r (`${r.sessionId}:${r.mark.partId}`)}
              <FocusPageBackRow row={r} title={titleOf(r.sessionId)} {now} onOpen={() => onOpenBack?.(r.sessionId, r.mark.partId)} onSet={(extra) => void onBack?.({ type: "back.set", sessionId: r.sessionId, partId: r.mark.partId, title: r.mark.title, ...extra }).catch(() => {})} />
            {/each}
          </ul>
        </section>
      {/if}
    </div>
    <div class="flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto p-4 max-md:p-3 {detail && current ? '' : 'max-md:hidden'}" data-testid="focus-detail">
      {#if current && session}
        <Button type="button" variant="ghost" class="w-fit md:hidden max-md:h-11 pointer-coarse:h-11" onclick={() => (detail = false)} data-testid="focus-back">
          <ArrowLeft />
          {t("app.focusPage.backToQueue")}
        </Button>
        <div class="flex flex-wrap items-center gap-2">
          <TabsBarProjectAvatar cwd={session.cwd} />
          <div class="min-w-0 flex-1">
            <h2 class="truncate font-medium" data-testid="focus-title">{displayTitle(session.title) || t("app.focusPage.untitled")}</h2>
            <p class="truncate text-muted-foreground text-xs" title={session.cwd}>{worktreeName(session.cwd, worktrees) ?? projectName(session.cwd)}</p>
          </div>
          <Button type="button" variant="outline" class="max-md:h-11 pointer-coarse:h-11" onclick={() => onOpenSession(session.id)} data-testid="focus-open-session">
            {t("app.focusPage.openSession")}
            <ArrowRight />
          </Button>
        </div>
        {#if !req}
          <p class="flex items-center gap-1.5 text-xs {BLOCKING.has(current.kind) ? 'text-warning' : 'text-muted-foreground'}" data-testid="focus-kind-line">
            <span class="font-medium">{KIND_LABEL[current.kind]}</span>
            <span class="min-w-0 truncate">{current.reason}</span>
          </p>
        {/if}
        {#if current.action === "cancel_continue"}
          <Button type="button" variant="outline" class="w-fit max-md:h-11 pointer-coarse:h-11" onclick={() => onCancelContinue(session.id)} data-testid="focus-cancel-continue">
            {t("app.focusPage.cancelContinue")}
          </Button>
        {/if}
        {#if tasks.length > 0}<FocusPageTaskList items={tasks} />{/if}
        {#if view}
          <section aria-label={t("app.focusPage.recentContext")}>
            <h3 class="mb-1.5 font-medium text-muted-foreground text-xs">{t("app.focusPage.recentContextHeading")}</h3>
            <FocusPageRecentContext {view} />
          </section>
        {/if}
        {#if req}
          <section class="flex flex-col gap-1.5" aria-label={t("app.focusPage.request")}>
            <p class="flex items-center gap-1.5 text-warning text-xs" data-testid="focus-waiting">
              <CircleAlert class="size-3.5 shrink-0" aria-hidden="true" />
              {t("app.focusPage.waiting", { time: waitLabel(now - req.since) })}
            </p>
            <div bind:this={card}>
              {#if req.part.type === "permission_request"}
                <!-- The card names the session's Engine (GH-1102). -->
                <FocusPageSessionEngine engine={engineOf(session)}>
                  {#key req.part.id}
                    {@const r = req}
                    {@const part = req.part}
                    <PermissionPanel {part} tier={part.tier ?? "high"} onRespond={(a) => (onRespond(part.requestId, a), moveOn(r))} />
                  {/key}
                </FocusPageSessionEngine>
              {:else}
                {#key req.part.id}
                  {@const r = req}
                  {@const part = req.part}
                  <QuestionPanel {part} onAnswer={(a) => (onAnswer(part.requestId, a), moveOn(r))} />
                {/key}
              {/if}
            </div>
          </section>
        {/if}
      {:else}
        <p class="m-auto text-muted-foreground text-sm">{t("app.focusPage.nothingWaiting")}</p>
      {/if}
    </div>
  </div>
</div>
