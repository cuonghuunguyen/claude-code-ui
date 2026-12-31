<script lang="ts">
  // One Scheduled task: what it does, its actions and its history.
  import type { ScheduledRun, ScheduledTaskRow, SideInfo } from "@claude-ui/protocol";
  import { tick } from "svelte";
  import Pause from "@lucide/svelte/icons/pause";
  import CircleAlert from "@lucide/svelte/icons/circle-alert";
  import Pencil from "@lucide/svelte/icons/pencil";
  import Play from "@lucide/svelte/icons/play";
  import Plug from "@lucide/svelte/icons/plug";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import { ENGINE_NAME } from "@web/engine-name.ts";
  import { dateText, reasonText, scheduleText, timeText, type TaskStateName } from "@web/schedule-form.ts";
  import { sideStatus } from "@web/side-info.ts";
  import { projectName } from "@web/tabs.ts";
  import { EFFORT_LABEL, MODE_KEYS } from "@web/toolbar-options.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import ScheduledHistory from "./scheduled-history.svelte";
  import ScheduledStateBadge from "./scheduled-state-badge.svelte";

  type Props = {
    row: ScheduledTaskRow;
    /** The task runs in the Assistant, not in a project. */
    inAssistant?: boolean;
    state: TaskStateName;
    now: number;
    runs: ScheduledRun[] | undefined;
    pending: boolean;
    error: string | undefined;
    heading?: HTMLElement | null;
    onRun: () => void;
    onToggle: () => void;
    onEdit: () => void;
    onDelete: () => void;
    onOpenSession: (id: string) => void;
    /** Of the task's session; undefined: not in the list. */
    sessionTitle: (id: string) => string | undefined;
    /** Of a task of a Side. */
    sideName?: string;
    /** The Side is not connected: the row is the last known one, and nothing changes it. */
    offline?: { asOf: number; info: SideInfo | undefined };
    /** The daemon there was started by this computer: it stops when idle. */
    attachStarted?: true;
    onConnect?: () => void;
  };
  let { row, inAssistant, state, now, runs, pending, error, heading = $bindable(null), onRun, onToggle, onEdit, onDelete, onOpenSession, sessionTitle, sideName, offline, attachStarted, onConnect }: Props = $props();

  const connecting = $derived(offline?.info?.state === "starting" || offline?.info?.state === "reconnecting");
  const status = $derived(offline && sideStatus(offline.info)?.text);
  // The connection takes the Connect button away, and the keyboard focus with it: the heading takes it.
  $effect.pre(() => {
    if (!offline && document.activeElement?.closest("[data-offline-actions]")) void tick().then(() => heading?.focus());
  });

  // `aria-disabled`, not `disabled`: a disabled button drops the keyboard focus to the page.
  const SIZE = "max-md:h-11 pointer-coarse:h-11 aria-disabled:cursor-not-allowed aria-disabled:opacity-50";
  const busy = $derived(pending || !!row.active);
  const manual = $derived(row.schedule.kind === "manual");
  // Pause and Resume mean nothing for a finished or a manual task; a paused manual task can be resumed.
  const toggle = $derived(state === "done" || (manual && row.enabled) ? undefined : row.enabled ? "pause" : "resume");
  const next = $derived(row.nextRuns.slice(0, 3).map((ms) => timeText(ms, row.timeZone, now)));
  const target = $derived(row.target.kind === "session" ? { id: row.target.sessionId, title: sessionTitle(row.target.sessionId) } : undefined);
  const runWith = $derived.by(() => {
    if (row.target.kind === "session") return t("schedule.detail.sessionSettings");
    const unset = t(inAssistant ? "schedule.form.defaultAssistant" : "schedule.form.default");
    if (!row.engine && !row.model && !row.effort && !row.mode) return unset;
    return [row.engine ? ENGINE_NAME[row.engine] : unset, row.model ?? unset, row.effort ? t(EFFORT_LABEL[row.effort]) : unset, row.mode ? t(MODE_KEYS[row.mode].label) : unset].join(" · ");
  });
</script>

