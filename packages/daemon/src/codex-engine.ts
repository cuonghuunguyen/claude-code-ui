// The Codex Engine (docs/spec.md "Codex engine"): experimental. A session is a thread of the daemon's app-server.
import { randomUUID } from "node:crypto";
import { capabilitiesFromSupport, permissionModesFor, type Effort, type Part, type PermissionMode, type Question, type SupportTable, type TokenUsage } from "@claude-ui/protocol";
import { gap, type Engine, type EngineSession, type Reply, type Restored } from "./engine.ts";
import { DeniedRetryError } from "./denied-retry.ts";
import type { Session, SessionOpts, SessionSettings } from "./session.ts";
import type { CodexServer, ThreadHandler } from "./codex-server.ts";
import { CODEX_MODES, policyOf, START_POLICY, THREAD_CONFIG, verdictOf } from "./codex-modes.ts";
import { CodexMapper, commandText } from "./codex-parts.ts";

type Json = Record<string, any>;

const LATER = "Not in this version of claude-ui yet.";
const later = { gap: LATER };

export const CODEX_SUPPORT: SupportTable = {
  shell: "supported", permissions: "supported", questions: "supported", interrupt: "supported", contextUsage: "supported",
  subagents: later, inlineTask: later, forkRun: later, rewind: later, steering: later, effort: later, aside: later, planMeter: later, slashCommands: later, quickCompactInPlace: later,
  deniedRetry: { gap: "Codex only tells its reviewer about the user's approval; the reviewer can deny the call again." },
  backgroundSubagents: { gap: "Codex starts no turn of the parent when a background subagent ends." },
  fileRewind: { gap: "Codex's revert changes the conversation only; it does not restore files." },
  agents: { gap: "Codex has no primary agents to run a session as." },
  account: { gap: "Codex has one login per CODEX_HOME; there is no account switch." },
  providers: { gap: "Codex signs in through its own account; claude-ui offers no provider sign-in for it." },
  quickCompactKeepsTasks: { gap: "thread/revert restarts the thread and ends its background commands." },
  share: { gap: "Codex has no share link for a session." },
};
export const CODEX_CAPABILITIES = capabilitiesFromSupport(CODEX_SUPPORT, { permissionModes: CODEX_MODES });

/** Every Codex model takes Codex's own reviewer (auto mode). */
export const codexModes = (o: { allowBypass?: boolean }) => permissionModesFor({ ...o, supportsAuto: true, modes: CODEX_MODES });

const MODE_NOTICE = "Permission mode changed: it applies from the next prompt. Stop the turn to apply it now.";
/** A Stop without Codex's `turn/completed` ends the turn here. */
const STOP_WAIT_MS = 10_000;
const LIMITS = new Set(["usageLimitExceeded", "rateLimitExceeded"]);

type Turn = {
  id?: string;
  mode: PermissionMode;
  at: number;
  bash?: true;
  /** `turn/start` is on its way or done: a Stop must interrupt it. */
  sent?: true;
  stopped?: true;
  /** `turn/interrupt` was sent. */
  interrupted?: true;
  usage: TokenUsage;
  failed?: true;
  limit?: true;
  stopTimer?: NodeJS.Timeout;
};

/** The model and effort the user configured for `cwd`: read per turn, the user may edit `config.toml`. */
async function defaults(server: CodexServer, cwd: string): Promise<{ model: string; effort: string | null }> {
  const { config } = await server.request<{ config?: Json }>("config/read", { cwd });
  let model = config?.model as string | undefined;
  if (!model) model = (await server.request<{ data: Json[] }>("model/list", {})).data.find((m) => m.isDefault)?.model;
  if (!model) throw new Error("Codex names no default model; set `model` in its config.toml or choose one here");
  return { model, effort: config?.model_reasoning_effort ?? null };
}

class CodexSession implements EngineSession, ThreadHandler {
  staleLogin = false;
  private readonly mapper = new CodexMapper();
  private model: string;
  private mode: PermissionMode;
  private turn?: Turn;
  /** The mode of the last turn: a child of it can ask after it ended. */
  private lastTurnMode?: PermissionMode;
  /** The app-server holds the thread: no resume is needed. A created thread is held. */
  private loaded = true;
  private detach?: () => void;
  /** JSON-RPC request id → card id of the requests that wait for the user. */
  private readonly asks = new Map<number | string, string>();
  private received = 0;
  private receivedAt = 0;

