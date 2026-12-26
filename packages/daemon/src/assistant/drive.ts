// Assistant tools of slice "drive" (docs/spec.md "Assistant: drive"): start, steer and manage sessions of Projects with access.
// Every prompt carries ASSISTANT_ORIGIN and links the target to the Assistant session; content only goes to projects with access.
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { basename, sep } from "node:path";
import { z } from "zod";
import { ASSISTANT_ORIGIN, EFFORTS, ENGINES, engineOf, type Effort, type Engine, type PermissionMode } from "@claude-ui/protocol";
import { AGENT_COMMAND_REFUSAL, matchAutoModeCommand } from "../auto-mode-commands.ts";
import { ToolError } from "../daemon-mcp.ts";
import { BackgroundRunningError } from "../engine.ts";
import { CODEX_DONT_ASK, workerMode } from "../orchestration.ts";
import type { Session } from "../session.ts";
import { BATCH, eachItem, exactlyOne } from "./batch.ts";
import type { AssistantTool, AssistantToolSet } from "./tools.ts";

const UNKNOWN = "unknown project or session";
const MODES = ["default", "acceptEdits", "plan", "auto"] as const;
const REWIND_MODES = ["code", "conversation", "both"] as const;
const ENGINE_NAMES: Record<Engine, string> = { claude: "Claude", opencode: "OpenCode", codex: "Codex" };
const STOP_WAIT_MS = 10_000;
const busy = (s: Session) => ["running", "needs_input"].includes(s.info().state);
const head = (t: string, n = 80) => t.replace(/\s+/g, " ").trim().slice(0, n);

type Proj = { name: string; path: string; worktrees: { name: string; path: string }[] };