{#snippet term(label: string)}<dt class="pt-2 font-medium text-muted-foreground text-xs first:pt-0">{label}</dt>{/snippet}

<div class="flex flex-col gap-3" data-testid="scheduled-task">
  <div class="flex flex-wrap items-center gap-2">
    <h2 bind:this={heading} tabindex="-1" class="min-w-0 flex-1 font-medium [overflow-wrap:anywhere] outline-none">{row.name}</h2>
    <ScheduledStateBadge {state} />
  </div>
  {#if !row.enabled && row.pauseReason}
    {@const reason = reasonText({ reason: row.pauseReason } as ScheduledRun)}
    <p class="flex items-start gap-2 text-sm text-warning [overflow-wrap:anywhere]" data-testid="scheduled-pause-reason">
      <CircleAlert class="mt-0.5 size-4 shrink-0" aria-hidden="true" />{t("schedule.detail.pausedBecause", { reason: reason ?? "" })}
    </p>
  {/if}
  {#if offline}
    <div data-offline-actions class="flex flex-wrap items-center gap-2">
      <p role="status" class="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]" data-testid="scheduled-offline">
        {t("schedule.side.offline", { time: timeText(offline.asOf, row.timeZone, now) })}
        {#if status}<span class="block text-muted-foreground">{status}</span>{/if}
      </p>
      <Button type="button" variant="outline" class={SIZE} aria-disabled={connecting || undefined} onclick={() => !connecting && onConnect?.()} data-testid="scheduled-connect"><Plug />{t("schedule.side.connect")}</Button>
    </div>
  {:else}
  <div class="flex flex-wrap gap-2">
    <Button type="button" variant="outline" class={SIZE} aria-disabled={busy || undefined} title={row.active ? t("schedule.runActive") : undefined} onclick={() => !busy && onRun()} data-testid="scheduled-run"><Play />{t("schedule.run")}</Button>
    {#if toggle}
      <Button type="button" variant="outline" class={SIZE} aria-disabled={pending || undefined} onclick={() => !pending && onToggle()} data-testid="scheduled-toggle">
        {#if toggle === "pause"}<Pause />{:else}<Play />{/if}
        {t(`schedule.${toggle}`)}
      </Button>
    {/if}
    <Button type="button" variant="outline" class={SIZE} aria-disabled={pending || undefined} onclick={() => !pending && onEdit()} data-testid="scheduled-edit"><Pencil />{t("schedule.edit")}</Button>
    <Button type="button" variant="destructive" class="ml-auto {SIZE}" aria-disabled={pending || undefined} onclick={() => !pending && onDelete()} data-testid="scheduled-delete"><Trash2 />{t("schedule.delete")}</Button>
  </div>
  {/if}
  {#if row.active && !offline}<p class="text-muted-foreground text-xs">{t("schedule.runActive")}</p>{/if}
  {#if error}<p role="alert" class="text-destructive text-sm [overflow-wrap:anywhere]" data-testid="scheduled-action-error">{error}</p>{/if}
  <dl class="flex flex-col text-sm {offline ? 'text-muted-foreground' : ''}">
    {#if sideName}
      {@render term(t("schedule.detail.side"))}
      <dd class="[overflow-wrap:anywhere]" data-testid="scheduled-side">
        {sideName}
        {#if attachStarted}<span class="block text-muted-foreground text-xs">{t("schedule.side.idle", { side: sideName })}</span>{/if}
      </dd>
    {/if}
    {@render term(t("schedule.detail.project"))}
    <dd class="[overflow-wrap:anywhere]" title={row.cwd}>{projectName(row.cwd)}</dd>
    {@render term(t("schedule.detail.schedule"))}
    <dd class="[overflow-wrap:anywhere]">{scheduleText(row.schedule)}</dd>
    {#if row.endAt && row.schedule.kind === "cron"}
      {@render term(t("schedule.detail.end"))}
      <dd data-testid="scheduled-end">{dateText(row.endAt)}</dd>
    {/if}
    {@render term(t("schedule.detail.next"))}
    <dd data-testid="scheduled-next">
      {#if next.length}{next.join(", ")}{:else}{t(manual ? "schedule.detail.noNext" : row.enabled ? "schedule.detail.nextNone" : "schedule.detail.nextPaused")}{/if}
    </dd>
    {@render term(t("schedule.detail.target"))}
    <dd class="[overflow-wrap:anywhere]">
      {t(inAssistant ? "schedule.target.assistant" : `schedule.target.${row.target.kind}`)}
      {#if target?.title !== undefined}
        <button type="button" class="block cursor-pointer rounded text-left underline outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 pointer-coarse:min-h-11" onclick={() => onOpenSession(target.id)} data-testid="scheduled-target-session">{target.title}</button>
      {:else if target}
        <span class="block text-muted-foreground">{t("schedule.detail.sessionUnlisted")}</span>
      {/if}
    </dd>
    {@render term(t("schedule.detail.runWith"))}
    <dd class="[overflow-wrap:anywhere]">{runWith}</dd>
    {#if row.checkCommand}
      {@render term(t("schedule.form.check"))}
      <dd class="font-mono text-xs [overflow-wrap:anywhere]">{row.checkCommand}</dd>
    {/if}
    {#if row.permissionTimeoutMinutes !== undefined}
      {@render term(t("schedule.form.timeout"))}
      <dd>{row.permissionTimeoutMinutes}</dd>
    {/if}
    {#if row.notify === false}
      {@render term(t("schedule.detail.notify"))}
      <dd>{t("schedule.detail.notifyOff")}</dd>
    {/if}
    {@render term(t("schedule.detail.prompt"))}
    <dd class="max-h-60 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere]">{row.prompt}</dd>
  </dl>
  <section aria-labelledby="scheduled-history-title">
    <h3 id="scheduled-history-title" class="mb-1.5 font-medium text-muted-foreground text-xs">{t("schedule.history.title")}</h3>
    {#if runs}<ScheduledHistory {runs} timeZone={row.timeZone} {now} {onOpenSession} />{/if}
  </section>
</div>