  constructor(
    private readonly server: CodexServer,
    private readonly engine: Engine,
    private readonly session: Session,
    private readonly opts: SessionOpts,
  ) {
    this.model = opts.model ?? "default";
    const wanted = opts.permissionMode ?? "default";
    this.mode = engine.permissionModes({ allowBypass: opts.allowBypass }).includes(wanted) ? wanted : "default";
  }

  private get id() {
    return this.session.id;
  }

  private emitAll(parts: Part[]) {
    for (const p of parts) this.session.emit(p);
  }

  private notice(id: string, text: string) {
    this.session.emit({ type: "notice", id, level: "warning", text });
  }

  begin() {
    this.detach = this.server.attach(this.id, this);
  }

  settings = (): SessionSettings => ({ model: this.model, permissionMode: this.mode, effort: "default" });
  subscribed() {}
  beforeStateEvent() {}
  idle() {}
  bashCwdPinned = () => false;

  prompt(text: string, images: string[] = []): string {
    if (this.turn || this.session.currentState() !== "idle") throw new Error("Wait for the turn to end");
    const id = randomUUID();
    this.mapper.own.add(id);
    this.session.emit({ type: "user_text", id, text, images, at: Date.now() });
    const input = [...(text ? [{ type: "text", text }] : []), ...images.map((url) => ({ type: "image", url }))];
    void this.run({}, async (turn) => {
      const d = await defaults(this.server, this.session.cwd);
      const model = this.model === "default" ? d.model : this.model;
      if (turn.stopped) return;
      turn.sent = true;
      const r = await this.server.request<{ turn?: { id?: string } }>("turn/start", { threadId: this.id, clientUserMessageId: id, input, ...policyOf(turn.mode, model, d.effort) });
      turn.id ??= r?.turn?.id;
      // A Stop while the request was on its way.
      if (turn.stopped && this.turn === turn) await this.sendInterrupt(turn);
    });
    return id;
  }

