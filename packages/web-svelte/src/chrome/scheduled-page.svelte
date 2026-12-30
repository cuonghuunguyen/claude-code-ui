<script lang="ts">
  // The Scheduled page (docs/spec.md "Scheduled page"): the tasks on the left; the selected one, or the form, on the right.
  import { LOCAL_SIDE, type ScheduledRun, type ScheduledTaskRow, type ScheduleFeature, type ScheduleHistoryResult, type ScheduleListResult, type ScheduleSide, type ScheduleTaskResult, type SessionState, type SideInfo } from "@claude-ui/protocol";
  import type { SettingsView } from "@web/settings-projection.ts";
  import ArrowLeft from "@lucide/svelte/icons/arrow-left";
  import CalendarClock from "@lucide/svelte/icons/calendar-clock";
  import Plus from "@lucide/svelte/icons/plus";
  import { tick, untrack } from "svelte";
  import { sortTasks, taskState } from "@web/schedule-form.ts";
  import SessionActionsConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { Button } from "@/components/ui/button";
  import { Skeleton } from "@/components/ui/skeleton";
  import { t } from "@/lib/runes/i18n.svelte";
  import type { ScheduledAsk } from "@/shell/app-types.ts";
  import { now as ticker } from "./focus-page.svelte.ts";
  import ScheduledDetail from "./scheduled-detail.svelte";
  import ScheduledForm, { type ScheduleRunOptions } from "./scheduled-form.svelte";
  import ScheduledTaskRowButton from "./scheduled-task-row.svelte";

  type Props = {
    active: boolean;
    /** Grows with every `schedule.changed` and every reconnect. */
    rev: number;
    connected: boolean;
    request: (m: unknown) => Promise<unknown>;
    /** A session asked for its task, or for a new one in it; `n` tells two asks apart. */
    asked?: ScheduledAsk;
    /** The sessions of a project that a task can run in. */
    sessions: (cwd: string) => { id: string; title: string }[];
    sessionTitle: (id: string) => string | undefined;
    projects: string[];
    /** The Assistant's folder: a task there runs in a new Assistant session. */
    assistantCwd?: string;
    defaultProject: string | undefined;
    sessionState: (id: string) => SessionState | undefined;
    onOpenSession: (id: string) => void;
    awake: SettingsView["computerAwake"];
    onAwakeSettings: () => void;
    onOpenProject: () => void;
    toast: (text: string) => void;
    run: ScheduleRunOptions;
    /** The Side of a project folder. */
    sideOf?: (cwd: string) => string;
    /** The Side as the Hub lists it now. */
    sideInfo?: (id: string) => SideInfo | undefined;
    /** The user's name of a Side. */
    sideName?: (id: string) => string | undefined;
    connect?: (id: string) => void;
  };
  let { active, rev, connected, request, asked, sessions, sessionTitle, projects, assistantCwd, defaultProject, sessionState, onOpenSession, awake, onAwakeSettings, onOpenProject, toast, run, sideOf = () => LOCAL_SIDE, sideInfo = () => undefined, sideName = () => undefined, connect = () => {} }: Props = $props();

  const clock = ticker(15_000);
  const now = $derived(clock.current);

  let tasks = $state.raw<ScheduledTaskRow[]>();
  let features = $state.raw<ScheduleFeature[]>([]);
  let sides = $state.raw<ScheduleSide[]>([]);
  let loadError = $state<string>();
  let actionError = $state.raw<{ id: string; message: string }>();
  let pending = $state(false);
  let selectedId = $state<string>();
  /** The selection came from a session: a missing task is told, not replaced. */
  let fromAsk = $state(false);
  let history = $state.raw<{ id: string; runs: ScheduledRun[] }>();
  /** The open form: `task` absent for a new one. */
  let editing = $state.raw<{ task?: ScheduledTaskRow; n: number; from: boolean; session?: ScheduledAsk["session"] }>();
  let dirty = $state(false);
  let discard = $state.raw<() => void>();
  let deleting = $state.raw<ScheduledTaskRow>();
  /** Below two columns: the detail or the form is over the list. */
  let shown = $state(false);
  let page = $state<HTMLElement>();
  let title = $state<HTMLHeadingElement>();
  let heading = $state<HTMLElement | null>(null);

  const stateOf = (row: ScheduledTaskRow) => {
    const session = row.active?.sessionId;
    return taskState(row, !!session && sessionState(session) === "needs_input", now);
  };
  const sorted = $derived(sortTasks(tasks ?? [], stateOf));
  const selected = $derived(tasks?.find((x) => x.id === selectedId));
  const sideOfRow = (row: ScheduledTaskRow | undefined) => (row?.side ? sides.find((s) => s.side === row.side) : undefined);
  const nameOf = (id: string) => sideName(id) ?? sides.find((s) => s.side === id)?.label ?? id;
  const offline = (row: ScheduledTaskRow | undefined) => sideOfRow(row)?.state === "offline";
  const gone = $derived(!!tasks && fromAsk && !!selectedId && !selected);

  let listSeq = 0;
  let historySeq = 0;
  async function load() {
    const n = ++listSeq;
    try {
      const r = (await request({ type: "schedule.list" })) as ScheduleListResult;
      if (n !== listSeq) return;
      tasks = r.tasks;
      features = r.features;
      sides = r.sides ?? [];
      loadError = undefined;
      if (!fromAsk && !r.tasks.some((x) => x.id === selectedId)) selectedId = sortTasks(r.tasks, stateOf)[0]?.id;
      await loadHistory();
    } catch (e) {
      if (n === listSeq) loadError = (e as Error).message;
    }
  }
  async function loadHistory() {
    const id = selectedId;
    const n = ++historySeq;
    const row = tasks?.find((x) => x.id === id);
    if (!id || !row) return;
    // Its computer is away: the last run of the stored list is all there is.
    if (offline(row)) return void (history = { id, runs: row.last ? [row.last] : [] });
    try {
      const r = (await request({ type: "schedule.history", taskId: id })) as ScheduleHistoryResult;
      if (n === historySeq) history = { id, runs: r.runs };
    } catch {
      // Deleted meanwhile: the list reply says so.
    }
  }
  $effect(() => {
    void [rev, connected];
    if (active && connected) untrack(() => void load());
  });

  /** Runs `then` now, or after the user gave up the changes of the open form. */
  function guard(then: () => void) {
    if (editing && dirty) discard = then;
    else then();
  }
  const closeForm = () => ((editing = undefined), (dirty = false));
  const narrow = () => !!page && page.clientWidth > 0 && page.clientWidth < 672;

  async function select(id: string, ask = false) {
    closeForm();
    actionError = undefined;
    selectedId = id;
    fromAsk = ask;
    shown = true;
    void loadHistory();
    await tick();
    if (narrow()) heading?.focus();
  }
  $effect(() => {
    const a = asked;
    if (a) untrack(() => (a.id ? guard(() => void select(a.id!, true)) : openForm(undefined, a.session)));
  });

  let forms = 0;
  const openForm = (task?: ScheduledTaskRow, session?: ScheduledAsk["session"]) =>
    guard(() => {
      editing = { task, session, n: ++forms, from: shown };
      dirty = false;
      shown = true;
    });
  async function cancel() {
    // Below two columns, back to what the form was opened from.
    shown = !!editing?.from && !!selected;
    closeForm();
    await tick();
    heading?.focus();
    requestAnimationFrame(refocus);
  }
  function upsert(task: ScheduledTaskRow) {
    tasks = tasks?.some((x) => x.id === task.id) ? tasks.map((x) => (x.id === task.id ? task : x)) : [...(tasks ?? []), task];
  }
  async function saved(task: ScheduledTaskRow) {
    toast(t(editing?.task ? "schedule.form.saved" : "schedule.form.created"));
    // A reply of an older load must not put the list back.
    listSeq += 1;
    upsert(task);
    await select(task.id);
    heading?.focus();
    void load();
  }

  async function act(id: string, fn: () => Promise<void>) {
    pending = true;
    actionError = undefined;
    try {
      await fn();
    } catch (e) {
      actionError = { id, message: (e as Error).message };
    } finally {
      pending = false;
      void load();
      // The control that had the focus may be gone (a deleted task, a Resume that a manual task has not).
      await tick();
      requestAnimationFrame(refocus);
    }
  }
  /** Keeps the keyboard focus on the page: the task's heading, else its row, else New task. */
  function refocus() {
    const at = document.activeElement;
    // A closing confirm dialog still holds it.
    if (at && at !== document.body && at.isConnected && !at.closest('[role="alertdialog"]')) return;
    for (const el of [heading, page?.querySelector<HTMLElement>('[data-testid="scheduled-row"]'), page?.querySelector<HTMLElement>('[data-testid="scheduled-new"]')]) {
      el?.focus();
      if (el && document.activeElement === el) return;
    }
  }
  // Opened from the palette or a shortcut, nothing has the focus: the page takes it.
  $effect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => (!document.activeElement || document.activeElement === document.body) && title?.focus());
    return () => cancelAnimationFrame(frame);
  });
  const runNow = (id: string) => act(id, async () => void (await request({ type: "schedule.run", taskId: id })));
  const toggle = (row: ScheduledTaskRow) => act(row.id, async () => upsert(((await request({ type: "schedule.update", taskId: row.id, patch: { enabled: !row.enabled } })) as ScheduleTaskResult).task));
  const remove = (row: ScheduledTaskRow) =>
    act(row.id, async () => {
      await request({ type: "schedule.delete", taskId: row.id });
      listSeq += 1;
      tasks = tasks?.filter((x) => x.id !== row.id);
      // The user may have moved to another task meanwhile.
      if (selectedId !== row.id) return;
      selectedId = sortTasks(tasks ?? [], stateOf)[0]?.id;
      shown = false;
    });

  async function back() {
    const id = selectedId;
    guard(async () => {
      closeForm();
      shown = false;
      await tick();
      page?.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(id ?? "")}"]`)?.focus();
    });
  }

  const SIZE = "max-md:h-11 pointer-coarse:h-11";
