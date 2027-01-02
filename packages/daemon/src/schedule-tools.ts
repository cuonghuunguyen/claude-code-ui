// The Scheduled task tools (docs/spec.md "Assistant: scheduled tasks", "Scheduled tasks from any session"): one builder; a `ScheduleScope` says whose tasks, folders and modes.
import type { Sessions } from "./sessions.ts";
import { z } from "zod";
import { DEFAULT_ENGINE, EFFORTS, ENGINES, type Effort, type Engine, type PermissionMode, type ScheduledRun, type ScheduledTaskInput, type ScheduledTaskPatch, type ScheduledTaskRow, type ScheduleHistoryResult, type ScheduleSpec } from "@claude-ui/protocol";
import { nextRuns, scheduleError } from "@claude-ui/protocol/schedule";
import { ToolError, type DaemonToolCtx, type DaemonToolGroup, type PermissionDetails } from "./daemon-mcp.ts";
import { gitDirsOf } from "./git.ts";
import { projectOverrides } from "./project-overrides.ts";
import type { AssistantDeps } from "./assistant/deps.ts";
import { ENGINE_NAMES, MODES, runSettings } from "./assistant/run-settings.ts";
import { ASSISTANT_NO_CODEX } from "./scheduler.ts";
import { scheduleWords, timeWords } from "./schedule-words.ts";

export const BARRED = "A session that a schedule started cannot change scheduled tasks. Tell the user in your last message what you wanted to change.";
const PROMPT_CUT = 16_000;
const SHOWN_MAX = 200;
const MODE_NAMES: Record<PermissionMode, string> = {
  config: "Use OpenCode config",
  default: "Ask before edits",
  acceptEdits: "Edit automatically",
  plan: "Plan mode",
  bypassPermissions: "Bypass permissions",
  auto: "Auto mode",
  dontAsk: "Don't ask (deny unapproved)",
};
const UNSET = "project default";
const ASSISTANT = "Assistant";
/** What changes the text, place or settings of the runs. */
const RUN_FIELDS = ["prompt", "project", "assistant", "newWorktree", "engine", "model", "effort", "mode"] as const;
const OWN = "the session's own";
const SESSION_ONLY_USER = "This task continues an existing session. Only the user can change what runs there.";

type Args = {
  taskId?: string;
  name?: string;
  prompt?: string;
  project?: string;
  assistant?: boolean;
  schedule?: ScheduleSpec;
  timeZone?: string;
  newWorktree?: boolean;
  engine?: Engine;
  model?: string;
  effort?: Effort;
  mode?: (typeof MODES)[number];
  paused?: boolean;
  side?: string;
};
type Op = "create" | "update" | "pause" | "run" | "delete";
/** A task as the card describes it. */
type View = Pick<ScheduledTaskInput, "name" | "prompt" | "cwd" | "target" | "schedule" | "engine" | "model" | "effort" | "mode" | "checkCommand" | "endAt"> & { project: string; timeZone: string; enabled: boolean };
type Plan = { host: ScheduleHost; before?: View; after: View; input?: ScheduledTaskInput; patch?: ScheduledTaskPatch; note?: string; /** The resolved mode: the card pins it. */ resolved?: PermissionMode };

const daemonZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const viewOf = (t: ScheduledTaskRow, project: string): View => ({ name: t.name, prompt: t.prompt, cwd: t.cwd, project, target: t.target, schedule: t.schedule, timeZone: t.timeZone, enabled: t.enabled, engine: t.engine, model: t.model, effort: t.effort, mode: t.mode, checkCommand: t.checkCommand, endAt: t.endAt });

type Ctx = Pick<DaemonToolCtx, "sessionId" | "cwd">;
type ScheduleTool = DaemonToolGroup["tools"][number];
export type ScheduleToolDeps = Pick<AssistantDeps, "scheduler" | "appSettings" | "models"> & { sessions: Pick<Sessions, "get">; catalogues: Pick<AssistantDeps["catalogues"], "byName"> };
export type ResolveArgs = Parameters<ReturnType<typeof runSettings>["resolve"]>[1];

