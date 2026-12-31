<script lang="ts" module>
  import type { Effort, Engine, EngineCapabilities, ModelInfo, PermissionMode, ScheduledTaskRow } from "@claude-ui/protocol";

  /** What the form reads about Engines, per project folder. */
  export type ScheduleRunOptions = {
    engines: (cwd: string) => Engine[];
    defaultEngine: (cwd: string) => Engine;
    models: (engine: Engine, cwd: string) => ModelInfo[];
    loadModels: (engine: Engine, cwd: string) => void;
    modes: (engine: Engine, model: string, cwd: string) => PermissionMode[];
    caps: (engine: Engine, cwd: string) => EngineCapabilities;
  };
</script>

<script lang="ts">
  import { LOCAL_SIDE, type GitStatusResult, type ScheduleTaskResult, type ScheduleFeature, type ScheduleSide } from "@claude-ui/protocol";
  import { nextRuns, scheduleError } from "@claude-ui/protocol/schedule";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import { onMount, tick, untrack } from "svelte";
  import { ENGINE_NAME } from "@web/engine-name.ts";
  import { browserZone, emptyForm, fieldOfError, formErrors, formOf, inputOf, patchOf, PRESETS, specOf, timeText, weekdayName, withPreset, type Field, type Form } from "@web/schedule-form.ts";
  import { projectName } from "@web/tabs.ts";
  import { EFFORT_LABEL, effortOptions, MODE_KEYS } from "@web/toolbar-options.ts";
  import { Button } from "@/components/ui/button";
  import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
  import { t } from "@/lib/runes/i18n.svelte";
  import Switch from "@/components/app/switch.svelte";
  import ScheduledField from "./scheduled-field.svelte";
  import ScheduledSelect from "./scheduled-select.svelte";

  type Props = {
    /** Edited task; absent: a new one. */
    task?: ScheduledTaskRow;
    /** The same task as the daemon has it now. */
    current?: ScheduledTaskRow;
    features: ScheduleFeature[];
    /** The Sides of the list, and the Side of a project folder. */
    sides: ScheduleSide[];
    sideOf: (cwd: string) => string;
    sideName: (id: string) => string;
    /** The session the new task continues. */
    session?: { id: string; cwd: string };
    sessions: (cwd: string) => { id: string; title: string }[];
    projects: string[];
    assistantCwd?: string;
    defaultProject: string | undefined;
    request: (m: unknown) => Promise<unknown>;
    run: ScheduleRunOptions;
    now: number;
    dirty?: boolean;
    onSaved: (task: ScheduledTaskRow) => void;
    onCancel: () => void;
    onOpenProject: () => void;
  };
  let { task, current, features: hubFeatures, sides, sideOf, sideName, session, sessions, projects, assistantCwd, defaultProject, request, run, now, dirty = $bindable(false), onSaved, onCancel, onOpenProject }: Props = $props();

  const first = untrack(() => (task ? formOf(task) : emptyForm({ cwd: defaultProject ?? assistantCwd ?? "", timeZone: browserZone(), now: Date.now(), session })));
  let form = $state<Form>({ ...first, when: { ...first.when } });
  const initial = JSON.stringify(first);
  $effect(() => {
    dirty = JSON.stringify(form) !== initial;
  });

  let errors = $state<Partial<Record<Field, string>>>({});
  let topError = $state<string>();
  let saving = $state(false);
  let gitless = $state(false);
  let advancedOpen = $state(untrack(() => !!(task?.checkCommand || task?.permissionTimeoutMinutes !== undefined)));
  let element = $state<HTMLFormElement>();
  let errorLine = $state<HTMLElement>();

  // The machine that keeps the task: an edited one stays where it is.
  const side = $derived(task ? (task.side ?? LOCAL_SIDE) : sideOf(form.cwd));
  const machine = $derived(side === LOCAL_SIDE ? undefined : sides.find((s) => s.side === side));
  const features = $derived(side === LOCAL_SIDE ? hubFeatures : (machine?.features ?? []));
  /** Why nothing can be saved there now. */
  const blocked = $derived(machine?.state === "old" ? t("schedule.side.old") : machine?.state === "offline" ? t("schedule.form.offline", { side: sideName(side) }) : undefined);

  const validate = () => formErrors($state.snapshot(form) as Form, Date.now(), task);
  const check = (field: Field) => (errors = { ...errors, [field]: validate()[field] });
  const recheck = (field: Field) => errors[field] && check(field);

  // The schedule is checked as it is typed: its error takes the place of the preview.
  const spec = $derived(specOf(form.when));
  const scheduleProblem = $derived(errors.schedule ?? formErrors(form, now, task).schedule);
  const ends = $derived(features.includes("endTime") && spec.kind === "cron");
  const endProblem = $derived(ends ? (errors.end ?? formErrors(form, now, task).end) : undefined);
  const preview = $derived(scheduleProblem || scheduleError(spec, form.timeZone) ? [] : nextRuns(spec, form.timeZone, now, 3, ends && form.endAt ? form.endAt : undefined));

  const inAssistant = $derived(!!assistantCwd && form.cwd === assistantCwd);
  const unset = $derived(t(inAssistant ? "schedule.form.defaultAssistant" : "schedule.form.default"));
  const own = $derived(form.target === "session");
  const targets = $derived(features.includes("sessionTarget") || own ? (["main", "worktree", "session"] as const) : (["main", "worktree"] as const));
  const listed = $derived(own ? sessions(form.cwd) : []);
  // The chosen one is always an option: it can be a session the list does not offer.
  const sessionOptions = $derived([...listed, ...(form.sessionId && !listed.some((s) => s.id === form.sessionId) ? [{ id: form.sessionId, title: t("schedule.form.sessionGone") }] : [])].map((s) => ({ value: s.id, label: s.title })));

  function changeProject(v: string | undefined) {
    form.cwd = v ?? "";
    // Always a new Assistant session.
    if (inAssistant) form.target = "main";
    if (inAssistant && form.engine === "codex") changeEngine(undefined);
    if (form.sessionId && !sessions(form.cwd).some((s) => s.id === form.sessionId)) form.sessionId = undefined;
    errors = { ...errors, project: undefined, target: undefined, session: undefined };
  }

  const projectOptions = $derived(
    [...new Set([...(assistantCwd && (!task || side === LOCAL_SIDE) ? [assistantCwd] : []), ...projects.filter((p) => !task || sideOf(p) === side), ...(form.cwd ? [form.cwd] : [])])].map((p) => {
      if (p === assistantCwd) return { value: p, label: t("assistant.name"), detail: t("schedule.form.assistantDetail") };
      const id = task ? side : sideOf(p);
      if (id === LOCAL_SIDE) return { value: p, label: projectName(p), detail: p };
      const old = sides.find((s) => s.side === id)?.state === "old";
      return { value: p, label: projectName(p), detail: `${sideName(id)} · ${old ? t("schedule.side.old") : p}`, disabled: old };
    }),
  );
  const engine = $derived(form.engine ?? run.defaultEngine(form.cwd));
  const models = $derived(run.models(engine, form.cwd));
  const engineOptions = $derived([...new Set([...run.engines(form.cwd), ...(form.engine ? [form.engine] : [])])].map((e) => ({ value: e, label: ENGINE_NAME[e] })));
  const modelOptions = $derived([
    ...models.map((m) => ({ value: m.value, label: m.displayName })),
    ...(form.model && !models.some((m) => m.value === form.model) ? [{ value: form.model, label: form.model }] : []),
  ]);
  const efforts = $derived(effortOptions(models, form.model ?? "default", run.caps(engine, form.cwd)).filter((e) => e !== "default"));
  const effortChoices = $derived([...new Set<Effort>([...efforts, ...(form.effort ? [form.effort] : [])])].map((e) => ({ value: e, label: t(EFFORT_LABEL[e]) })));
  // `config` is the unset value (Project default): the scheduler refuses it.
  const modes = $derived(run.modes(engine, form.model ?? "default", form.cwd).filter((m) => m !== "config"));
  const modeOptions = $derived([...new Set<PermissionMode>([...modes, ...(form.mode ? [form.mode] : [])])].map((m) => ({ value: m, label: t(MODE_KEYS[m].label) })));

  $effect(() => {
    const [e, cwd] = [engine, form.cwd];
    untrack(() => run.loadModels(e, cwd));
  });
  $effect(() => {
    const [cwd, at] = [form.cwd, side];
    gitless = false;
    if (!cwd || inAssistant) return;
    let stale = false;
    untrack(() =>
      request({ type: "git.status", cwd, ...(at !== LOCAL_SIDE && { side: at }) }).then(
        (r) => {
          if (stale || (r as GitStatusResult).status) return;
          gitless = true;
          if (form.target === "worktree") form.target = "main";
        },
        // The daemon decides (`not_git`).
        () => {},
      ),
    );
    return () => void (stale = true);
  });

  onMount(() => element?.querySelector<HTMLElement>("#schedule-name")?.focus());

  function changeEngine(v: string | undefined) {
    const next = v as Engine | undefined;
    const offered = run.modes(next ?? run.defaultEngine(form.cwd), "default", form.cwd);
    form.engine = next;
    form.model = undefined;
    form.effort = undefined;
    if (form.mode && !offered.includes(form.mode)) form.mode = undefined;
  }
  /** A model or effort belongs to an Engine: picking one sets the Engine. */
  const pin = (v: unknown) => v !== undefined && (form.engine ??= run.defaultEngine(form.cwd));

  const CONTROL: Record<Field, string> = { name: "schedule-name", prompt: "schedule-prompt", project: "schedule-project", target: "schedule-target-main", schedule: "schedule-preset", engine: "schedule-engine", model: "schedule-model", effort: "schedule-effort", mode: "schedule-mode", check: "schedule-check", timeout: "schedule-timeout", session: "schedule-session", end: "schedule-end" };
  async function focusField(field: Field) {
    if (field === "check" || field === "timeout") advancedOpen = true;
    await tick();
    const id = field === "schedule" ? (["schedule-expr", "schedule-at", "schedule-time", "schedule-minute"].find((x) => element?.querySelector(`#${x}`)) ?? CONTROL.schedule) : CONTROL[field];
    element?.querySelector<HTMLElement>(`#${id}`)?.focus();
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (saving || blocked) return;
    topError = undefined;
    errors = validate();
    const bad = (Object.keys(CONTROL) as Field[]).find((f) => errors[f]);
    if (bad) return void focusField(bad);
    const value = $state.snapshot(form) as Form;
    const patch = task && patchOf(task, value, features, Date.now(), current);
    if (patch && !Object.keys(patch).length) return onCancel();
    saving = true;
    try {
      const r = (await request(task ? { type: "schedule.update", taskId: task.id, patch } : { type: "schedule.create", side, task: inputOf(value, features) })) as ScheduleTaskResult;
      onSaved(r.task);
    } catch (err) {
      const { message, code } = err as Error & { code?: string };
      const field = fieldOfError(code);
      if (field) {
        errors = { ...errors, [field]: message };
        void focusField(field);
      } else {
        // Shown next to Save, and in view.
        topError = message;
        await tick();
        errorLine?.focus();
        errorLine?.scrollIntoView?.({ block: "nearest" });
      }
    } finally {
      saving = false;
    }
  }

  const INPUT = "w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive md:text-sm max-md:min-h-11 pointer-coarse:min-h-11";
  const SIZE = "max-md:h-11 pointer-coarse:h-11";
  // A press must not blur the field: its error would move the buttons from under the pointer and the click would be lost.
  const keepFocus = (e: MouseEvent) => e.preventDefault();