  /** A turn of `send`, started on a loaded thread; a failure ends it with a notice. */
  private async run(o: { bash?: true }, send: (turn: Turn) => Promise<void>) {
    const turn: Turn = { ...o, mode: this.mode, at: Date.now(), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 } };
    this.turn = turn;
    this.lastTurnMode = turn.mode;
    this.session.setState("running");
    try {
      await this.ensureLoaded();
      if (this.turn !== turn) return;
      await send(turn);
    } catch (err) {
      if (this.turn !== turn) return;
      const message = (err as Error).message;
      this.notice(`error:${randomUUID()}`, /active writer/i.test(message) ? "This session is open in another Codex. Close it there and send again." : message);
      turn.failed = true;
      this.finish(turn);
    }
  }

  private async ensureLoaded() {
    if (this.loaded) return;
    await this.server.request("thread/resume", { threadId: this.id, cwd: this.session.cwd, excludeTurns: true, ...START_POLICY, config: THREAD_CONFIG });
    this.loaded = true;
    this.opts.onLiveChange?.(this.id);
  }

  notify(method: string, p: Json, threadId: string) {
    this.received++;
    this.receivedAt = Date.now();
    // Also of a child's request.
    if (method === "serverRequest/resolved") {
      const card = this.asks.get(p.requestId);
      this.asks.delete(p.requestId);
      if (card) this.session.cancel(card, "answered elsewhere");
      return;
    }
    // A child's turns and items are not shown in this version; its turn end does not end ours.
    if (threadId !== this.id) return;
    const turn = this.turn;
    switch (method) {
      case "turn/started":
        if (turn && !turn.id) turn.id = p.turn.id;
        // A Stop that came before the turn had an id.
        if (turn?.stopped) void this.sendInterrupt(turn);
        return;
      case "turn/completed": {
        if (!turn || (turn.id && turn.id !== p.turn.id)) return;
        turn.id = p.turn.id;
        if (p.turn.status === "interrupted") turn.stopped = true;
        if (p.turn.status === "failed") {
          turn.failed = true;
          this.fail(turn, p.turn.error);
        }
        return this.finish(turn, p.turn.durationMs);
      }
      case "error": {
        if (p.willRetry || !turn) return;
        turn.id ??= p.turnId;
        return this.fail(turn, p.error);
      }
      case "warning":
        return this.notice(`warning:${randomUUID()}`, p.message);
      case "thread/tokenUsage/updated":
        return this.usage(p.tokenUsage);
      case "thread/closed":
        this.loaded = false;
        return;
      default: {
        const running = this.working();
        this.emitAll(this.mapper.event(method, p));
        // The last background command ended: the session is free again.
        if (!this.turn && running && !this.working() && this.session.currentState() === "idle") this.session.setState("idle");
      }
    }
  }

  private fail(turn: Turn, error: Json | undefined) {
    if (!error) return;
    if (LIMITS.has(error.codexErrorInfo)) turn.limit = true;
    this.notice(`error:${turn.id}`, error.message ?? "The turn failed.");
  }

  private usage(u: Json) {
    const last = u.last;
    if (this.turn) {
      const sum = this.turn.usage;
      sum.inputTokens += last.inputTokens - last.cachedInputTokens;
      sum.outputTokens += last.outputTokens;
      sum.cacheReadTokens += last.cachedInputTokens;
      sum.cacheCreationTokens += last.cacheWriteInputTokens ?? 0;
    }
    const max: number | undefined = u.modelContextWindow;
    if (!max) return;
    const used: number = last.totalTokens;
    this.session.emit({ type: "context_usage", id: "context_usage", usage: { totalTokens: used, maxTokens: max, percentage: Math.round((used / max) * 100), categories: [{ name: "Used", tokens: used, kind: "used" }, { name: "Free", tokens: Math.max(max - used, 0), kind: "free" }] } });
  }

  private finish(turn: Turn, durationMs?: number) {
    if (this.turn !== turn) return;
    this.turn = undefined;
    clearTimeout(turn.stopTimer);
    this.emitAll(this.mapper.endTurn());
    const key = turn.id ?? randomUUID();
    if (turn.stopped) this.session.emit({ type: "turn_interrupted", id: `interrupted:${key}` });
    else if (!turn.bash) this.session.emit({ type: "turn_result", id: `turn:${key}`, durationMs: durationMs ?? Date.now() - turn.at, usage: turn.usage, isError: !!turn.failed });
    this.session.setState("idle");
    // After idle, like claude-engine: the queue hold of onLimitStop lands before the queue's deferred kick.
    if (turn.limit && !turn.stopped) this.opts.onLimitStop?.(this.id, undefined, true);
    else this.opts.onTurnEnded?.(this.id);
  }

  ask(method: string, p: Json, reply: (result: unknown) => void, threadId: string, requestId: number | string): boolean {
    // A request outside every turn has no mode to judge it by: refused.
    let turnMode = this.turn?.mode ?? this.lastTurnMode;
    if (!turnMode) return false;
    // A child can be of an earlier turn than the last one: what only full access accepts unasked is asked for it.
    if (threadId !== this.id && turnMode === "bypassPermissions") turnMode = "default";
    switch (method) {
      case "item/commandExecution/requestApproval": {
        const itemId: string = p.itemId;
        const command = this.mapper.call(itemId)?.input ?? { command: commandText(p), ...(p.cwd && { cwd: p.cwd }) };
        // A child's call is not in the mapper.
        this.approve("command", turnMode, { itemId, tool: "Bash", input: command, title: p.reason ?? undefined }, reply, requestId);
        return true;
      }
      case "item/fileChange/requestApproval": {
        const files = this.mapper.files(p.itemId);
        const first = files[0];
        const paths = files.map((f) => (f.input as Json).file_path);
        const title = files.length > 1 ? `Codex asks to change ${files.length} files: ${paths.join(", ")}` : (p.reason ?? (first ? undefined : "Codex asks to change files"));
        this.approve("file", turnMode, { itemId: p.itemId, tool: first?.tool ?? "Edit", input: first?.input ?? {}, title }, reply, requestId);
        return true;
      }
      case "mcpServer/elicitation/request": {
        const meta = p._meta;
        const answer = (action: "accept" | "decline") => reply({ action, content: null, _meta: null });
        if (meta?.codex_approval_kind !== "mcp_tool_call") {
          this.notice(`elicitation:${randomUUID()}`, `The MCP server ${p.serverName} asked for input; claude-ui cannot show it yet.`);
          answer("decline");
          return true;
        }
        const tool = `mcp__${p.serverName}__${meta.tool_name}`;
        const itemId = (threadId === this.id && this.mapper.mcpCall(tool)) || randomUUID();
        this.approve("mcp", turnMode, { itemId, tool, input: meta.tool_params ?? {}, title: p.message }, (r) => answer((r as { decision: string }).decision === "accept" ? "accept" : "decline"), requestId);
        return true;
      }
      case "item/tool/requestUserInput":
        this.question(p, reply, requestId);
        return true;
      case "item/permissions/requestApproval":
        this.notice(`permissions:${randomUUID()}`, "Codex asked for more permissions; claude-ui grants none. Choose another permission mode.");
        reply({ permissions: {}, scope: "turn" });
        return true;
      default:
        return false;
    }
  }

  private approve(kind: "command" | "file" | "mcp", turnMode: PermissionMode, c: { itemId: string; tool: string; input: unknown; title?: string }, reply: (result: unknown) => void, requestId: number | string) {
    const decline = () => {
      this.emitAll(this.mapper.deny(c.itemId));
      reply({ decision: "decline" });
    };
    const verdict = verdictOf(kind, turnMode, this.mode);
    if (verdict === "decline") return decline();
    if (verdict === "accept") return reply({ decision: "accept" });
    // Its own id per request: a retry without sandbox asks again for the same item.
    const id = `codex:${randomUUID()}`;
    this.asks.set(requestId, id);
    this.session.request({
      part: { type: "permission_request", id, requestId: id, toolUseId: c.itemId, tool: c.tool, input: c.input, ...(c.title && { title: c.title }), noEdit: true, suggestions: [], settled: false, at: Date.now() },
      reply: (r) => {
        const answeredElsewhere = !this.asks.delete(requestId);
        if (answeredElsewhere) return;
        // `accept` only, never for the session: a grant for a file or a command rule outlives the mode.
        if (r.kind === "allow") reply({ decision: "accept" });
        else decline();
      },
    });
  }

  private question(p: Json, reply: (result: unknown) => void, requestId: number | string) {
    const asked: Json[] = p.questions ?? [];
    if (asked.some((q) => q.isSecret)) {
      this.notice(`secret:${randomUUID()}`, "Codex asked for a secret; claude-ui does not collect secrets.");
      return reply({ answers: {} });
    }
    const texts = new Map<string, string>();
    const questions: Question[] = asked.map((q) => {
      const text = texts.has(q.question) ? `${q.question} (${q.header})` : q.question;
      texts.set(text, q.id);
      return { question: text, header: q.header, options: (q.options ?? []).map((o: Json) => ({ label: o.label, description: o.description ?? "" })), multiSelect: false, ...(!q.options?.length && { input: { type: "text" as const } }) };
    });
    const id = `codex:${randomUUID()}`;
    this.asks.set(requestId, id);
    this.session.request({
      part: { type: "question", id, requestId: id, toolUseId: p.itemId, questions, settled: false, at: Date.now() },
      reply: (r: Reply) => {
        if (!this.asks.delete(requestId)) return;
        const answers = r.kind === "answer" ? r.answers : {};
        reply({ answers: Object.fromEntries(Object.entries(answers).flatMap(([text, answer]) => (texts.has(text) ? [[texts.get(text)!, { answers: [answer] }]] : []))) });
      },
    });
  }

  private async sendInterrupt(turn: Turn) {
    if (!turn.id || turn.interrupted) return;
    turn.interrupted = true;
    const commands = this.mapper.runningCommands();
    for (const c of commands) this.mapper.stop(c.itemId);
    try {
      await this.server.request("turn/interrupt", { threadId: this.id, turnId: turn.id });
      // An interrupt ends the turn, not its commands.
      if (commands.length) await this.server.request("thread/backgroundTerminals/clean", { threadId: this.id });
    } catch (err) {
      this.notice(`stop_failed:${randomUUID()}`, `Could not stop the turn in Codex: ${(err as Error).message}`);
    }
  }

  async interrupt() {
    const turn = this.turn;
    if (!turn) {
      // A child's request can wait while no turn runs.
      this.session.interruptPending();
      const commands = this.mapper.runningCommands();
      if (!commands.length) return;
      for (const c of commands) this.mapper.stop(c.itemId);
      await this.server.request("thread/backgroundTerminals/clean", { threadId: this.id });
      return;
    }
    if (turn.stopped) return;
    turn.stopped = true;
    // First: a request answered after the turn ended is not sent.
    this.session.interruptPending();
    if (!turn.sent) return this.finish(turn);
    turn.stopTimer = setTimeout(() => {
      this.notice(`stop_timeout:${randomUUID()}`, "Codex did not confirm the Stop; the turn is ended here.");
      this.finish(turn);
    }, STOP_WAIT_MS);
    turn.stopTimer.unref();
    await this.sendInterrupt(turn);
  }

  ended(err: Error) {
    this.loaded = false;
    this.asks.clear();
    this.session.cancelAll("Codex stopped");
    const turn = this.turn;
    this.emitAll(this.mapper.lost());
    if (turn) {
      this.notice(`crash:${randomUUID()}`, `${err.message}. Send a prompt to continue.`);
      turn.failed = true;
      this.finish(turn);
    } else if (this.session.currentState() === "idle") this.session.setState("idle");
    this.opts.onLiveChange?.(this.id);
  }

  localDraft = async () => undefined;

  setModel = async (model: string) => {
    if (model !== "default") {
      const { data } = await this.server.request<{ data: Json[] }>("model/list", {});
      if (!data.some((m) => m.model === model)) throw new Error(`Model ${model} is not available for a Codex session`);
    }
    this.model = model;
    this.session.emit({ type: "session_model", id: "session_model", model });
    this.opts.onSettings?.(this.settings(), this.id, ["model"]);
  };

  setPermissionMode = async (mode: PermissionMode) => {
    if (!this.engine.permissionModes({ allowBypass: this.opts.allowBypass }).includes(mode)) throw new Error(`permission mode ${mode} is not enabled`);
    if (mode === this.mode) return;
    this.mode = mode;
    this.session.emit({ type: "session_permission_mode", id: "session_permission_mode", mode });
    this.opts.onSettings?.(this.settings(), this.id, ["permissionMode"]);
    if (this.turn && !this.turn.bash) this.notice(`mode:${randomUUID()}`, MODE_NOTICE);
  };

  setEffort = async (effort: Effort) => {
    if (effort !== "default") gap(CODEX_SUPPORT, "effort");
  };

  setAgent = async () => gap(CODEX_SUPPORT, "agents");
  refreshAgents = async () => gap(CODEX_SUPPORT, "agents");
  inlineTask = async () => gap(CODEX_SUPPORT, "inlineTask");
  forkRun = async () => gap(CODEX_SUPPORT, "forkRun");
  stopSubagent = async () => gap(CODEX_SUPPORT, "subagents");
  /** Codex cannot move a running command to the background. */
  backgroundShell = async () => false;
  allowDenied = (): string | undefined => {
    throw new DeniedRetryError("unsupported", (CODEX_SUPPORT.deniedRetry as { gap: string }).gap);
  };
  alwaysAllowDenied = async () => this.allowDenied();

  stopShell = async (id: string) => {
    if (!this.mapper.runningCommands().some((c) => c.itemId === id)) return false;
    const { data } = await this.server.request<{ data: Json[] }>("thread/backgroundTerminals/list", { threadId: this.id });
    const found = data.find((t) => t.itemId === id);
    if (!found) return false;
    this.mapper.stop(id);
    await this.server.request("thread/backgroundTerminals/terminate", { threadId: this.id, processId: found.processId });
    return true;
  };

  shellOutput = async (toolUseId: string) => {
    const output = this.mapper.output(toolUseId);
    return output === undefined ? undefined : { output, truncated: false };
  };

  previewRewind = async () => gap(CODEX_SUPPORT, "rewind");
  rewind = async () => gap(CODEX_SUPPORT, "rewind");
  sync = async () => {};

  close = async () => {
    await this.interrupt().catch(() => {});
    clearTimeout(this.turn?.stopTimer);
    this.turn = undefined;
    this.detach?.();
    if (this.server.running() && this.loaded) await this.server.request("thread/unsubscribe", { threadId: this.id }).catch(() => {});
  };

  activity = () => ({ received: this.received, at: this.receivedAt, progress: this.received });
  live = () => this.server.running();
  reloadPlugins = async () => undefined;
  restartQuery() {}
  releaseQuery = () => false;
  externalTurnRunning = () => false;
  untitled = () => false;

  /** `thread/shellCommand` runs without sandbox or question: the user typed the command. */
  bash(command: string) {
    void this.run({ bash: true }, async (turn) => {
      turn.sent = true;
      await this.server.request("thread/shellCommand", { threadId: this.id, command });
    });
  }

  bashRunning = () => !!this.turn?.bash;
  working = () => !this.turn && this.mapper.runningCommands().length > 0;
  takesQueued = () => !this.turn && this.session.pendingCount() === 0;
  compactBlock = () => LATER;
  quickCompacting = () => false;
  compactInPlace = async () => gap(CODEX_SUPPORT, "quickCompactInPlace");
}

export const createCodexEngine = (server: CodexServer): Engine => {
  const engine: Engine = {
    name: "codex",
    support: CODEX_SUPPORT,
    capabilities: CODEX_CAPABILITIES,
    permissionModes: codexModes,
    open: (session: Session, opts: SessionOpts, _restored?: Restored) => new CodexSession(server, engine, session, opts),
  };
  return engine;
};