type Failure = { code: string; message: string };
/** The daemon that keeps a task, or would keep a new one: this one, or a Side's (assistant/schedule.ts). */
export type ScheduleHost = {
  /** Shown on the card; absent: this computer. */
  side?: string;
  /** Reads what `projectDefaults`, `engineOff` and `resolve` answer from: before a create, or a change of what runs. */
  load?(cwd: string): Promise<void>;
  create(input: ScheduledTaskInput): Promise<ScheduledTaskRow | Failure>;
  update(id: string, patch: ScheduledTaskPatch): Promise<ScheduledTaskRow | Failure>;
  remove(id: string): Promise<object>;
  runNow(id: string): Promise<ScheduledRun | Failure>;
  history(id: string): Promise<ScheduleHistoryResult | Failure>;
  projectDefaults(cwd: string): { engine: Engine; model?: string };
  engineOff(engine: Engine): string | undefined;
  resolve(from: string, a: ResolveArgs): { model?: string; mode: PermissionMode; note?: string };
  /** undefined: the host checks on save. */
  isRepo(cwd: string): boolean | undefined;
};

export function localHost(deps: ScheduleToolDeps, resolve: ScheduleHost["resolve"]): ScheduleHost {
  return {
    create: (i) => deps.scheduler().create(i),
    update: (id, p) => deps.scheduler().update(id, p),
    remove: (id) => deps.scheduler().remove(id),
    runNow: (id) => deps.scheduler().runNow(id),
    history: async (id) => deps.scheduler().history(id),
    // The Project's Engine and its model, which a task without its own runs on.
    projectDefaults(cwd) {
      const settings = deps.appSettings.get();
      const o = projectOverrides(settings, cwd);
      return { engine: o.engine ?? settings.sessions.engine ?? DEFAULT_ENGINE, model: o.model };
    },
    engineOff: runSettings(deps).engineOff,
    resolve,
    isRepo: (cwd) => !!gitDirsOf(cwd),
  };
}

/** Who calls: the Assistant, or a normal session (schedule-session.ts). */
export type ScheduleScope = {
  /** Tasks this caller may see. `dirs`: the folders a `project` filter matches. */
  tasks(ctx: Ctx): Promise<{ task: ScheduledTaskRow; project: string; dirs: string[]; side?: string; host(): Promise<ScheduleHost> }[]>;
  /** The start folder for `project`; throws ToolError. */
  folder(ctx: Ctx, project?: string, side?: string): Promise<{ cwd: string; project: string; host: ScheduleHost }>;
  /** The caller can name a Side. */
  sideArg?: true;
  /** What the list leaves out, told with it. */
  notes?(): string[];
  /** Why a task that is not listed cannot be read now; undefined: it is as unknown as a made-up id. */
  missing?(ctx: Ctx, taskId: string): Promise<string | undefined>;
  engine(ctx: Ctx): Engine;
  /** The caller can place a task in the Assistant: its folder, and the Engine and model of the calling one. */
  assistant?: { cwd(): string; host: ScheduleHost; own(ctx: Ctx): { engine: Engine; model?: string } };
  /** Session scope: `project` is optional on create and absent on list. */
  ownProject?: true;
  /** Why this call is refused before any card. */
  refuse?(ctx: Ctx, changing: boolean): string | undefined;
  /** The changing tools ask in every mode. */
  alwaysAsk?: true;
  words: { list: string; createWhere: string; mode: string; engine: string };
};