</script>

<form bind:this={element} novalidate class="flex max-w-2xl flex-col gap-3" onsubmit={submit} data-testid="scheduled-form">
  <h2 class="font-medium [overflow-wrap:anywhere]">{task ? t("schedule.form.editTitle", { name: task.name }) : t("schedule.form.newTitle")}</h2>

  <ScheduledField id="schedule-name" label={t("schedule.form.name")} error={errors.name}>
    {#snippet children(c)}
      <input id={c.id} class={INPUT} type="text" maxlength="200" autocomplete="off" aria-describedby={c.describedBy} aria-invalid={c.invalid || undefined} bind:value={form.name} onblur={() => check("name")} oninput={() => recheck("name")} />
    {/snippet}
  </ScheduledField>

  <ScheduledField id="schedule-prompt" label={t("schedule.form.prompt")} error={errors.prompt}>
    {#snippet children(c)}
      <textarea id={c.id} class="{INPUT} resize-y" rows="5" aria-describedby={c.describedBy} aria-invalid={c.invalid || undefined} bind:value={form.prompt} onblur={() => check("prompt")} oninput={() => recheck("prompt")}></textarea>
    {/snippet}
  </ScheduledField>

  <ScheduledField id="schedule-project" label={t("schedule.form.project")} error={errors.project} hint={blocked ?? (inAssistant ? t("schedule.form.assistantHint") : machine?.attachStarted ? t("schedule.side.idle", { side: sideName(side) }) : undefined)}>
    {#snippet children(c)}
      {#if projectOptions.length}
        <ScheduledSelect {...c} value={form.cwd || undefined} options={projectOptions} onChange={changeProject} />
      {:else}
        <p class="text-muted-foreground text-sm">{t("schedule.form.noProject")}</p>
        <Button type="button" variant="outline" class="w-fit {SIZE}" id={c.id} aria-label={t("schedule.form.openProject")} onclick={onOpenProject}>{t("schedule.form.openProject")}</Button>
      {/if}
    {/snippet}
  </ScheduledField>

  {#if !inAssistant}
    <fieldset class="flex flex-col gap-1" aria-describedby={gitless ? "schedule-target-reason" : undefined}>
      <legend class="mb-1 font-medium text-sm">{t("schedule.form.target")}</legend>
      <div class="flex flex-wrap gap-2">
        {#each targets as kind (kind)}
          {@const off = kind === "worktree" && gitless}
          <label class="flex min-h-8 cursor-pointer items-center gap-2 rounded-lg border px-2.5 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring max-md:min-h-11 pointer-coarse:min-h-11 {off ? 'cursor-not-allowed text-muted-foreground' : ''}">
            <input id="schedule-target-{kind}" type="radio" name="schedule-target" value={kind} disabled={off} bind:group={form.target} onchange={() => (errors = { ...errors, target: undefined, session: undefined })} data-testid="schedule-target-{kind}" />
            {t(`schedule.target.${kind}`)}
          </label>
        {/each}
      </div>
      {#if gitless}<p id="schedule-target-reason" class="text-muted-foreground text-xs" data-testid="schedule-target-reason">{t("schedule.target.notGit")}</p>{/if}
      {#if errors.target}<p class="text-destructive text-xs" role="alert" data-testid="schedule-target-error">{errors.target}</p>{/if}
    </fieldset>
  {/if}

  {#if own}
    <ScheduledField id="schedule-session" label={t("schedule.form.session")} hint={t("schedule.form.sessionHint")} error={errors.session}>
      {#snippet children(c)}
        {#if sessionOptions.length}
          <ScheduledSelect {...c} value={form.sessionId} options={sessionOptions} onChange={(v) => ((form.sessionId = v), (errors = { ...errors, session: undefined }))} />
        {:else}
          <p id={c.id} tabindex="-1" class="text-muted-foreground text-sm" data-testid="schedule-no-session">{t("schedule.form.noSession")}</p>
        {/if}
      {/snippet}
    </ScheduledField>
  {/if}

  <ScheduledField id="schedule-preset" label={t("schedule.form.schedule")}>
    {#snippet children(c)}
      <ScheduledSelect {...c} value={form.when.preset} options={PRESETS.map((p) => ({ value: p, label: t(`schedule.preset.${p}`) }))} onChange={(v) => ((form.when = withPreset(form.when, v as Form["when"]["preset"])), (errors = { ...errors, schedule: undefined }))} />
    {/snippet}
  </ScheduledField>

  {#snippet when(id: string, label: string, type: "text" | "time" | "datetime-local" | "number", key: "minute" | "time" | "at" | "expr", hint?: string)}
    <ScheduledField {id} {label} {hint}>
      {#snippet children(c)}
        <input
          id={c.id}
          class="{INPUT} {key === 'expr' ? 'font-mono' : ''}"
          {type}
          min={type === "number" ? 0 : undefined}
          max={type === "number" ? 59 : undefined}
          autocomplete="off"
          spellcheck="false"
          aria-describedby={[c.describedBy, scheduleProblem && "schedule-schedule-error"].filter(Boolean).join(" ") || undefined}
          aria-invalid={scheduleProblem ? true : undefined}
          value={form.when[key]}
          oninput={(e) => ((form.when[key] = e.currentTarget.value), (errors = { ...errors, schedule: undefined }))}
        />
      {/snippet}
    </ScheduledField>
  {/snippet}

  {#if form.when.preset === "hourly"}
    {@render when("schedule-minute", t("schedule.form.minute"), "number", "minute")}
  {:else if form.when.preset === "daily" || form.when.preset === "weekdays"}
    {@render when("schedule-time", t("schedule.form.time"), "time", "time")}
  {:else if form.when.preset === "weekly"}
    <div class="grid gap-3 @lg:grid-cols-2">
      <ScheduledField id="schedule-day" label={t("schedule.form.day")}>
        {#snippet children(c)}
          <ScheduledSelect {...c} value={String(form.when.day)} options={[1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: String(d), label: weekdayName(d) }))} onChange={(v) => (form.when.day = Number(v))} />
        {/snippet}
      </ScheduledField>
      {@render when("schedule-time", t("schedule.form.time"), "time", "time")}
    </div>
  {:else if form.when.preset === "once"}
    {@render when("schedule-at", t("schedule.form.at"), "datetime-local", "at")}
  {:else if form.when.preset === "custom"}
    {@render when("schedule-expr", t("schedule.form.expr"), "text", "expr", t("schedule.form.exprHint"))}
  {/if}

  {#if ends}
    <ScheduledField id="schedule-end" label={t("schedule.form.end")} hint={t("schedule.form.endHint")} error={endProblem} optional>
      {#snippet children(c)}
        <input id={c.id} class={INPUT} type="datetime-local" autocomplete="off" aria-describedby={c.describedBy} aria-invalid={c.invalid || undefined} value={form.endAt} oninput={(e) => ((form.endAt = e.currentTarget.value), (errors = { ...errors, end: undefined }))} />
      {/snippet}
    </ScheduledField>
  {/if}

  <div class="flex flex-col gap-0.5 text-sm">
    {#if scheduleProblem}
      <p id="schedule-schedule-error" class="text-destructive text-xs [overflow-wrap:anywhere]" data-testid="scheduled-schedule-error">{scheduleProblem}</p>
    {:else}
      <p role="status" class="[overflow-wrap:anywhere]" data-testid="scheduled-preview">
        {form.when.preset === "manual" ? t("schedule.form.previewManual") : t("schedule.form.preview", { times: preview.map((ms) => timeText(ms, form.timeZone, now)).join(", ") })}
      </p>
    {/if}
    {#if form.when.preset !== "manual"}<p class="text-muted-foreground text-xs">{t("schedule.form.zone", { zone: form.timeZone })}</p>{/if}
  </div>

  {#if own}
    <p class="text-muted-foreground text-sm" data-testid="schedule-session-settings">{t("schedule.detail.sessionSettings")}</p>
  {:else}
    <div class="grid gap-3 @lg:grid-cols-2">
      <ScheduledField id="schedule-engine" label={t("schedule.form.engine")} optional>
        {#snippet children(c)}
          <ScheduledSelect {...c} value={form.engine} options={engineOptions} unset={t(inAssistant ? "schedule.form.defaultAssistantValue" : "schedule.form.defaultValue", { value: ENGINE_NAME[run.defaultEngine(form.cwd)] })} onChange={changeEngine} />
        {/snippet}
      </ScheduledField>
      <ScheduledField id="schedule-model" label={t("schedule.form.model")} optional>
        {#snippet children(c)}
          <ScheduledSelect {...c} value={form.model} options={modelOptions} {unset} onChange={(v) => (pin(v), (form.model = v))} />
        {/snippet}
      </ScheduledField>
      {#if effortChoices.length}
        <ScheduledField id="schedule-effort" label={t("schedule.form.effort")} optional>
          {#snippet children(c)}
            <ScheduledSelect {...c} value={form.effort} options={effortChoices} {unset} onChange={(v) => (pin(v), (form.effort = v as Effort | undefined))} />
          {/snippet}
        </ScheduledField>
      {/if}
      <ScheduledField id="schedule-mode" label={t("schedule.form.mode")} optional hint={t(features.includes("permissionTimeout") ? "schedule.form.modeHintTimeout" : "schedule.form.modeHint")}>
        {#snippet children(c)}
          <ScheduledSelect {...c} value={form.mode} options={modeOptions} {unset} onChange={(v) => (form.mode = v as PermissionMode | undefined)} />
        {/snippet}
      </ScheduledField>
    </div>
  {/if}

  {#if features.includes("notify")}
    <div class="flex items-center gap-3 max-md:min-h-11">
      <div class="min-w-0 flex-1">
        <span class="block font-medium text-sm">{t("schedule.form.notify")}</span>
        <span id="schedule-notify-hint" class="block text-muted-foreground text-xs">{t("schedule.form.notifyHint")}</span>
      </div>
      <Switch on={form.notify} label={t("schedule.form.notify")} held={false} onToggle={(on) => (form.notify = on)} title={t("schedule.form.notify")} describedBy="schedule-notify-hint" testId="schedule-notify" />
    </div>
  {/if}

  {#if features.length}
    <Collapsible bind:open={advancedOpen}>
      <CollapsibleTrigger class="flex cursor-pointer items-center gap-1 rounded-md font-medium text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 pointer-coarse:min-h-11" data-testid="scheduled-advanced">
        <ChevronRight class="size-4 transition-transform motion-reduce:transition-none {advancedOpen ? 'rotate-90' : ''}" aria-hidden="true" />
        {t("schedule.form.advanced")}
      </CollapsibleTrigger>
      <CollapsibleContent class="flex flex-col gap-3 pt-2">
        {#if features.includes("checkCommand")}
          <ScheduledField id="schedule-check" label={t("schedule.form.check")} optional hint={t("schedule.form.checkHint")} error={errors.check}>
            {#snippet children(c)}
              <input id={c.id} class="{INPUT} font-mono" type="text" autocomplete="off" spellcheck="false" aria-describedby={c.describedBy} aria-invalid={c.invalid || undefined} bind:value={form.checkCommand} />
            {/snippet}
          </ScheduledField>
        {/if}
        {#if features.includes("permissionTimeout")}
          <ScheduledField id="schedule-timeout" label={t("schedule.form.timeout")} optional hint={t("schedule.form.timeoutHint")} error={errors.timeout}>
            {#snippet children(c)}
              <input id={c.id} class={INPUT} type="text" inputmode="numeric" autocomplete="off" aria-describedby={c.describedBy} aria-invalid={c.invalid || undefined} bind:value={form.timeout} onblur={() => check("timeout")} oninput={() => recheck("timeout")} />
            {/snippet}
          </ScheduledField>
        {/if}
      </CollapsibleContent>
    </Collapsible>
  {/if}

  {#if topError}<p bind:this={errorLine} tabindex="-1" role="alert" class="text-destructive text-sm outline-none [overflow-wrap:anywhere]" data-testid="scheduled-form-error">{topError}</p>{/if}

  <div class="flex justify-end gap-2">
    <Button type="button" variant="ghost" class={SIZE} onclick={onCancel} onmousedown={keepFocus} data-testid="scheduled-cancel">{t("schedule.form.cancel")}</Button>
    <Button type="submit" class="{SIZE} aria-disabled:opacity-50" aria-disabled={saving || !!blocked || undefined} onmousedown={keepFocus} data-testid="scheduled-save">
      {#if saving}<LoaderCircle class="animate-spin motion-reduce:animate-none" aria-hidden="true" />{/if}
      {task ? t("schedule.form.save") : t("schedule.form.create")}
    </Button>
  </div>
</form>