export const driveTools: AssistantToolSet = (deps, access) => {
  const norm = (p: string) => (deps.real(p) ?? p).replace(/[\\/]+$/, "");
  const within = (dir: string, p: string) => p === dir || p.startsWith(dir + sep) || p.startsWith(`${dir}/`);
  const abs = (p: string) => p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p);

  /** Every Project of this daemon with its linked worktrees, ones without access too: a session of a no-access Project nested in one with access must match its own Project (`need` then refuses), not the parent. */
  async function projectsOf(): Promise<Proj[]> {
    const list = await deps.list();
    return list.projects
      .map((path) => ({
        name: basename(path),
        path: norm(path),
        worktrees: (list.worktrees?.[path] ?? []).filter((w) => !w.main && !w.outsideRoots && !w.removing).map((w) => ({ name: basename(w.path), path: norm(w.path) })),
      }));
  }
  /** The folder access is asked about for `cwd` (linked worktree, else Project: the longest match) and its Project's name. */
  function scopeOf(projects: Proj[], cwd: string) {
    const c = norm(cwd);
    let best: { dir: string; project: Proj } | undefined;
    for (const project of projects) {
      for (const w of project.worktrees) if (within(w.path, c) && (!best || w.path.length > best.dir.length)) best = { dir: w.path, project };
      if (within(project.path, c) && (!best || project.path.length > best.dir.length)) best = { dir: project.path, project };
    }
    return best;
  }
  /** A folder with access for `cwd`: throws unknown (outside every Project) or the request_access hint (no access). */
  async function fullScope(cwd: string) {
    const scope = scopeOf(await projectsOf(), cwd);
    if (!scope) throw new ToolError(UNKNOWN);
    access.need(scope.dir, scope.project.name);
    return scope;
  }
  /** The folder a session_start names: exactly one of project (name or path), worktree (name or path), cwd. */
  async function startDir(a: { project?: string; worktree?: string; cwd?: string }) {
    const given = [a.project, a.worktree, a.cwd].filter((x) => x !== undefined).length;
    if (given !== 1) throw new ToolError("Give exactly one of project, worktree or cwd.");
    const projects = await projectsOf();
    let dir: string;
    if (a.cwd !== undefined) dir = a.cwd;
    else if (a.worktree !== undefined) {
      const hits = abs(a.worktree) ? [] : projects.flatMap((p) => p.worktrees.filter((w) => w.name === a.worktree).map((w) => w.path));
      if (hits.length > 1) throw new ToolError(`Several worktrees are named ${a.worktree}: give the path.`);
      dir = hits[0] ?? (abs(a.worktree) ? a.worktree : "");
    } else {
      const named = abs(a.project!) ? [] : projects.filter((p) => p.name === a.project);
      if (named.length > 1) throw new ToolError(`Several projects are named ${a.project}: give the path (${named.map((p) => p.path).join(", ")})`);
      dir = named[0]?.path ?? (abs(a.project!) ? a.project! : "");
    }
    if (!dir) throw new ToolError(UNKNOWN);
    const scope = scopeOf(projects, dir);
    if (!scope) throw new ToolError(UNKNOWN);
    access.need(scope.dir, scope.project.name);
    if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new ToolError(`Not a folder on this computer: ${dir}`);
    // A session runs in its folder and the app lists that folder as a Project of its own, without access: only a Project or a linked worktree is a start folder.
    if (norm(dir) !== scope.dir) throw new ToolError(`Start in the project or one of its worktrees (${scope.dir}): a session in a subfolder would become a project of its own without your access.`);
    return { cwd: norm(dir), project: scope.project.name };
  }

  /** A session of a Full-access Project: not an Assistant session, not an Aside. Refused while its Engine is off, like the user's own requests (engine-off.ts); `stop`: not then. */
  async function target(sessionId: string, stop = false) {
    const link = deps.links.get(sessionId);
    const loc = link?.assistant || link?.ownerId || link?.forkOf || link?.inlineOf ? undefined : await deps.locate(sessionId);
    if (!loc) throw new ToolError(UNKNOWN);
    const scope = await fullScope(loc.cwd);
    const off = stop ? undefined : deps.catalogues.ownerOf(sessionId, loc.live)?.off?.();
    if (off) throw new ToolError(off.message);
    return { ...scope, cwd: loc.cwd, live: loc.live };
  }
  async function live(sessionId: string, stop = false) {
    await target(sessionId, stop);
    const s = deps.sessions.get(sessionId) ?? (await deps.find(sessionId));
    if (!s) throw new ToolError("The session transcript is gone.");
    return s;
  }
  const titleOf = async (id: string) => {
    try {
      const s = deps.sessions.get(id) ?? (await deps.find(id, true));
      return s ? (await deps.catalogues.ownerOf(id, s)?.title(s)) || "session" : "session";
    } catch {
      return "session";
    }
  };
  const changed = () => deps.broadcast({ type: "sessions.changed" });
  /** Marks `id` as driven by this Assistant session (its prompts carry ASSISTANT_ORIGIN). */
  const mark = (id: string, from: string, watch?: boolean) => deps.links.set(id, { assistantId: from, ...(watch && { watchedBy: from }) });
  const assistantMode = (id: string): PermissionMode => deps.sessions.get(id)?.info().permissionMode ?? "default";
  const modelRow = (m = "default") => deps.models().find((r) => r.value === m || r.resolvedModel === m);
  const unknownModel = (m?: string) => m !== undefined && deps.models().length > 0 && !modelRow(m);

  /** Why no session starts on `engine` now: the tools of a running Assistant are fixed, so its schema names every Engine. */
  const engineOff = (engine: Engine) => {
    const c = deps.catalogues.byName(engine);
    if (!c) return `This daemon has no ${ENGINE_NAMES[engine]}.`;
    const off = c.off?.();
    return off && `${off.message} Only the user can turn it on.`;
  };

  /** The prompt with its origin prefix (a slash command goes bare: a prefix would stop the CLI reading it as a command); throws the reason it is not taken. Resolves to whether it steered a running turn. */
  async function deliver(s: Session, text: string, from: string, prefix = true) {
    if (matchAutoModeCommand(text)) throw new ToolError(AGENT_COMMAND_REFUSAL);
    const steering = busy(s);
    // As a user's send does: a scheduled automatic continue would otherwise follow the Assistant's text.
    deps.cancelContinue(s.id);
    const err = await deps.sendPrompt(s, (prefix ? ASSISTANT_ORIGIN : "") + text);
    if (err) throw new ToolError(`Not sent: ${err.message}`);
    // Only a prompt that was taken marks the session as driven.
    mark(s.id, from);
    changed();
    return steering;
  }
  async function settled(s: Session) {
    for (const end = Date.now() + STOP_WAIT_MS; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (!busy(s)) return true;
    return !busy(s);
  }

  const id = z.string().min(1).max(100);
  const sendTitle = (verb: string) => async (_c: unknown, i: Record<string, unknown>) => `${verb} "${await titleOf(String(i.sessionId))}": ${head(String(i.text ?? i.command ?? ""))}`;

  /** Tokens of the open batch cards (see `batch`). */
  const cardTokens = new Set<string>();

  const tools: AssistantTool[] = [
    {
      name: "session_start",
      description:
        "Start a new session that runs `prompt` as its first turn. Exactly one target: `project` (main checkout, name or path), `worktree` (name or path of a linked worktree) or `cwd` (the path of a Project or of a linked worktree). Needs Full access. `mode`: default, acceptEdits, plan or auto (absent = your own mode; never bypass). `engine`: claude (default), opencode or codex; `model` is one of that engine (OpenCode: provider/model). `watch` (default true): you get its events. The user approves this call.",
      shape: {
        project: z.string().min(1).max(4096).optional(),
        worktree: z.string().min(1).max(4096).optional(),
        cwd: z.string().min(1).max(4096).optional(),
        prompt: z.string().min(1).max(100_000),
        model: z.string().trim().min(1).max(100).optional(),
        effort: z.enum(EFFORTS as [Effort, ...Effort[]]).optional(),
        mode: z.enum(MODES).optional(),
        engine: z.enum(ENGINES).optional(),
        watch: z.boolean().optional(),
      },
      permission: "ask",
      title: (_c, i) => {
        const engine = ENGINES.find((e) => e === i.engine) ?? "claude";
        const off = engineOff(engine);
        return `Start ${engine === "claude" ? "" : `${ENGINE_NAMES[engine]} `}session in ${String(i.project ?? i.worktree ?? i.cwd ?? "")}: ${off ? `${off.replace(/\.$/, "")}, the call will fail` : head(String(i.prompt ?? ""))}`;
      },
      run: async (ctx, a: { project?: string; worktree?: string; cwd?: string; prompt: string; model?: string; effort?: Effort; mode?: (typeof MODES)[number]; engine?: Engine; watch?: boolean }) => {
        const dir = await startDir(a);
        const engine = a.engine ?? "claude";
        const off = engineOff(engine);
        if (off) throw new ToolError(off);
        const claude = engine === "claude";
        // The other Engines know their own models: a wrong one fails there.
        if (claude && unknownModel(a.model)) throw new ToolError(`Unknown model ${a.model}. Valid values: ${deps.models().map((r) => r.value).join(", ")}.`);
        if (matchAutoModeCommand(a.prompt)) throw new ToolError(AGENT_COMMAND_REFUSAL);
        const model = claude && a.model !== undefined ? (modelRow(a.model)?.value ?? a.model) : a.model;
        const { mode, note } = workerMode(assistantMode(ctx.sessionId), a.mode, !claude || !!modelRow(model)?.supportsAutoMode, deps.models().length > 0, false, engine === "opencode");
        if (engine === "codex" && mode === "dontAsk") throw new ToolError(CODEX_DONT_ASK);
        const s = await deps.createSession(dir.cwd, { model, permissionMode: mode, effort: a.effort }, engine);
        const watched = a.watch !== false;
        const err = await deps.sendPrompt(s, ASSISTANT_ORIGIN + a.prompt);
        if (err) throw new ToolError(`Session ${s.id} was created but its first prompt failed: ${err.message}`);
        mark(s.id, ctx.sessionId, watched);
        changed();
        return { sessionId: s.id, cwd: dir.cwd, project: dir.project, mode, watched, ...(note && { modeNote: note }) };
      },
    },
    {
      name: "session_send",
      description:
        "Send text to a session of a project you have access to: steers its running turn (`queued: true`), else starts a new turn. The text is marked as coming from you. The user approves this call. Many sessions in one call: `sessionIds` with one `text`, or `messages: [{sessionId, text}]` (at most 20); one approval card lists them and the user may untick some; the reply is `results: [{sessionId, ok, queued | error}]`, one failing session does not stop the others.",
      shape: {
        sessionId: id.optional(),
        sessionIds: z.array(id).min(1).max(BATCH.send, `At most ${BATCH.send} sessions per call: split the list.`).optional(),
        messages: z.array(z.object({ sessionId: id, text: z.string().min(1).max(100_000) })).min(1).max(BATCH.send, `At most ${BATCH.send} sessions per call: split the list.`).optional(),
        text: z.string().min(1).max(100_000).optional(),
        unticked: z.array(id).max(BATCH.send).optional().describe("Set by the user's approval card. Never set it yourself."),
        untickedToken: z.string().max(100).optional().describe("Set by the user's approval card. Never set it yourself."),
      },
      permission: "ask",
      alwaysLoad: true,
      title: async (c, i) => {
        const n = Array.isArray(i.sessionIds) ? i.sessionIds.length : Array.isArray(i.messages) ? i.messages.length : 0;
        if (Array.isArray(i.sessionIds)) return `Send to ${n} sessions: ${head(String(i.text ?? ""))}`;
        if (Array.isArray(i.messages)) return `Send to ${n} sessions`;
        return sendTitle("Send to")(c, i);
      },
      batch: async (_c, i) => {
        // The card's token marks `unticked` as the user's: run ignores one without a live token (a model's own value).
        const token = randomUUID();
        cardTokens.add(token);
        if (cardTokens.size > 200) cardTokens.delete(cardTokens.values().next().value!);
        const row = async (sid: string, detail?: string) => {
          const label = await titleOf(sid);
          return { id: sid, label: label === "session" ? sid : label, ...(detail !== undefined && { detail }) };
        };
        if (Array.isArray(i.sessionIds)) return { key: "sessionIds", token, rows: await Promise.all((i.sessionIds as string[]).map((sid) => row(sid))) };
        if (Array.isArray(i.messages)) return { key: "messages", token, rows: await Promise.all((i.messages as { sessionId: string; text: string }[]).map((m) => row(m.sessionId, head(m.text)))) };
        return undefined;
      },
      run: async (ctx, a: { sessionId?: string; sessionIds?: string[]; messages?: { sessionId: string; text: string }[]; text?: string; unticked?: string[]; untickedToken?: string }) => {
        exactlyOne(a, ["sessionId", "sessionIds", "messages"], "Give exactly one of sessionId, sessionIds or messages.");
        if (a.messages && a.text !== undefined) throw new ToolError("text goes inside each message with messages.");
        if (!a.messages && a.text === undefined) throw new ToolError("text is required.");
        const dup = a.messages?.find((m, i) => a.messages!.findIndex((x) => x.sessionId === m.sessionId) !== i);
        if (dup) throw new ToolError(`Session ${dup.sessionId} is listed twice in messages: put its texts in one message.`);
        // Only the user's card edit marks rows unticked: its token is live and used once.
        const user = a.untickedToken !== undefined && cardTokens.delete(a.untickedToken);
        const unticked = user ? a.unticked : undefined;
        if (a.sessionId !== undefined) {
          const s = await live(a.sessionId);
          const queued = await deliver(s, a.text!, ctx.sessionId);
          return { sessionId: s.id, queued };
        }
        const items = a.messages ?? a.sessionIds!.map((sessionId) => ({ sessionId, text: a.text! }));
        return {
          results: await eachItem(items.map((m) => m.sessionId), "sessionId", async (sid, i) => {
            const s = await live(sid);
            return { queued: await deliver(s, items[i]!.text, ctx.sessionId) };
          }, "session_send", unticked),
        };
      },
    },
    {
      name: "session_command",
      description: "Run a slash command (`/compact`, `/clear`, ...) in a session of a project you have access to. Commands that change the auto mode classifier are refused. The user approves this call.",
      shape: { sessionId: id, command: z.string().regex(/^\/?[A-Za-z0-9_.:-]{1,100}$/, "command is a slash command name"), args: z.string().max(10_000).optional() },
      permission: "ask",
      title: sendTitle("Run command in"),
      run: async (ctx, a: { sessionId: string; command: string; args?: string }) => {
        const s = await live(a.sessionId);
        const text = `/${a.command.replace(/^\//, "")}${a.args ? ` ${a.args}` : ""}`;
        const queued = await deliver(s, text, ctx.sessionId, false);
        return { sessionId: s.id, queued };
      },
    },
    {
      name: "session_interrupt",
      description: "Interrupt the running turn of a session of a project you have access to (its pending requests are cancelled).",
      shape: { sessionId: id },
      permission: "allow",
      run: async (_ctx, a: { sessionId: string }) => {
        const s = await live(a.sessionId, true);
        await s.interrupt();
        await settled(s);
        return { state: s.info().state };
      },
    },
    {
      name: "session_close",
      description: "Close the CLI process of a session of a project you have access to (a running turn is interrupted first). The transcript stays; session_send resumes it. Refused while an idle session runs background work; a running turn is interrupted first, which also stops its background subagents.",
      shape: { sessionId: id },
      permission: "allow",
      run: async (_ctx, a: { sessionId: string }) => {
        const s = await live(a.sessionId);
        if (busy(s)) {
          await s.interrupt();
          if (!(await settled(s))) throw new ToolError(`Session ${s.id} did not stop within ${STOP_WAIT_MS / 1000} s; try again.`);
          // A foreground run the interrupt ended may still count as work: Stop on the idle session drops it (claude-engine.ts resetWorking).
          if (s.working()) await s.interrupt();
        }
        try {
          if (s.live()) s.restartQuery();
        } catch (e) {
          throw e instanceof BackgroundRunningError ? new ToolError(`Not closed: ${e.message}`) : e;
        }
        changed();
        return { closed: true };
      },
    },
    {
      name: "session_configure",
      description: "Change a session's model, effort, permission mode or agent (Claude: agent type). mode: default, acceptEdits, plan or auto (never bypass). The user approves this call.",
      shape: {
        sessionId: id,
        model: z.string().trim().min(1).max(100).optional(),
        effort: z.enum(EFFORTS as [Effort, ...Effort[]]).optional(),
        mode: z.enum(MODES).optional(),
        agent: z.string().min(1).max(200).optional(),
      },
      permission: "ask",
      title: async (_c, i) => `Configure "${await titleOf(String(i.sessionId))}": ${["model", "effort", "mode", "agent"].filter((k) => i[k] !== undefined).map((k) => `${k} ${String(i[k])}`).join(", ")}`,
      run: async (_ctx, a: { sessionId: string; model?: string; effort?: Effort; mode?: (typeof MODES)[number]; agent?: string }) => {
        const s = await live(a.sessionId);
        if (!s.isLive()) throw new ToolError(`session ${s.id} is ${s.info().state}`);
        const claude = engineOf(s.info()) === "claude";
        if (claude && unknownModel(a.model)) throw new ToolError(`Unknown model ${a.model}. Valid values: ${deps.models().map((r) => r.value).join(", ")}.`);
        try {
          if (a.model !== undefined) await s.setModel((claude && modelRow(a.model)?.value) || a.model);
          if (a.effort !== undefined) await s.setEffort(a.effort);
          if (a.mode !== undefined) await s.setPermissionMode(a.mode);
          if (a.agent !== undefined) await s.setAgent(a.agent);
        } catch (e) {
          throw new ToolError(`Not changed: ${(e as Error).message}`);
        }
        changed();
        const i = s.info();
        return { model: i.model, effort: i.effort, mode: i.permissionMode, ...(a.agent && { agent: a.agent }) };
      },
    },
    {
      name: "session_fork",
      description: "Fork a session of a project you have access to into a new session with the same history. The user approves this call.",
      shape: { sessionId: id, title: z.string().trim().min(1).max(200).optional() },
      permission: "ask",
      title: async (_c, i) => `Fork "${await titleOf(String(i.sessionId))}"`,
      run: async (ctx, a: { sessionId: string; title?: string }) => {
        const s = await live(a.sessionId);
        const owner = deps.catalogues.ownerOf(s.id, s);
        if (!owner?.fork) throw new ToolError("This engine cannot fork a session.");
        let forked: Awaited<ReturnType<NonNullable<typeof owner.fork>>>;
        try {
          forked = await owner.fork(s, a.title ? { title: a.title } : undefined);
        } catch (e) {
          throw new ToolError(`Not forked: ${(e as Error).message}`);
        }
        if ("unavailable" in forked) throw new ToolError(forked.unavailable);
        // The fork starts with the settings of its source, as `session.fork` does.
        const src = s.info();
        deps.links.set(forked.id, { assistantId: ctx.sessionId, model: src.model, permissionMode: src.permissionMode, effort: src.effort, ...(src.agent && { agent: src.agent }) });
        changed();
        return { sessionId: forked.id };
      },
    },
    {
      name: "session_rewind",
      description: "Rewind a session of a project you have access to to a user message (`userMessageId`, a `user_text` part id from session_read): code, conversation or both. The user approves this call.",
      shape: { sessionId: id, userMessageId: z.string().min(1).max(200), mode: z.enum(REWIND_MODES) },
      permission: "ask",
      title: async (_c, i) => `Rewind "${await titleOf(String(i.sessionId))}" (${String(i.mode)})`,
      run: async (_ctx, a: { sessionId: string; userMessageId: string; mode: (typeof REWIND_MODES)[number] }) => {
        const s = await live(a.sessionId);
        if (busy(s)) throw new ToolError(`Session ${s.id} is ${s.info().state}: interrupt it first.`);
        deps.cancelContinue(s.id);
        try {
          await s.rewind(a.userMessageId, a.mode);
        } catch (e) {
          throw new ToolError(`Not rewound: ${(e as Error).message}`);
        }
        changed();
        return { ok: true };
      },
    },
    {
      name: "session_rename",
      description: "Rename a session of a project you have access to.",
      shape: { sessionId: id, title: z.string().trim().min(1).max(200) },
      permission: "allow",
      run: async (_ctx, a: { sessionId: string; title: string }) => {
        const t = await target(a.sessionId);
        try {
          await deps.catalogues.ownerOf(a.sessionId, t.live)?.rename(a.sessionId, t.cwd, a.title);
        } catch (e) {
          throw new ToolError(`Not renamed: ${(e as Error).message}`);
        }
        changed();
        return { title: a.title };
      },
    },
    {
      name: "session_archive",
      description: "Archive (true) or restore (false) a session of a project you have access to.",
      shape: { sessionId: id, archived: z.boolean() },
      permission: "allow",
      run: async (_ctx, a: { sessionId: string; archived: boolean }) => {
        const t = await target(a.sessionId);
        try {
          await deps.catalogues.ownerOf(a.sessionId, t.live)?.archive(a.sessionId, t.cwd, a.archived);
        } catch (e) {
          throw new ToolError(`Not archived: ${(e as Error).message}`);
        }
        changed();
        return { archived: a.archived };
      },
    },
    {
      name: "session_delete",
      description: "Delete a session and its transcript for good, only when the user is done with it. A running or waiting session is refused. The user approves this call.",
      shape: { sessionId: id },
      permission: "ask",
      title: async (_c, i) => `Delete session "${await titleOf(String(i.sessionId))}"`,
      run: async (_ctx, a: { sessionId: string }) => {
        await target(a.sessionId);
        const err = await deps.deleteSessionById(a.sessionId);
        if (err) throw new ToolError(err.code === "session_running" ? `Session ${a.sessionId} is running or waiting for input: interrupt it first.` : `Not deleted: ${err.message}`);
        changed();
        return { deleted: true };
      },
    },
  ];
  return tools;
};