export function createScheduleTools(deps: ScheduleToolDeps, scope: ScheduleScope): ScheduleTool[] {
  /** A result of the scheduler, or its refusal as the tool's. */
  function ok<T>(r: T): Exclude<T, { code: string; message: string }> {
    if (r && typeof r === "object" && "code" in r) throw new ToolError(String((r as unknown as { message: string }).message));
    return r as Exclude<T, { code: string; message: string }>;
  }

  /** A task the caller may not see is as unknown as a made-up id. */
  async function taskOf(ctx: Ctx, taskId: string) {
    const hit = (await scope.tasks(ctx)).find((t) => t.task.id === taskId);
    if (!hit) throw new ToolError((await scope.missing?.(ctx, taskId)) ?? `unknown scheduled task ${taskId}`);
    return hit;
  }

  const checkEngine = (host: ScheduleHost, engine: Engine) => {
    const off = host.engineOff(engine);
    if (off) throw new ToolError(off);
  };
  const checkSchedule = (v: View) => {
    const error = scheduleError(v.schedule, v.timeZone, Date.now(), v.endAt);
    if (error) throw new ToolError(error);
  };
  const checkWorktree = (host: ScheduleHost, v: View) => {
    if (v.target.kind === "worktree" && host.isRepo(v.cwd) === false) throw new ToolError("A new worktree needs a git repository");
  };

  const inAssistant = (cwd: string) => !!scope.assistant && cwd === scope.assistant.cwd();
  /** The folder the call names: a project, or the Assistant's. */
  async function placeOf(ctx: Ctx, a: Args) {
    if (!a.assistant) return scope.folder(ctx, a.project, a.side);
    if (a.project !== undefined || a.side !== undefined) throw new ToolError("Give either `project` or `assistant: true`.");
    return { cwd: scope.assistant!.cwd(), project: ASSISTANT, host: scope.assistant!.host };
  }
  const checkAssistant = (v: View) => {
    if (!inAssistant(v.cwd)) return;
    if (v.target.kind === "worktree") throw new ToolError("The Assistant has no worktrees.");
    if (v.engine === "codex") throw new ToolError(`${ASSISTANT_NO_CODEX}.`);
  };

  /** Every check and the task as it will be, without a write: the card and the run use the same, so they cannot differ. */
  async function plan(ctx: Ctx, op: Op, a: Args): Promise<Plan> {
    const from = ctx.sessionId;
    if (op === "create") {
      if (scope.assistant && !a.assistant && a.project === undefined) throw new ToolError("Give `project` or `assistant: true`.");
      const dir = await placeOf(ctx, a);
      const host = dir.host;
      // Access is per Engine and provider: an Assistant run on another one would reach other projects.
      const own = a.assistant ? scope.assistant!.own(ctx) : { engine: scope.engine(ctx) };
      const engine = a.engine ?? own.engine;
      const model = a.model ?? (engine === own.engine ? own.model : undefined);
      await host.load?.(dir.cwd);
      checkEngine(host, engine);
      const project = host.projectDefaults(dir.cwd);
      const r = host.resolve(from, { engine, model, mode: a.mode, prompt: a.prompt, autoModel: project.engine === engine ? project.model : undefined });
      const input: ScheduledTaskInput = {
        name: a.name!,
        prompt: a.prompt!,
        cwd: dir.cwd,
        target: { kind: a.newWorktree ? "worktree" : "main" },
        schedule: a.schedule!,
        timeZone: a.timeZone ?? daemonZone(),
        engine,
        ...(r.model !== undefined && { model: r.model }),
        ...(a.effort !== undefined && { effort: a.effort }),
        // OpenCode's own config is what an unset mode means, and the scheduler refuses it as a value.
        ...(r.mode !== "config" && { mode: r.mode }),
      };
      const after: View = { ...input, project: dir.project, timeZone: input.timeZone!, enabled: true };
      checkSchedule(after);
      checkAssistant(after);
      checkWorktree(host, after);
      return { host, input, after, note: r.note, resolved: r.mode };
    }
    const entry = await taskOf(ctx, a.taskId!);
    const { task, project } = entry;
    const host = await entry.host();
    const before = viewOf(task, project);
    if (op === "run" || op === "delete") return { host, before, after: before };
    if (op === "pause") {
      const after = { ...before, enabled: !a.paused };
      if (after.enabled && !before.enabled) checkSchedule(after);
      return { host, before, after, patch: { enabled: after.enabled } };
    }
    if (a.side !== undefined && a.project === undefined) throw new ToolError("`side` goes with `project`.");
    const { taskId: _, side: _side, ...changes } = a;
    if (!Object.values(changes).some((v) => v !== undefined)) throw new ToolError("Give at least one field to change.");
    // That session can have any mode: no text of the Assistant runs there.
    if (task.target?.kind === "session" && RUN_FIELDS.some((k) => a[k] !== undefined)) throw new ToolError(SESSION_ONLY_USER);
    const patch: ScheduledTaskPatch = {};
    const after: View = { ...before };
    const set = <K extends keyof ScheduledTaskPatch & keyof View>(k: K, v: View[K]) => {
      (patch as Record<string, unknown>)[k] = v ?? null;
      after[k] = v;
    };
    for (const k of ["name", "prompt", "schedule", "timeZone", "effort", "model"] as const) if (a[k] !== undefined) set(k, a[k]);
    const moves = a.project !== undefined || !!a.assistant;
    if (moves) {
      const dir = await placeOf(ctx, a);
      if (dir.host.side !== host.side) throw new ToolError("A task cannot move to another computer. Create it there and delete this one.");
      // An unchanged folder stays out of the patch: the scheduler refuses a folder change of a task with a check command.
      if (dir.cwd !== before.cwd) {
        if (task.checkCommand !== undefined) throw new ToolError("This task has a check command. Only the user can move it to another project.");
        set("cwd", dir.cwd);
        if (a.assistant && a.newWorktree === undefined && before.target.kind === "worktree") set("target", { kind: "main" });
      }
      after.project = dir.project;
    }
    if (a.newWorktree !== undefined) set("target", { kind: a.newWorktree ? "worktree" : "main" });
    const runsChange = RUN_FIELDS.some((k) => a[k] !== undefined);
    if (runsChange) await host.load?.(after.cwd);
    if (a.engine !== undefined) {
      checkEngine(host, a.engine);
      // The model and effort belong to the old Engine.
      if (a.engine !== (before.engine ?? host.projectDefaults(before.cwd).engine)) {
        if (a.model === undefined) set("model", undefined);
        if (a.effort === undefined) set("effort", undefined);
      }
      set("engine", a.engine);
    }
    let note: string | undefined;
    let resolved: PermissionMode | undefined;
    // What runs changes: the mode is resolved again, so no text of the Assistant runs in bypass or with an unset mode.
    if (runsChange) {
      const defaults = host.projectDefaults(after.cwd);
      const engine = after.engine ?? defaults.engine;
      const r = host.resolve(from, {
        engine,
        model: after.model,
        mode: a.mode ?? (task.mode === "bypassPermissions" ? undefined : task.mode),
        prompt: a.prompt,
        autoModel: defaults.engine === engine ? defaults.model : undefined,
      });
      if (a.model !== undefined) set("model", r.model);
      resolved = r.mode;
      note = r.note;
      // An unset mode means OpenCode's config only while the Engine is pinned: a later Project default could run it higher.
      if (r.mode === "config" && after.engine === undefined) set("engine", engine);
      const mode = r.mode === "config" ? undefined : r.mode;
      if (mode !== task.mode) set("mode", mode);
    }
    if (a.schedule !== undefined || a.timeZone !== undefined) checkSchedule(after);
    checkAssistant(after);
    if (moves || a.newWorktree !== undefined) checkWorktree(host, after);
    return { host, before, after, patch, note, resolved };
  }

  /** The mode of each approved card, by call. A denied one leaves nothing. */
  const allowed = new Map<string, PermissionMode>();
  const key = (sessionId: string, op: Op, a: unknown) => `${sessionId}\0${op}\0${JSON.stringify(a)}`;
  /** The plan of an approved call: refused when it is not what the card showed. */
  async function approved(ctx: DaemonToolCtx, op: Op, a: Args) {
    const k = key(ctx.sessionId, op, a);
    const card = allowed.get(k);
    allowed.delete(k);
    const p = await plan(ctx, op, a);
    if (card !== undefined && card !== p.resolved) throw new ToolError("Your permission mode changed while the user looked at the card. Call the tool again.");
    return p;
  }

  const own = (v: View) => v.target.kind === "session";
  const unsetWords = (v: View) => (inAssistant(v.cwd) ? "Default" : "Project default");
  const modeWords = (v: View) => (own(v) ? "The session's own" : v.mode ? MODE_NAMES[v.mode] : v.engine === "opencode" ? MODE_NAMES.config : unsetWords(v));
  const engineWords = (v: View) => own(v) ? "The session's own" : [v.engine ? ENGINE_NAMES[v.engine] : unsetWords(v), v.model && `model ${v.model}`, v.effort && `effort ${v.effort}`].filter(Boolean).join(", ");
  const projectWords = (v: View) => (inAssistant(v.cwd) ? `None: the Assistant, with the projects it has access to on ${v.engine ? ENGINE_NAMES[v.engine] : "its engine"}` : `${v.project} (${v.cwd})`);
  const whenWords = (v: View) => `${scheduleWords(v.schedule)} (${v.timeZone})`;
  const runInWords = (v: View) => inAssistant(v.cwd) ? "New Assistant session" : ({ session: "Existing session", worktree: "New worktree", main: "Project folder" })[v.target.kind];
  function nextWords(op: Op, v: View) {
    if (op === "run") return "Now";
    if (op === "delete" || !v.enabled) return "None";
    if (v.schedule.kind === "manual") return scheduleWords(v.schedule);
    const [next] = nextRuns(v.schedule, v.timeZone, Date.now(), 1, v.endAt);
    return next === undefined ? "None" : timeWords(next, v.timeZone);
  }

  function rows(op: Op, { host, before, after, note }: Plan): PermissionDetails {
    const changed = (words: (v: View) => string) => {
      const next = words(after);
      const old = before && words(before);
      return old === undefined || old === next ? next : `${old} → ${next}`;
    };
    return [
      ...(host.side ? [{ label: "Side", value: host.side }] : []),
      ...(before && before.name !== after.name ? [{ label: "Name", value: `${before.name} → ${after.name}` }] : []),
      { label: "Project", value: changed(projectWords) },
      { label: "Schedule", value: changed(whenWords) },
      { label: "Next run", value: nextWords(op, after) },
      { label: "Permission mode", value: `${changed(modeWords)}${note ? `. ${note.replace("the worker runs", "the task runs")}` : ""}` },
      { label: "Engine", value: changed(engineWords) },
      { label: "Run in", value: changed(runInWords) },
      ...(after.endAt && after.schedule.kind === "cron" ? [{ label: "Ends", value: `${after.endAt.replace("T", " ")} (${after.timeZone})` }] : []),
      ...(after.checkCommand ? [{ label: "Check command", value: after.checkCommand }] : []),
      { label: before && before.prompt !== after.prompt ? "New prompt" : "Prompt", value: after.prompt },
    ];
  }

  /** What the input itself says, for a call that will fail. */
  function rawRows(a: Record<string, unknown>): PermissionDetails {
    return (
      [
        ["Task", "taskId"],
        ["Name", "name"],
        ["Side", "side"],
        ["Project", "project"],
        ["Assistant", "assistant"],
        ["Schedule", "schedule"],
        ["Time zone", "timeZone"],
        ["Permission mode", "mode"],
        ["Engine", "engine"],
        ["Model", "model"],
        ["Prompt", "prompt"],
      ] as const
    ).flatMap(([label, k]) => (a[k] === undefined ? [] : [{ label, value: typeof a[k] === "string" ? (a[k] as string) : JSON.stringify(a[k]) }]));
  }

  const card = (op: Op, shape: z.ZodRawShape, verb: (i: Record<string, unknown>) => string): Pick<ScheduleTool, "title" | "details"> => ({
    title: async (ctx, i) => {
      const name = op === "create" ? i.name : ((await scope.tasks(ctx)).find((t) => t.task.id === i.taskId)?.task.name ?? i.taskId);
      return `${verb(i)} scheduled task "${String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 80)}"`;
    },
    details: async (ctx, i) => {
      const parsed = z.object(shape).safeParse(i);
      try {
        if (!parsed.success) throw new ToolError(`Invalid input: ${z.prettifyError(parsed.error)}`);
        const p = await plan(ctx, op, parsed.data as Args);
        const { resolved } = p;
        const onAllow = () => {
          allowed.set(key(ctx.sessionId, op, parsed.data), resolved!);
          if (allowed.size > SHOWN_MAX) allowed.delete(allowed.keys().next().value!);
        };
        return { details: rows(op, p), ...(resolved !== undefined && { onAllow }) };
      } catch (e) {
        if (!(e instanceof ToolError)) console.error(`scheduled task card failed:`, e);
        const reason = (e as Error).message.replace(/([^.!?])$/, "$1.");
        return { details: [...rawRows(i), { label: "Problem", value: `${reason} The call will fail.` }] };
      }
    },
  });

  const cut = (text: string, max: number) => (text.length > max ? text.slice(0, max) : text);
  const runRow = (r: ScheduledRun, zone: string) => ({
    outcome: r.outcome,
    trigger: r.trigger,
    due: timeWords(r.due, zone),
    ...(r.startedAt && { startedAt: timeWords(r.startedAt, zone) }),
    ...(r.endedAt && { endedAt: timeWords(r.endedAt, zone) }),
    ...(r.reason && { reason: r.reason.message }),
    ...(r.sessionId && { sessionId: r.sessionId }),
  });
  function row(t: ScheduledTaskRow, project: string, max = 200, side?: string) {
    const unset = inAssistant(t.cwd) ? "default" : UNSET;
    return {
      taskId: t.id,
      name: t.name,
      project,
      ...(side && { side }),
      path: t.cwd,
      schedule: t.schedule,
      when: scheduleWords(t.schedule),
      timeZone: t.timeZone,
      nextRuns: t.nextRuns.map((n) => timeWords(n, t.timeZone)),
      state: t.active ? "running" : t.enabled ? "active" : "paused",
      runIn: inAssistant(t.cwd) ? "assistant" : { session: "existing session", worktree: "new worktree", main: "project" }[t.target.kind],
      ...(t.target.kind === "session" && { targetSessionId: t.target.sessionId }),
      engine: t.engine ?? (t.target.kind === "session" ? OWN : unset),
      model: t.model ?? (t.target.kind === "session" ? OWN : unset),
      effort: t.effort ?? (t.target.kind === "session" ? OWN : unset),
      mode: t.mode ?? (t.target.kind === "session" ? OWN : unset),
      ...(t.endAt && { endAt: t.endAt }),
      ...(t.notify === false && { notify: false }),
      ...(t.pauseReason && { pauseReason: t.pauseReason.message }),
      prompt: cut(t.prompt, max),
      ...(t.prompt.length > max && { promptCut: true }),
      ...(t.checkCommand && { checkCommand: t.checkCommand }),
      ...(t.last && { last: { outcome: t.last.outcome, at: timeWords(t.last.startedAt ?? t.last.at, t.timeZone), ...(t.last.reason && { reason: t.last.reason.message }), ...(t.last.sessionId && { sessionId: t.last.sessionId }) } }),
    };
  }

  const taskId = z.string().min(1).max(100);
  const project = z.string().min(1).max(4096);
  const fields = {
    name: z.string().trim().min(1).max(200),
    // Stored as written, so no trim.
    prompt: z.string().max(100_000).refine((v) => !!v.trim(), "prompt must not be blank"),
    project,
    schedule: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("cron"), expr: z.string().min(1).max(200) }),
      z.object({ kind: z.literal("once"), at: z.string().min(1).max(20) }),
      z.object({ kind: z.literal("manual") }),
    ]),
    timeZone: z.string().min(1).max(100).optional(),
    newWorktree: z.boolean().optional(),
    engine: z.enum(ENGINES).optional(),
    model: z.string().trim().min(1).max(100).optional(),
    effort: z.enum(EFFORTS as [Effort, ...Effort[]]).optional(),
    mode: z.enum(MODES).optional(),
  };
  const side = (scope.sideArg ? { side: z.string().min(1).max(200).optional() } : {}) as { side: z.ZodOptional<z.ZodString> };
  const assistant = (scope.assistant ? { assistant: z.literal(true).optional() } : {}) as { assistant: z.ZodOptional<z.ZodLiteral<true>> };
  const createShape = { ...fields, project: project.optional(), ...side, ...assistant };
  const updateShape = { taskId, ...side, ...assistant, ...fields, name: fields.name.optional(), prompt: fields.prompt.optional(), project: project.optional(), schedule: fields.schedule.optional() };
  const pauseShape = { taskId, paused: z.boolean() };
  const idShape = { taskId };
  const searchHint = "scheduled task cron recurring repeat every day automation";
  const SCHEDULE = "`schedule`: {kind:\"cron\", expr} with 5 fields (`0 9 * * 1-5` = weekdays at 09:00), {kind:\"once\", at:\"YYYY-MM-DDTHH:mm\"} wall time, or {kind:\"manual\"} (only on request). `timeZone`: IANA name, default the daemon's.";

  const save = async (ctx: DaemonToolCtx, op: "create" | "update", a: Args) => {
    const p = await approved(ctx, op, a);
    const task = ok(op === "create" ? await p.host.create(p.input!) : await p.host.update(a.taskId!, p.patch!));
    return { task: row(task, p.after.project, 200, p.host.side), ...(p.note && { modeNote: p.note.replace("the worker runs", "the task runs") }) };
  };

  const tools: ScheduleTool[] = [
    {
      name: "schedules_list",
      description: scope.words.list,
      shape: scope.ownProject ? {} : { project: project.optional(), ...side },
      permission: "allow",
      searchHint,
      run: async (ctx, a: { project?: string; side?: string }) => {
        if (a.side !== undefined && a.project === undefined) throw new ToolError("`side` goes with `project`.");
        const only = a.project === undefined ? undefined : await scope.folder(ctx, a.project, a.side);
        const zone = daemonZone();
        const tasks = (await scope.tasks(ctx)).filter((t) => !only || (t.dirs.includes(only.cwd) && t.side === only.host.side)).map((t) => row(t.task, t.project, 200, t.side));
        const notes = scope.notes?.() ?? [];
        return { now: timeWords(Date.now(), zone), timeZone: zone, tasks, ...(notes.length && { notes }) };
      },
    },
    {
      name: "schedule_read",
      description: `One Scheduled task with its prompt and its runs, newest first (\`limit\`, default 20). A run's sessionId can be read and watched with the session tools. A prompt marked \`promptCut\` is longer than shown: never rewrite it from this text.`,
      shape: { taskId, limit: z.number().int().min(1).max(100).optional() },
      permission: "allow",
      searchHint,
      run: async (ctx, a: { taskId: string; limit?: number }) => {
        const t = await taskOf(ctx, a.taskId);
        const { runs } = ok(await (await t.host()).history(a.taskId));
        return { task: row(t.task, t.project, PROMPT_CUT, t.side), runs: runs.slice(0, a.limit ?? 20).map((r) => runRow(r, t.task.timeZone)) };
      },
    },
    {
      name: "schedule_create",
      description: `Create a Scheduled task: \`prompt\` runs in a new session of ${scope.words.createWhere} at each due time. That session does not have this conversation and no user is present, so the prompt must stand alone. ${SCHEDULE} \`newWorktree\`: each run in a new git worktree. \`mode\`: default, acceptEdits, plan or auto (${scope.words.mode}). \`engine\`: ${scope.words.engine}. The user approves this call.`,
      shape: createShape,
      permission: "ask",
      searchHint,
      ...card("create", createShape, () => "Create"),
      run: (ctx, a: Args) => save(ctx, "create", a),
    },
    {
      name: "schedule_update",
      description: `Change a Scheduled task: only the fields you give. ${SCHEDULE} A change of what runs (prompt, project${scope.assistant ? ", assistant" : ""}, newWorktree, engine, model, effort, mode) sets the mode again: never bypass and never unset; a task in another mode keeps it unless you give \`mode\`. The user approves this call.`,
      shape: updateShape,
      permission: "ask",
      searchHint,
      ...card("update", updateShape, () => "Change"),
      run: (ctx, a: Args) => save(ctx, "update", a),
    },
    {
      name: "schedule_pause",
      description: "Pause (`paused: true`) or resume a Scheduled task. The user approves this call.",
      shape: pauseShape,
      permission: "ask",
      searchHint,
      ...card("pause", pauseShape, (i) => (i.paused === false ? "Resume" : "Pause")),
      run: async (ctx, a: Args) => {
        const p = await approved(ctx, "pause", a);
        return { task: row(ok(await p.host.update(a.taskId!, p.patch!)), p.after.project, 200, p.host.side) };
      },
    },
    {
      name: "schedule_run",
      description: "Run a Scheduled task now. The session starts after the reply: schedule_read then gives its id. The user approves this call.",
      shape: idShape,
      permission: "ask",
      searchHint,
      ...card("run", idShape, () => "Run"),
      run: async (ctx, a: Args) => {
        const p = await approved(ctx, "run", a);
        return { run: runRow(ok(await p.host.runNow(a.taskId!)), p.after.timeZone) };
      },
    },
    {
      name: "schedule_delete",
      description: "Delete a Scheduled task and its run history; the sessions stay. The user approves this call.",
      shape: idShape,
      permission: "ask",
      searchHint,
      ...card("delete", idShape, () => "Delete"),
      run: async (ctx, a: Args) => {
        const p = await approved(ctx, "delete", a);
        ok(await p.host.remove(a.taskId!));
        return { deleted: true };
      },
    },
  ];
  return tools.map((t) => ({
    ...t,
    ...(scope.alwaysAsk && t.permission === "ask" && { alwaysAsk: true as const }),
    ...(scope.refuse && { refuse: (ctx: Ctx) => scope.refuse!(ctx, t.permission === "ask") }),
  }));
}