</script>

<div bind:this={page} class="@container flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border bg-card shadow-raised" style:display={active ? undefined : "none"} data-testid="scheduled-page">
  <header class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-3">
    <h1 bind:this={title} tabindex="-1" class="min-w-0 flex-1 font-medium text-base outline-none">{t("schedule.title")}</h1>
    {#if !editing}
      <Button type="button" class={SIZE} onclick={() => openForm()} data-testid="scheduled-new"><Plus />{t("schedule.new")}</Button>
    {/if}
    <p class="w-full text-muted-foreground text-sm">
      {t("schedule.awake")}
      {#if awake?.supported && !awake.on}
        <button type="button" class="cursor-pointer rounded underline outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 pointer-coarse:min-h-11" onclick={onAwakeSettings} data-testid="scheduled-awake">{t("schedule.awakeLink")}</button>
        {t("schedule.awakeNote")}
      {/if}
    </p>
  </header>
  <div class="grid min-h-0 flex-1 grid-cols-1 @2xl:grid-cols-[minmax(260px,360px)_1fr]">
    <div class="flex min-h-0 flex-col gap-1 overflow-y-auto border-r p-3 @max-2xl:border-r-0 {shown ? '@max-2xl:hidden' : ''}" style="padding-bottom: var(--assistant-bubble-top, 0.75rem)" data-testid="scheduled-list">
      {#if loadError}
        <div role="alert" class="flex flex-col items-start gap-2 text-sm">
          <p class="text-destructive [overflow-wrap:anywhere]">{loadError}</p>
          <Button type="button" variant="outline" class={SIZE} onclick={() => void load()}>{t("schedule.retry")}</Button>
        </div>
      {/if}
      {#if !tasks}
        {#if !loadError}
          <div role="status" aria-label={t("schedule.loading")} class="flex flex-col gap-2"><Skeleton class="h-12 w-full" /><Skeleton class="h-12 w-full" /></div>
        {/if}
      {:else if !tasks.length}
        <div class="px-1 py-6 text-center" data-testid="scheduled-empty">
          <CalendarClock class="mx-auto mb-2 size-6 text-muted-foreground" aria-hidden="true" />
          <p class="font-medium">{t("schedule.empty.title")}</p>
          <p class="text-muted-foreground text-sm">{t("schedule.empty.text")}</p>
        </div>
      {:else}
        <ul class="flex flex-col gap-1">
          {#each sorted as row (row.id)}
            <li><ScheduledTaskRowButton {row} {now} sideName={row.side ? nameOf(row.side) : undefined} offlineSince={offline(row) ? (sideOfRow(row)?.asOf ?? 0) : undefined} state={stateOf(row)} selected={row.id === selectedId} onOpen={() => guard(() => void select(row.id))} /></li>
          {/each}
        </ul>
      {/if}
    </div>
    <div class="flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto p-4 @max-2xl:p-3 {shown ? '' : '@max-2xl:hidden'}" style="padding-bottom: var(--assistant-bubble-top, 1rem)" data-testid="scheduled-pane">
      {#if shown}
        <Button type="button" variant="ghost" class="w-fit @2xl:hidden {SIZE}" onclick={back} data-testid="scheduled-back"><ArrowLeft />{t("schedule.back")}</Button>
      {/if}
      {#if editing}
        {#key editing.n}
          <ScheduledForm task={editing.task} session={editing.session} {sessions} current={tasks?.find((x) => x.id === editing?.task?.id)} {features} {sides} {sideOf} sideName={nameOf} {projects} {assistantCwd} {defaultProject} {request} {run} {now} bind:dirty onSaved={saved} onCancel={() => guard(() => void cancel())} {onOpenProject} />
        {/key}
      {:else if gone}
        <p class="text-muted-foreground text-sm" data-testid="scheduled-gone">{t("schedule.gone")}</p>
      {:else if selected}
        {@const side = sideOfRow(selected)}
        <ScheduledDetail
          inAssistant={!!assistantCwd && selected.cwd === assistantCwd}
          sideName={selected.side ? nameOf(selected.side) : undefined}
          offline={side?.state === "offline" ? { asOf: side.asOf ?? 0, info: sideInfo(side.side) } : undefined}
          attachStarted={side?.attachStarted}
          onConnect={() => connect(selected.side!)}
          {sessionTitle}
          row={selected}
          state={stateOf(selected)}
          {now}
          runs={history?.id === selected.id ? history.runs : undefined}
          {pending}
          error={actionError?.id === selected.id ? actionError.message : undefined}
          bind:heading
          onRun={() => runNow(selected.id)}
          onToggle={() => toggle(selected)}
          onEdit={() => openForm(selected)}
          onDelete={() => (deleting = selected)}
          {onOpenSession}
        />
      {/if}
    </div>
  </div>
</div>

<SessionActionsConfirmDialog
  testId="scheduled-delete"
  open={!!deleting}
  title={t("schedule.delete.title", { name: deleting?.name ?? "" })}
  description={t("schedule.delete.text")}
  confirm={t("schedule.delete")}
  destructive
  onConfirm={() => {
    const row = deleting!;
    deleting = undefined;
    void remove(row);
  }}
  onCancel={() => (deleting = undefined)}
/>
<SessionActionsConfirmDialog
  testId="scheduled-discard"
  open={!!discard}
  title={t("schedule.discard.title")}
  description={t("schedule.discard.text")}
  confirm={t("schedule.discard.confirm")}
  destructive
  onConfirm={() => {
    const then = discard!;
    discard = undefined;
    dirty = false;
    then();
  }}
  onCancel={() => (discard = undefined)}
/>
