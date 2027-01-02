// The Codex Engine (docs/spec.md "Codex engine"): experimental. A session is a thread of the daemon's app-server.
import { CODEX_APP_COMMANDS } from "./app-command-tables.ts";
import { randomUUID } from "node:crypto";
import { capabilitiesFromSupport, CODEX_OFF, EFFORTS, gapReason, inlineNoticeText, inlineOrphan, ORCHESTRATION_KEEPWARM, ORCHESTRATION_NOTICE, PEER_LINK, PEER_MESSAGE, permissionModesFor, type Effort, type EffortLevel, type Part, type PermissionMode, type Question, type RewindMode, type RewindPreview, type SlashCommand, type SupportTable, type TokenUsage } from "@claude-ui/protocol";
import { isAside } from "./aside.ts";
import { BackgroundRunningError, gap, type Engine, type EngineSession, type Reply, type Restored } from "./engine.ts";
import { DeniedRetryError } from "./denied-retry.ts";
import { clearSession, LOCAL_COMMANDS } from "./opencode-engine.ts";
import type { Session, SessionOpts, SessionSettings } from "./session.ts";
import { mapLimit } from "./session-scan.ts";
import type { SessionLogin } from "./codex-account.ts";
import { CODEX_CONFIG, learnSecrets } from "./codex-config.ts";
import type { CodexServer, ThreadHandler } from "./codex-server.ts";
import { CODEX_MODES, isStricter, policyOf, START_POLICY, THREAD_CONFIG, verdictOf } from "./codex-modes.ts";
import { CodexAgents, type StoredChild } from "./codex-agents.ts";
import { inlineTask, type CodexBackground } from "./codex-inline.ts";
import { INLINE_NOTICE, SUBAGENT_ITEMS, commandText, hunksOf, isFork, isInline, type CodexMapper } from "./codex-parts.ts";
import { forkRun, storedResult, validLinks, type BackgroundEnd, type BackgroundStore, type ForkLinks, type ForkStore, type Run, type RunHost, type ThreadRun } from "./codex-run.ts";
import { InlineBackground } from "./inline-background.ts";
import type { ForkSpec, InlineHooks, InlineResult, InlineSpec } from "./inline-types.ts";
import { ToolCalls } from "./codex-tools.ts";

type Json = Record<string, any>;

export const CODEX_SUPPORT: SupportTable = {
  shell: "supported", permissions: "supported", questions: "supported", interrupt: "supported", contextUsage: "supported", steering: "supported", effort: "supported",
  rewind: "supported", slashCommands: "supported", aside: "supported", forkAt: "supported", subagents: "supported", backgroundSubagents: "supported", forkRun: "supported", idleStop: "supported", planMeter: "supported",
  inlineTask: "supported", forkSession: "supported", review: "supported", goal: "supported",
  deniedRetry: { gap: "Codex only tells its reviewer about the user's approval; the reviewer can deny the call again." },
  fileRewind: { gap: "Codex's revert changes the conversation only; it does not restore files." },
  agents: { gap: "Codex has no primary agents to run a session as." },
  account: { gap: "Codex has one login per CODEX_HOME; there is no account switch." },
  providers: { gap: "Codex signs in with one account in Settings › Engines; there is no provider list." },
  quickCompact: { gap: "Codex stores no message without a turn: a digest would not show in the session. Use /compact." },
  quickCompactInPlace: { gap: "Codex's revert deletes the history; claude-ui does not do that for a compact." },
  quickCompactKeepsTasks: { gap: "thread/revert restarts the thread and ends its background commands." },
  share: { gap: "Codex has no share link for a session." },
};
export const CODEX_CAPABILITIES = capabilitiesFromSupport(CODEX_SUPPORT, { permissionModes: CODEX_MODES, modelList: "onDemand", config: CODEX_CONFIG, appCommands: CODEX_APP_COMMANDS });

/** Every Codex model takes Codex's own reviewer (auto mode). */
export const codexModes = (o: { allowBypass?: boolean }) => permissionModesFor({ ...o, supportsAuto: true, modes: CODEX_MODES });

/** Run by the daemon, only when typed alone. */
export const CODEX_COMMANDS: SlashCommand[] = [
  ...LOCAL_COMMANDS.filter((c) => c.name === "compact" || c.name === "clear").map(({ aliases: _, ...c }) => c),
  { name: "review", description: "Review the uncommitted changes", argumentHint: "[instructions]" },
  { name: "goal", description: "Set a goal Codex works on until it is complete", argumentHint: "[<objective>|clear|pause|resume]" },
];
/** The command that a prompt is, and its argument; with an image it is a message. Only `/review` and `/goal` take one. */
const commandOf = (text: string, images: string[]): { name: string; arg: string } | undefined => {
  const [, name, arg = ""] = (images.length ? undefined : /^\/(compact|clear|new|reset|review|goal)(?:\s+([\s\S]*))?$/.exec(text.trim())) ?? [];
  return name && (!arg || name === "review" || name === "goal") ? { name, arg: arg.trim() } : undefined;
};
/** The command starts a turn: it needs a login. */
const startsTurn = ({ name, arg }: { name: string; arg: string }) => name === "compact" || name === "review" || (name === "goal" && !["", "clear", "pause"].includes(arg));
const BUSY = "Stop the turn first";
const STRICTER_NOTICE = "Permission mode changed: it applies from the next turn. A message you send now waits for that turn. Stop the turn to apply it now.";
const WIDER_NOTICE = "Permission mode changed: it applies from the next turn. A message you send now joins the running turn, with its mode.";
const OLD_TURN = "Codex still ran the stopped turn; it was stopped again.";
const OLD_TURN_NOTICE = `${OLD_TURN} Send the prompt again.`;
const TURNS_CHANGED = "The turns of this session changed; it shows them now. Check them, then rewind again.";
/** Codex adds it after the first answer of the model in the next turn (measured), so a turn without a tool call ends before it. */
const RESULT_LATER = "The model gets the result during your next prompt, or only with the one after it.";
const REPORT_NOTICE = `Codex started a turn for the result of a subagent, with a wider permission mode than this session has now. It was stopped. ${RESULT_LATER}`;
const REWIND_NOTICE = `Codex started a turn for the result of a subagent during the rewind. It was stopped. ${RESULT_LATER}`;
const OFF_NOTICE = `Codex started a turn for the result of a subagent. It was stopped: ${CODEX_OFF} ${RESULT_LATER}`;
const UNKNOWN_NOTICE = `Codex started a turn for the result of a subagent after this session let go of it, so its permission mode is not known. It was stopped. ${RESULT_LATER}`;
const GOAL_STOPPED = "Goal paused until your next message; /goal clear removes it.";
const GOAL_NARROWED = "The permission mode is now stricter than that of the running goal turn: it was stopped and the goal is paused. /goal resume continues it in this mode.";
const GOAL_WIDE = "Codex started a turn for the goal with a wider permission mode than this session has now. It was stopped; the goal waits for your next message.";
const GOAL_UNKNOWN = "Codex continued the goal before it had the permission mode of this session. That turn was stopped; the goal waits for your next message.";
const GOAL_REWIND = "Codex started a turn for the goal during the rewind. It was stopped; the goal waits for your next message.";
const GOAL_OFF = `Codex started a turn for the goal. It was stopped: ${CODEX_OFF}`;
const NO_GOAL = "No goal is set. /goal <objective> sets one.";
const JOINED_NOTICE = "Your prompt joined that turn. Send it again.";
const JOINED_COMMAND_NOTICE = "Your command ran in that turn and ended with it. Check what it did before you run it again.";
const AGAIN_NOTICE = `${OLD_TURN} Try again.`;
/** A Stop without Codex's `turn/completed` ends the turn here. */
const STOP_WAIT_MS = 10_000;
/** A cut without an answer keeps the thread this long: Codex can still do it and tell. */
const LATE_CUT_MS = 60_000;
/** The longest a stricter mode holds the next prompt while Codex ends what runs wider. */
const NARROW_WAIT_MS = 3_000;
/** Codex can start the turn of a new subagent before it reports the spawn (measured: some ms). */
const SPAWN_WAIT_MS = 1_000;
/** An accepted interrupt: the wait for the end of the turn. */
const END_WAIT_MS = 1_000;
/** After the end of a background subagent Codex starts a turn of the session within some ms, or none (multi-agent v1, Plan mode). */
const REPORT_WAIT_MS = 1_000;
/** A turn that Codex began before it took new rules can be told after that answer (measured: some ms). */
const RULES_MS = 500;
/** An older answer about the subagents is no proof for a delete. */
const PROOF_MAX_MS = 2_000;
/** The saved children of a session: one counts 1, each of its turns 1. */
const RECORD_MAX = 1_000;
/** The end of an inline task lets a prompt of the daemon's queue go first: how often it looks. */
const QUEUE_WAIT_MS = 250;
const LIMITS = new Set(["usageLimitExceeded", "rateLimitExceeded"]);
/** A thread that Codex keeps no more, or never stored. */
export const GONE = /no rollout found|not loaded/i;
/** A thread before its first message: Codex lists no turns of it. */
export const EMPTY = /not materialized yet/i;
/** Another Codex process has the thread open. */
export const LOCKED = /active writer/i;
export const OPEN_ELSEWHERE = "This session is open in another Codex. Close it there and try again.";
/** Every kind of thread that is not a session of the user's (`thread/list`). */
export const CHILD_KINDS = ["subAgent", "subAgentReview", "subAgentCompact", "subAgentThreadSpawn", "subAgentOther", "unknown"];
/** Codex deletes no thread whose history a fork still uses. */
export const FORKED = /forked history still references|while attached thread/i;
/** Codex answered with an error: it did nothing. */
const REFUSED = /^Codex refused the request/;
/** Codex runs no turn, or another one, or one that takes no message. */
const NOT_ACTIVE = /no active turn|expected active turn|not ?steerable/i;
const APPROVAL_KINDS = new Set(["command", "humanCommand", "writeStdin"]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Items that end inside one answer of the model; any other one is a call, whose output goes with the next request to the model. */
const NO_CALL = new Set(["agentMessage", "reasoning", "plan", "userMessage", "subAgentActivity"]);

/** Waits for the work, not longer than `ms`; the work goes on. */
async function atMost(ms: number, work: Promise<unknown>): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([work, new Promise((r) => (timer = setTimeout(r, ms)))]).finally(() => clearTimeout(timer));
}

/** A prompt; `n`: its place in the order they were sent. */
type Message = { id: string; n: number; text: string; input: Json[]; /** The daemon tells the end of this background inline task: never shown, and never the user's to send again. */ task?: string };

type Turn = {
  id?: string;
  /** The prompt that started it. */
  message?: Message;
  mode: PermissionMode;
  at: number;
  bash?: true;
  /** `/compact`. */
  compact?: true;
  /** `/review`: Codex runs it in a turn of another id (`inner`), its items and its end have the id of the answer. */
  review?: true;
  /** Codex started it itself, for the goal. */
  goal?: true;
  /** Codex started it itself, for the end of a background subagent: the turn that started that one. */
  root?: string;
  /** Codex ended it, but the answer to `next` can still say that its prompt joined it. */
  over?: Json;
  /** What `turn/start` told Codex. */
  rules?: { key: string; ruling: number };
  /** `turn/start` is on its way or done: a Stop must interrupt it. */
  sent?: true;
  stopped?: true;
  /** `turn/interrupt` was sent. */
  interrupted?: true;
  /** Codex said that it takes no message any more. */
  closed?: true;
  /** Its end was shown already, as the end of the turn that it joined. */
  ended?: true;
  usage: TokenUsage;
  failed?: true;
  limit?: true;
  /** The end of an inline task that joined a turn which was stopped: told again. */
  again?: boolean;
  stopTimer?: NodeJS.Timeout;
};

const NO_USAGE: TokenUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 };

/** The daemon's own prompts to a coordinator: after a Stop they start no turn. */
const isNotice = (m: Pick<Message, "text">) => [ORCHESTRATION_NOTICE, ORCHESTRATION_KEEPWARM].some((p) => m.text.startsWith(p));

/** What a Stop drops from the queue: a notice, and a Peer message or intro (no worker's text starts a turn after it). */
const dropsAtStop = (m: Pick<Message, "text">) => isNotice(m) || [PEER_MESSAGE, PEER_LINK].some((p) => m.text.startsWith(p));

/** What is kept of a turn that ended here, or that a rewind cut: its mode can be unknown. */
type Past = Partial<Pick<Turn, "mode" | "stopped" | "over">> & {
  /** The modes of its report turns: what they start names this turn as its root. */
  later?: PermissionMode[];
  /** Codex started it itself, and it was interrupted at its start. */
  refused?: true;
};

/** What a rewind to the prompt `id` cuts: the turns `cut`, not those before them, `kept`. `changed`: some turns were not shown until now. `lostAt`: when its answer was lost. */
type Cut = { id: string; cut: string[]; kept: string[]; changed: boolean; lostAt?: number };

/** A thread and what it runs: the session's own, or a child's. */
type Runner = {
  readonly mapper: CodexMapper;
};
/**
 * A child thread: `turnId` while its turn runs. `modes`: those whose policy it can have. Codex keeps the one of the spawn for all its turns;
 * loaded again after it was `unloaded`, it can also have the one of that turn (multi-agent v1). `ran`: a turn of it started since it was loaded.
 */
type Child = Runner & {
  turnId?: string;
  readonly modes: Set<PermissionMode>;
  unloaded?: true;
  ran?: true;
  /** Its spawn was seen by this session: recorded. */
  own?: true;
  /** Of the session itself, multi-agent v2: Codex tells the own thread when it ended. */
  reports?: true;
  /** The mode of the turn that spawned it is known: no other one is guessed for its first turn. */
  spawned?: true;
  /** The turn whose end Codex told on the own thread before it told it here. */
  mailed?: string;
  /** Its turns that were seen here. */
  readonly seen: Set<string>;
  /** All its turns that Codex had at the last read; null: they could not be read. */
  stored?: string[] | null;
  /** By the last read. */
  parent?: string;
  /** The turn whose stop the user was told. */
  told?: string;
  /** Its last turn that ended. */
  over?: { id: string; status: string };
  /** The tool call it runs for: it never runs again, so it is never deleted for its mode. */
  run?: Run;
  /** The turn whose stop is on its way. */
  stopping?: { turnId?: string; done: Promise<boolean> };
};

/** The model and effort the user configured for `cwd`: read per turn, the user may edit `config.toml`. */
export async function defaults(server: CodexServer, cwd: string | undefined): Promise<{ model: string; effort: string | null }> {
  const { config } = await server.request<{ config?: Json }>("config/read", { cwd });
  if (cwd) learnSecrets(server, cwd, config?.mcp_servers);
  let model = config?.model as string | undefined;
  if (!model) model = (await server.request<{ data: Json[] }>("model/list", {})).data.find((m) => m.isDefault)?.model;
  if (!model) throw new Error("Codex names no default model; set `model` in its config.toml or choose one here");
  return { model, effort: config?.model_reasoning_effort ?? null };
}

/** Every page of `thread/list` or `thread/turns/list`, at most `max`. */
export async function pages(server: CodexServer, method: string, params: Json, max = Infinity): Promise<Json[]> {
  const rows: Json[] = [];
  let cursor: string | null | undefined;
  for (let n = 0; n < max; n++) {
    const r = await server.request<{ data: Json[]; nextCursor?: string | null }>(method, { ...params, ...(cursor && { cursor }) });
    rows.push(...r.data);
    cursor = r.nextCursor;
    if (!cursor) break;
  }
  return rows;
}

/** The stored turns of a thread, oldest first. It loads nothing: another Codex keeps the thread. */
export const readTurns = (server: CodexServer, threadId: string) => pages(server, "thread/turns/list", { threadId, itemsView: "full", sortDirection: "asc", limit: 50 });

/** The stored subagents of a session, also those below another one. */
const childThreads = async (server: CodexServer, id: string): Promise<Json[]> => {
  const rows: Json[] = [];
  for (const archived of [false, true]) rows.push(...(await pages(server, "thread/list", { ancestorThreadId: id, archived, sourceKinds: CHILD_KINDS, modelProviders: [], limit: 100 })));
  return rows;
};

/** The Fork runs and inline tasks of these stored turns, with their own turns and subagents. */
async function readForks(server: CodexServer, id: string, turns: Json[], links: ForkLinks): Promise<StoredChild[]> {
  const calls = new Set(turns.flatMap((turn) => turn.items ?? []).filter((i: Json) => isFork(i) || isInline(i)).map((i: Json) => i.id));
  const read = await mapLimit(Object.entries(links).filter(([, l]) => calls.has(l.callId)), 4, async ([fork, { callId, inline }]): Promise<StoredChild[]> => {
    const own = await readTurns(server, fork).catch(() => undefined);
    return [{ id: fork, parent: id, call: callId, turns: own, ...(inline && { inline }) }, ...(own ? await readChildren(server, fork, own) : [])];
  });
  return read.flat();
}

/** The subagents and Fork runs of these stored turns, with their own turns; only read. Never rejects: a card without steps says so. */
export async function readChildren(server: CodexServer, id: string, turns: Json[], links: ForkLinks = {}): Promise<StoredChild[]> {
  const forks = await readForks(server, id, turns, links);
  return [...forks, ...(await readSubagents(server, id, turns))];
}

async function readSubagents(server: CodexServer, id: string, turns: Json[]): Promise<StoredChild[]> {
  if (!turns.some((turn) => turn.items?.some((i: Json) => SUBAGENT_ITEMS.has(i.type)))) return [];
  const failed = (err: Error) => void console.error(`reading the subagents of ${id} failed:`, err.message);
  const rows = (await childThreads(server, id).catch(failed)) ?? [];
  const read = await mapLimit(rows, 4, async (t): Promise<StoredChild> => ({ id: t.id, parent: t.parentThreadId ?? id, turns: (await readTurns(server, t.id).catch(failed)) ?? undefined }));
  // A fork has the spawns of its source, whose subagents Codex lists under the source only. One that Codex deleted fails here: its card says so.
  const known = new Set([id, ...read.map((c) => c.id)]);
  const spawnedBy = (parent: string, of: Json[] = []) =>
    of.flatMap((turn) => turn.items ?? []).flatMap((i: Json) => {
      const child: string | undefined = i.tool === "spawnAgent" ? i.receiverThreadIds?.[0] : i.type === "subAgentActivity" && i.kind === "started" ? i.agentThreadId : undefined;
      return child && !known.has(child) && known.add(child) ? [{ id: child, parent }] : [];
    });
  for (let next = [...spawnedBy(id, turns), ...read.flatMap((c) => spawnedBy(c.id, c.turns))]; next.length; ) {
    const more = await mapLimit(next, 4, async (c): Promise<StoredChild> => ({ ...c, turns: await readTurns(server, c.id).catch(() => undefined) }));
    read.push(...more);
    next = more.flatMap((c) => spawnedBy(c.id, c.turns));
  }
  return read;
}

/** What a stored session is opened with. */
export type CodexHistory = { turns: Json[]; children: StoredChild[] };

/** A saved child whose spawn was seen here: `Child.modes`, `Child.seen`. */
export type ChildRecord = { modes: PermissionMode[]; turns: string[] };
/** The saved children of a session. */
export type ChildRecords = {
  get(sessionId: string): Record<string, ChildRecord> | undefined;
  set(sessionId: string, children: Record<string, ChildRecord>): void;
};
/** The file can be damaged: such a record is none, and the child counts as one of another Codex. */
const validRecord = (r: ChildRecord | null | undefined) =>
  Array.isArray(r?.modes) && r.modes.length && r.modes.every((m) => CODEX_MODES.includes(m)) && Array.isArray(r.turns) && r.turns.every((t) => typeof t === "string") ? r : undefined;

/** What Codex says about a session's thread while it is open. */
export type ThreadChange = (id: string, change: { title?: string; archived?: boolean }) => void;

/** The effort levels Codex lists for a model; one that claude-ui does not know (`ultra`) is left out. */
export const levelsOf = (row?: Json): EffortLevel[] => EFFORTS.filter((e): e is EffortLevel => e !== "default" && !!row?.supportedReasoningEfforts?.some((s: Json) => s.reasoningEffort === e));

/** The ids of the messages of a stored turn. */
export const promptsOf = (turn: Json): string[] => (turn.items ?? []).filter((i: Json) => i.type === "userMessage").map((i: Json) => i.clientId ?? i.id);

/** The prompt `id` started this turn. Else it joined it, also a turn that Codex started itself: that one begins with the prompt when both came at once. */
export const startedBy = (turn: Json, id: string) => promptsOf(turn)[0] === id && (!turn.rootTurnId || turn.rootTurnId === turn.id);

class CodexSession implements EngineSession, ThreadHandler {
  staleLogin = false;
  private readonly agents: CodexAgents;
  /** The runs of tool calls, by card. */
  private readonly runs = new Map<string, Run>();
  private readonly own: Runner;
  /** Running command of the own thread → the mode its turn started in. */
  private readonly started = new Map<string, PermissionMode>();
  private readonly mapper: CodexMapper;
  private readonly children = new Map<string, Child>();
  /** Stop: a child that starts from now on is interrupted. Until the next turn. */
  private halted = false;
  /** The last run of `narrowNow()`: they run one after the other. */
  private narrowing = Promise.resolve();
  /** The run that waits for its turn: every call until then shares it. */
  private narrowNext: Promise<void> | undefined;
  /** v1 spawns that Codex reported as started, without the new thread: item → the thread that spawns. */
  private readonly spawning = new Map<string, string>();
  /** Children whose `thread/delete` runs. */
  private readonly deleting = new Set<string>();
  /** How often the process ended: an answer of before counts for nothing. */
  private ends = 0;
  private model: string;
  private mode: PermissionMode;
  private effort: Effort;
  private turn?: Turn;
  /** `finish()` runs: a prompt sent by a listener of its events (the repeated notice of a worker) waits for its end. */
  private finishing = false;
  /** The turn before: the user stopped it here, Codex may not have. */
  private last?: Turn;
  /** The turns that ended here, by Codex's id: a subagent or an end of one can still be reported. */
  private readonly past = new Map<string, Past>();
  /** The turn Codex runs, by its own messages. */
  private codexTurn?: string;
  /** A review's turn → the id of the turn Codex runs it in: only that one stops it. */
  private readonly inner = new Map<string, string>();
  /** The goal of the thread, as Codex last told it. While it is active Codex starts turns by itself. */
  private goal?: { objective: string; status: string };
  /** Sent while Codex started `turn` itself: it joined that one (the answer tells, or the item of a `!` command), or runs after it. */
  private next?: Turn;
  /** The modes whose rules a turn can have that Codex starts itself. More than one while Codex takes new ones; none: not known. */
  private given = new Set<PermissionMode>();
  /** `rulesKey()` of what Codex has. */
  private rules = "";
  /** The number of the last request that sends rules: an older answer says nothing. */
  private ruling = 0;
  private sharing = Promise.resolve();
  /** The end of a subagent that the running turn did not read yet. 2: what the model wrote then is over, the next request reads it. */
  private mail: 0 | 1 | 2 = 0;
  /** Subagents that ended, before Codex says so on the own thread. */
  private readonly owed = new Set<string>();
  /** A subagent ended and Codex can start a turn for it: the session still works. */
  private expecting?: NodeJS.Timeout;
  /** Given to the running turn, not read by the model yet: a Stop loses them. By prompt id. */
  private readonly joining = new Map<string, Message>();
  /** For the running turn once it takes messages, else for the next one. */
  private waiting: Message[] = [];
  /** The background inline tasks. */
  private readonly tasks = new InlineBackground<CodexBackground>();
  /** Ends of them that start a turn each, after the running one and after every prompt. */
  private notices: Message[] = [];
  /** Ends that start no turn: the model reads them with the next one. */
  private untold: Message[] = [];
  /** Looks again whether the daemon's queue sent its prompt. */
  private later?: NodeJS.Timeout;
  private sent = 0;
  /** The mode of the last turn: a child of it can ask after it ended. */
  private lastTurnMode?: PermissionMode;
  /** The app-server holds the thread and its children are known: no resume is needed. True for a created thread, not for a restored one. */
  private loaded: boolean;
  /** The last `thread/unsubscribe`: a resume waits for its answer. */
  private releasing?: Promise<unknown>;
  private detach?: () => void;
  /** JSON-RPC request id → the requests that wait for the user: the card, and the thread that asks. */
  private readonly asks = new Map<number | string, { card: string; threadId: string }>();
  private readonly tools: ToolCalls;
  private received = 0;
  private receivedAt = 0;
  private rewinding = false;
  private closed = false;
  /** A cut Codex did not answer yet: it can be done. */
  private cutting?: Cut;
  /** Makes the new session of a `/clear`. */
  private clearing?: Promise<undefined>;
  /** Codex had it when it was opened. */
  private readonly wasStored: boolean;
  /** What `localDraft()` waits for. */
  private localRun?: Promise<undefined>;
  /** Turn → the context usage at its end. */
  private readonly usages = new Map<string, { used: number; max: number }>();

  constructor(
    private readonly server: CodexServer,
    private readonly engine: CodexEngine,
    private readonly session: Session,
    private readonly opts: SessionOpts,
    /** Of a restored session, until it is shown. */
    private restored?: CodexHistory,
    private readonly changed?: ThreadChange,
    private readonly records?: ChildRecords,
    private readonly login?: SessionLogin,
    private readonly forks?: ForkStore,
    private readonly taskEnds?: BackgroundStore,
  ) {
    this.agents = new CodexAgents((text) => server.redact.text(text));
    this.mapper = this.agents.mapper(session.id);
    this.own = { mapper: this.mapper };
    this.loaded = !restored;
    this.wasStored = !!restored;
    this.model = opts.model ?? "default";
    this.effort = opts.effort ?? "default";
    const wanted = opts.permissionMode ?? "default";
    this.mode = engine.permissionModes({ allowBypass: opts.allowBypass }).includes(wanted) ? wanted : "default";
    this.tools = new ToolCalls({
      session,
      opts,
      mapper: this.mapper,
      mode: () => this.mode,
      turnMode: (turnId) => (turnId && this.turn && !this.turn.bash && !this.turn.stopped && this.turn.id === turnId ? this.turn.mode : undefined),
      settled: () => this.settled(),
    });
  }

  private get id() {
    return this.session.id;
  }

  private emitAll(parts: Part[]) {
    for (const p of parts) p.type === "notice" && p.level === "warning" ? this.notice(p.id, p.text) : this.session.emit(p);
  }

  private notice(id: string, text: string) {
    this.session.emit({ type: "notice", id, level: "warning", text: this.login?.redact(text) ?? text });
  }

  private failure(error: Json | undefined): string {
    return this.login?.failure(this.id, error) ?? error?.message ?? "The turn failed.";
  }

  /** The turn, also one of a subagent, with the error the user reads: a card shows it without `notice()`. */
  private told(turn: Json): Json {
    if (turn.status !== "failed") return turn;
    const message = this.failure(turn.error);
    return { ...turn, error: { ...turn.error, message: this.login?.redact(message) ?? message } };
  }

  begin() {
    this.detach = this.server.attach(this.id, this);
    this.session.emit({ type: "commands", id: "commands", commands: CODEX_COMMANDS });
    this.show(this.restored?.turns ?? [], this.restored?.children ?? []);
    this.restored = undefined;
  }

  /** The stored turns that are not shown yet. */
  private show(turns: Json[], children: StoredChild[]) {
    const told = (list: Json[]) => list.map((t) => this.told(t));
    this.emitAll(this.agents.history(this.mapper.history(told(turns)), children.map((c) => ({ ...c, ...(c.turns && { turns: told(c.turns) }) }))));
    this.endLost(children);
  }

  /** Background inline tasks whose end does not stand in the conversation: what is known of it shows, and the model reads it with the next turn. */
  private endLost(children: StoredChild[]) {
    for (const [callId, title] of [...this.mapper.placeholders]) {
      if (this.tasks.has(callId)) continue;
      const own = this.taskEnds?.get(this.id)?.[callId];
      const result = storedResult(own ?? this.taskEnds?.all()[callId] ?? {}, children.find((c) => c.call === callId)?.turns) ?? inlineOrphan();
      this.emitAll(this.mapper.inlineEnd(callId, result));
      if (!own?.told) this.untold.push(this.noticeOf(callId, title, result));
    }
  }

  settings = (): SessionSettings => ({ model: this.model, permissionMode: this.mode, effort: this.effort });
  subscribed() {}
  beforeStateEvent() {}
  idle() {}
  bashCwdPinned = () => false;

  prompt(text: string, images: string[] = []): string | undefined {
    if (this.rewinding) throw new Error("Rewinding; send again in a moment");
    if (this.command(text, images)) return undefined;
    // A notice of the daemon waits for the answer: nothing would send it again.
    if (!this.turn && !isNotice({ text }) && ((!this.finishing && this.session.currentState() !== "idle") || this.session.pendingCount())) throw new Error("Answer the open request first");
    const id = randomUUID();
    this.mapper.own.add(id);
    this.session.emit({ type: "user_text", id, text, images, at: Date.now() });
    this.wait({ id, n: ++this.sent, text, input: [...(text ? [{ type: "text", text }] : []), ...images.map((url) => ({ type: "image", url }))] });
    this.pump();
    return id;
  }

  /** Runs `/compact`, `/clear`, `/new`, `/reset`, `/review` and `/goal`; true when nothing goes to Codex as a prompt. */
  private command(text: string, images: string[]): boolean {
    const command = commandOf(text, images);
    const name = command?.name;
    if (this.clearing && (!command || startsTurn(command) || name === "goal")) throw new Error("Starting a new session; send again in a moment");
    if (!name) return false;
    if (name === "goal") {
      // Also while a turn runs: a goal waits for its end.
      void this.goalCommand(command.arg).catch((err: Error) => this.notice(`goal:${randomUUID()}`, `/goal failed: ${err.message}`));
      return true;
    }
    const notice = (message: string) => this.notice(`local:${randomUUID()}`, message);
    this.localRun = undefined;
    const { createHeir } = this.engine;
    // The settings are read when the thread is there: they can change until then.
    if (name !== "compact" && name !== "review")
      this.localRun = this.clearing ??= clearSession(this.session, this.opts, this.settings(), createHeir && ((cwd) => createHeir(cwd, this.settings)), notice, () => {
        // They belong to the old conversation; one that ended is told when that one goes on.
        this.tasks.stopSilently();
        this.untold.push(...this.notices.splice(0));
      }).then(() => {
        this.clearing = undefined;
        this.wake();
        this.pump();
        return undefined;
      });
    else if (this.turn || this.session.currentState() !== "idle" || this.session.pendingCount()) notice(BUSY);
    else if (name === "review") this.review(command.arg);
    else if (!this.session.transcript().length) notice("Nothing to compact yet");
    else
      void this.run({ compact: true }, async (turn) => {
        // Codex ends the old turn for the compaction, but not its commands.
        if (this.codexTurn) await this.stopOld(this.codexTurn, AGAIN_NOTICE);
        if (this.turn !== turn || turn.stopped) return;
        turn.sent = true;
        this.mapper.manualCompact = true;
        await this.server.request("thread/compact/start", { threadId: this.id });
      });
    return true;
  }

  private review(instructions: string) {
    const target = instructions ? { type: "custom", instructions } : { type: "uncommittedChanges" };
    void this.run({ review: true }, async (turn) => {
      if (this.codexTurn) await this.stopOld(this.codexTurn, AGAIN_NOTICE);
      if (this.turn !== turn || turn.stopped) return;
      // `review/start` takes no policy.
      await this.giveRulesNow();
      if (this.turn !== turn || turn.stopped) return;
      turn.sent = true;
      const r = await this.server.request<{ turn: { id: string } }>("review/start", { threadId: this.id, target });
      turn.id ??= r.turn.id;
    });
  }

  /** `turn/started` of a review: a turn of its own id, whose root is the one of the answer. */
  private reviewStarted(review: Turn, id: string, root: string) {
    review.id ??= root;
    this.inner.set(root, id);
    // Codex stores a turn for it too, which is never shown.
    this.mapper.shown.add(id);
    if (review.stopped) void this.sendInterrupt(review);
  }

  /** `/goal`, `/goal clear|pause|resume`, `/goal <objective>`. */
  private async goalCommand(arg: string) {
    const notice = (text: string) => this.session.emit({ type: "notice", id: `local:${randomUUID()}`, level: "notice", text });
    this.tools.begin();
    await this.ensureLoaded();
    if (this.closed) return;
    // The turn that the resume started is stopped; its end comes first.
    if (this.codexTurn && this.past.get(this.codexTurn)?.refused) await this.stopOld(this.codexTurn, AGAIN_NOTICE);
    const threadId = this.id;
    const current = async () => (await this.server.request<{ goal: Json | null }>("thread/goal/get", { threadId })).goal;
    if (!arg) {
      const goal = await current();
      return notice(goal ? `Goal (${goal.status}): ${goal.objective}` : NO_GOAL);
    }
    if (arg === "clear") {
      const { cleared } = await this.server.request<{ cleared: boolean }>("thread/goal/clear", { threadId });
      this.goal = undefined;
      return notice(cleared ? "Goal cleared." : NO_GOAL);
    }
    const set = (fields: Json) => this.server.request("thread/goal/set", { threadId, origin: "user", ...fields });
    if (arg === "pause") {
      if (!(await current())) return notice(NO_GOAL);
      await set({ status: "paused" });
      return notice("Goal paused. /goal resume continues it.");
    }
    const resume = arg === "resume";
    if (!(await current())) {
      if (resume) return notice(NO_GOAL);
    } else if (!resume) await this.server.request("thread/goal/clear", { threadId });
    // Before Codex can start the first turn: it takes the rules of the thread.
    await this.giveRulesNow();
    this.halted = false;
    notice(`${resume ? "Goal resumed." : `Goal set: ${arg}`}${this.mode === "plan" ? " Codex works on no goal in Plan mode: choose another permission mode, then /goal resume." : ""}`);
    await set(resume ? { status: "active" } : { objective: arg, status: "active" });
    this.expectGoal();
  }

  /** The session works until the next turn of the goal starts. */
  private expectGoal() {
    if (this.turn) return;
    const working = this.working();
    this.expect();
    this.refresh(working);
  }

  /** Codex can start the turn `id` itself, for the goal. A prompt on its way makes it its own only when Codex cannot have rules wider than the prompt's. */
  private ofGoal(id: string) {
    if (this.goal?.status !== "active" || this.past.has(id)) return false;
    const own = this.next ?? this.turn;
    if (!own) return true;
    if (own.id) return own.id !== id;
    return !own.sent || this.givenWider(own.mode);
  }

  private goalChanged(goal: Json | undefined) {
    const was = this.goal?.status === "active";
    this.goal = goal && { objective: goal.objective, status: goal.status };
    const active = this.goal?.status === "active";
    if (active && !was) this.share();
    else if (!active && was && this.expecting) {
      const working = this.working();
      this.endExpecting();
      this.refresh(working);
      this.pump();
    }
  }

  private wait(...messages: Message[]) {
    this.waiting = [...this.waiting, ...messages].sort((a, b) => a.n - b.n);
  }

  /** A joined message runs with the rights of the turn: in a stricter mode it waits for a turn of that mode. Codex takes none during a compaction. */
  private joins(turn: Turn) {
    return !turn.bash && !turn.compact && !turn.review && !turn.stopped && !turn.closed && !isStricter(this.mode, turn.mode);
  }

  /** Sends what waits: to the running turn when it takes messages, else the first one as the next turn, once no card of a subagent is open. The end of an inline task comes last and joins no turn. */
  private pump() {
    if (this.finishing) return;
    const turn = this.turn;
    if (!turn) {
      if (this.session.pendingCount()) return;
      const m = this.waiting.shift() ?? this.nextNotice();
      if (m) this.startTurn(m);
    } else if (turn.id && turn.id === this.codexTurn && this.joins(turn)) for (const m of this.waiting.splice(0)) void this.steer(turn, m);
  }

  private nextNotice(): Message | undefined {
    // A turn for the end of a subagent can begin in this moment: a request would join it.
    if (!this.notices.length || this.rewinding || this.clearing || this.closed || this.expecting) return undefined;
    if (this.server.off()) {
      const working = this.working();
      this.tellNotices();
      return void this.refresh(working);
    }
    if (!this.opts.promptQueued?.(this.id)) return this.notices.shift();
    clearTimeout(this.later);
    this.later = setTimeout(() => this.pump(), QUEUE_WAIT_MS);
    this.later.unref();
    return undefined;
  }

  private noticeOf(callId: string, title: string, result: object): Message {
    const text = inlineNoticeText({ id: callId, toolUseId: callId, title, result: { ...result } });
    return { id: `${INLINE_NOTICE}${callId}`, n: 0, text, input: [{ type: "text", text }], task: callId };
  }

  private tellNotices() {
    this.tell(...this.notices.splice(0));
  }

  /** The model reads them without a turn: now when Codex has the thread, else with the next turn. */
  private tell(...notices: Message[]) {
    this.untold.push(...notices);
    if (this.loaded && !this.closed && this.server.running()) void this.sendUntold();
  }

  private async sendUntold() {
    const notices = this.untold.splice(0);
    if (!notices.length) return;
    try {
      await this.inject(this.id, ...notices.map((m) => m.text));
    } catch (err) {
      this.untold.unshift(...notices);
      return console.error("telling Codex about the end of an inline task failed:", (err as Error).message);
    }
    // Codex shows no item of it. In a fork the end is still that of its source, which can go.
    for (const { task } of notices) this.keepEnd(task!, { ...this.taskEnds?.all()[task!], ...this.taskEnds?.get(this.id)?.[task!], told: true });
  }

  private keepEnd(callId: string, end?: BackgroundEnd) {
    // It can be deleted since.
    if (this.closed) return;
    const { [callId]: _, ...others } = this.taskEnds?.get(this.id) ?? {};
    this.taskEnds?.set(this.id, { ...others, ...(end && { [callId]: end }) });
  }

  /** A background inline task ended. `crashed`: with the process of Codex, which no notice starts again. */
  private taskEnded(callId: string, task: CodexBackground, r: InlineResult, crashed: boolean) {
    this.emitAll(this.mapper.inlineEnd(callId, r));
    if (!task.silent && !this.closed) {
      const { text: _, truncated: __, filesChanged: ___, ...end } = r;
      this.keepEnd(callId, { end });
      const notice = this.noticeOf(callId, task.title, r);
      if (r.status === "stopped" || crashed) this.tell(notice);
      else this.notices.push(notice);
      this.pump();
    }
    if (!this.turn && this.session.currentState() === "idle") this.session.setState("idle");
  }

  private stopTasks(tasks: [string, CodexBackground][]) {
    for (const [id] of tasks) this.tasks.stop(id);
    return atMost(STOP_WAIT_MS, Promise.all(tasks.map(([, t]) => t.done)));
  }

  private async steer(turn: Turn, m: Message) {
    this.joining.set(m.id, m);
    try {
      await this.server.request("turn/steer", { threadId: this.id, expectedTurnId: turn.id, clientUserMessageId: m.id, input: m.input });
    } catch (err) {
      // Read, or the turn ended meanwhile.
      if (!this.joining.delete(m.id)) return;
      const { message } = err as Error;
      // Not again after another error: Codex may have it.
      if (!NOT_ACTIVE.test(message)) return this.notice(`unsent:${m.id}`, `Could not send ${this.quoted(m)} to Codex: ${message}`);
      if (turn.stopped) return this.unread(m);
      turn.closed = true;
      this.wait(m);
      this.pump();
    }
  }

  /** A Stop: what the user sent keeps its place, a notice does not start a turn any more. */
  private takeNotices(): Message[] {
    const notices = this.waiting.filter(dropsAtStop);
    this.waiting = this.waiting.filter((m) => !dropsAtStop(m));
    return notices;
  }

  private unread(m: Message) {
    if (m.task) return this.tell(m);
    this.notice(`unread:${m.id}`, `Codex did not read ${this.quoted(m)} before the turn ended. Send it again.`);
  }

  private quoted(m: Message) {
    return m.text ? `"${m.text.length > 80 ? `${m.text.slice(0, 80)}…` : m.text}"` : "a message with images";
  }

  private startTurn(m: Message) {
    void this.run({ message: m }, async (turn) => {
      const d = await defaults(this.server, this.session.cwd);
      const model = this.model === "default" ? d.model : this.model;
      if (this.effort !== "default" && !(await this.levels(model))?.includes(this.effort)) {
        this.notice(`effort:${randomUUID()}`, `Effort ${this.effort} is not available for this model; the default is used.`);
        this.applyEffort("default");
        this.opts.onSettings?.(this.settings(), this.id, ["effort"]);
      }
      if (this.turn !== turn || turn.stopped) return;
      if (this.codexTurn) await this.stopOld(this.codexTurn, m.task ? OLD_TURN : OLD_TURN_NOTICE);
      if (this.turn !== turn || turn.stopped) return;
      turn.sent = true;
      const key = this.rulesKey(turn.mode);
      const ruling = ++this.ruling;
      this.given.add(turn.mode);
      const r = await this.server.request<{ turn?: { id?: string } }>("turn/start", { threadId: this.id, clientUserMessageId: m.id, input: m.input, ...policyOf(turn.mode, model, this.effort === "default" ? d.effort : this.effort) });
      const id = r?.turn?.id;
      const joined = this.next === turn && !!id && this.turn?.id === id;
      // From now on it stands in the conversation.
      if (m.task && id) this.keepEnd(m.task);
      if (!joined) turn.id ??= id;
      const old = turn.id ? this.past.get(turn.id) : undefined;
      if (!joined && !old) {
        turn.rules = { key, ruling };
        this.ruled(turn);
      }
      if (this.next === turn) {
        if (joined) {
          this.turn!.message = m;
          this.next = undefined;
        } else if (old) {
          // It joined one before this turn.
          if (old.refused && !turn.stopped) m.task ? this.notices.unshift(m) : this.notice(`old_turn:${randomUUID()}`, JOINED_NOTICE);
          this.next = undefined;
        }
        return this.settleOver();
      }
      if (this.turn !== turn) this.remember(turn);
      // Answered in one that is over: the end of that one was its end.
      else if (old?.over && !old.refused && !old.stopped) {
        turn.ended = true;
        return this.finish(turn);
      }
      // Codex named that turn before only now, and this prompt joined it.
      else if (old && (old.refused || !turn.stopped)) return this.joinedOld(turn, old);
      // A Stop while the request was on its way, also one that ended the turn here.
      if (turn.stopped) await this.sendInterrupt(turn);
    });
  }

  /** Codex still runs a turn that ended here: `turn/start` would join it, with its rights. `notice`: what the user reads when it was stopped now. */
  private async stopOld(turnId: string, notice = OLD_TURN_NOTICE) {
    // Interrupted already: the prompt only waits for its end.
    if (this.past.get(turnId)?.refused) for (let ms = 0; ms < NARROW_WAIT_MS && this.codexTurn === turnId; ms += 20) await sleep(20);
    if (this.codexTurn !== turnId) return;
    try {
      await this.server.request("turn/interrupt", { threadId: this.id, turnId });
    } catch (err) {
      if (!NOT_ACTIVE.test((err as Error).message)) throw err;
      if (this.codexTurn === turnId) this.codexTurn = undefined;
      return;
    }
    throw new Error(notice);
  }

  /** The prompt of `turn` joined the turn `old`, with that one's rights. */
  private joinedOld(turn: Turn, old: Past = this.last ?? {}) {
    if (turn.message?.task) turn.again = !turn.stopped;
    else if (!turn.stopped) this.notice(`old_turn:${randomUUID()}`, old.refused ? (turn.bash ? JOINED_COMMAND_NOTICE : JOINED_NOTICE) : turn.compact ? AGAIN_NOTICE : OLD_TURN_NOTICE);
    if (old.mode) turn.mode = this.lastTurnMode = old.mode;
    turn.stopped = true;
    if (old.refused) turn.interrupted = true;
    return old.over ? this.complete(turn, old.over) : this.stopTurn(turn);
  }

  private remember(turn: Turn) {
    if (turn.id) this.past.set(turn.id, { ...this.past.get(turn.id), mode: turn.mode, stopped: turn.stopped, ...(turn.over && { over: turn.over }) });
    const inner = turn.id && this.inner.get(turn.id);
    if (inner) this.past.set(inner, this.past.get(turn.id!)!);
    // What it started and Codex reports only later does not run either.
    if (turn.root && turn.stopped) this.past.set(turn.root, { ...this.past.get(turn.root), stopped: true });
  }

  /**
   * Codex started the turn `id` itself: for the goal (`goal`), or because a background subagent of the turn `root`, or of one of its report turns, ended.
   * It has the rules that Codex was given last.
   */
  private reported(id: string, root: string, goal?: true) {
    // The one before is over; only the answer to `next` was missing, and that one waits for this turn now.
    if (this.turn?.over) this.complete(this.turn, this.turn.over);
    const working = this.working();
    this.endExpecting();
    const modes = [...this.given];
    const mode = modes.reduce((a, b) => (isStricter(a, b) ? b : a), modes[0] ?? "bypassPermissions");
    const from = this.past.get(root);
    if (!goal) this.past.set(root, { ...from, later: [...(from?.later ?? []), mode] });
    const own = this.turn;
    const wide = !modes.length || modes.some((m) => isStricter(this.mode, m));
    const off = this.server.off();
    if (this.halted || this.rewinding || wide || off) {
      const why = goal ? [GOAL_OFF, GOAL_UNKNOWN, GOAL_WIDE, GOAL_REWIND] : [OFF_NOTICE, UNKNOWN_NOTICE, REPORT_NOTICE, REWIND_NOTICE];
      if (!this.halted) this.notice(`report:${id}`, why[off ? 0 : !modes.length ? 1 : wide ? 2 : 3]!);
      this.past.set(id, { mode, stopped: true, refused: true });
      void this.server.request("turn/interrupt", { threadId: this.id, turnId: id }).catch((err: Error) => NOT_ACTIVE.test(err.message) || this.stopFailed(err));
      // The answer to its request came first: it joined.
      if (own?.id === id) void this.joinedOld(own, this.past.get(id));
      return this.refresh(working);
    }
    this.turn = { id, ...(goal ? { goal } : { root }), mode, sent: true, at: Date.now(), usage: { ...NO_USAGE } };
    if (own?.id === id) this.turn.message = own.message;
    else if (own?.sent) this.next = own;
    // Not sent yet: a prompt joins it.
    else if (own?.message?.task) this.notices.unshift(own.message);
    else if (own?.message) this.wait(own.message);
    else if (own) this.notice(`busy:${id}`, BUSY);
    this.lastTurnMode = mode;
    this.tools.begin();
    this.session.turnStarted();
    this.pump();
  }

  /** The turn that Codex started itself ends here once it is known whether `next` joined it. */
  private settleOver() {
    if (this.turn?.over && (!this.next?.message || this.next.id)) this.complete(this.turn, this.turn.over);
  }

  /** Codex has the rules of `turn` when it answered `turn/start` and also began that turn: an answer alone can name one that it started itself, with older rules. */
  private ruled(turn: Turn) {
    if (!turn.rules || turn.id !== this.codexTurn || turn.rules.ruling !== this.ruling) return;
    this.given = new Set([turn.mode]);
    this.rules = turn.rules.key;
  }

  /** The end of a background subagent on the own thread: does the running turn still read it? If not, Codex starts a turn for it. */
  private readMail(method: string, item?: Json) {
    if (method === "item/started" && item?.type === "subAgentActivity" && item.kind === "completed") {
      const child = this.children.get(item.agentThreadId);
      if (child) child.mailed = child.turnId;
      this.owed.delete(item.agentThreadId);
      this.mail = 1;
      if (!this.turn) this.expect();
    } else if (this.mail === 1 && (!item || (method === "item/completed" && !NO_CALL.has(item.type)))) this.mail = 2;
    else if (this.mail === 2 && method === "item/started") this.mail = 0;
  }

  /** The session counts as working until the turn for the end of a subagent starts: a worker is not closed in between. */
  private expect() {
    this.mail = 0;
    if (this.halted || [...this.given].every((m) => m === "plan")) return;
    clearTimeout(this.expecting);
    this.expecting = setTimeout(() => {
      const working = this.working();
      this.endExpecting();
      this.refresh(working);
      this.pump();
    }, REPORT_WAIT_MS);
    this.expecting.unref();
  }

  private endExpecting() {
    clearTimeout(this.expecting);
    this.expecting = undefined;
    this.mail = 0;
    this.owed.clear();
  }

  private rulesKey = (mode = this.mode) => JSON.stringify([mode, this.model, this.effort]);

  /** Gives Codex the mode, model and effort of the session for a turn that it starts itself: `turn/start` tells them only to the turns of a prompt. During a turn: at its end. */
  private share() {
    this.sharing = this.sharing.then(() => this.shareNow()).catch((err: Error) => console.error(`giving Codex the mode of ${this.id} failed:`, err.message));
  }

  private async shareNow() {
    // While a goal is active also during a turn: Codex takes it for the next one, which it starts itself right after.
    const due = () => !this.closed && this.loaded && (this.goal?.status === "active" || (!this.turn && this.children.size > 0)) && (this.rulesKey() !== this.rules || this.givenWider(this.mode));
    if (due()) await this.giveRules(due);
  }

  /** `giveRules` after what is on its way, for a turn that does not take the rules with its request. A failure is the caller's. */
  private giveRulesNow() {
    const due = () => !this.closed && (this.rulesKey() !== this.rules || this.givenWider(this.mode));
    const given = this.sharing.then(() => (due() ? this.giveRules(() => !this.closed) : undefined));
    this.sharing = given.catch(() => {});
    return given;
  }

  private async giveRules(still: () => boolean) {
    const d = await defaults(this.server, this.session.cwd);
    if (!still()) return;
    const { mode } = this;
    const key = this.rulesKey();
    const ruling = ++this.ruling;
    this.given.add(mode);
    const send = () => this.server.request("thread/settings/update", { threadId: this.id, ...policyOf(mode, this.model === "default" ? d.model : this.model, this.effort === "default" ? d.effort : this.effort) });
    await send();
    if (this.givenWider(mode)) {
      await sleep(RULES_MS);
      // Asked again: its answer comes after all that Codex wrote until then, however late this process reads it.
      if (!this.closed && ruling === this.ruling) await send();
    }
    if (ruling === this.ruling) (this.given = new Set([mode])), (this.rules = key);
  }

  private givenWider = (mode: PermissionMode) => [...this.given].some((m) => isStricter(mode, m));

  private forgetRules() {
    this.endExpecting();
    this.given.clear();
    this.rules = "";
    this.ruling++;
  }

  private turnOf(turnId: string | undefined): Past | undefined {
    if (!turnId) return undefined;
    return this.past.get(turnId) ?? [this.turn, this.next].find((t) => !!t?.id && (t.id === turnId || this.inner.get(t.id) === turnId));
  }

  ran = (turnId: string) => !!this.turnOf(turnId) || !!this.runThreadOf(turnId);

  /** Codex speaks of another turn than `turn`: the late end of one that ended here. */
  private foreign(turn: Turn, turnId: string) {
    return turn.id ? turn.id !== turnId : this.past.has(turnId);
  }

  /** A turn of `send`, started on a loaded thread; a failure ends it with a notice. */
  private async run(o: { bash?: true; compact?: true; review?: true; message?: Message }, send: (turn: Turn) => Promise<void>) {
    const turn: Turn = { ...o, mode: this.mode, at: Date.now(), usage: { ...NO_USAGE } };
    this.turn = turn;
    this.halted = false;
    this.lastTurnMode = turn.mode;
    this.session.setState("running");
    // Before the thread counts as live: an event of a worker wakes a live session only when it has the tools.
    this.tools.begin();
    try {
      await this.ensureLoaded();
      // Stopped or closed meanwhile: the thread that is loaded only now has no turn to stay for.
      if (this.turn !== turn) return void (this.turn || this.releaseQuery());
      // A command of a wider mode does not stay for this turn's model to type into.
      // Nor does it join a turn of a wider mode that Codex starts in this moment.
      if (!o.bash) await Promise.all([this.narrow(), this.givenWider(turn.mode) && atMost(NARROW_WAIT_MS, this.sharing)]);
      if (this.turn !== turn) return;
      await this.sendUntold();
      if (this.turn !== turn) return;
      await send(turn);
    } catch (err) {
      if (this.turn !== turn && this.next !== turn) return;
      const message = (err as Error).message;
      this.notice(`error:${randomUUID()}`, message);
      if (this.next === turn) {
        this.next = undefined;
        if (turn.message?.task) this.tell(turn.message);
        return this.settleOver();
      }
      turn.failed = true;
      this.finish(turn);
    }
  }

  private async ensureLoaded() {
    if (this.loaded) return;
    await this.releasing;
    const ends = this.ends;
    const resume = () => this.server.request<Json>("thread/resume", { threadId: this.id, cwd: this.session.cwd, excludeTurns: true, ...START_POLICY, config: THREAD_CONFIG }).then((r) => {
      if (r?.instructionSources) this.server.instructions.set(this.id, r.instructionSources);
      this.login?.learn(this.id, r?.modelProvider);
    });
    try {
      await resume().catch(async (err: Error) => {
        if (!/is archived/i.test(err.message)) throw err;
        await this.server.request("thread/unarchive", { threadId: this.id });
        await resume();
      });
    } catch (err) {
      const { message } = err as Error;
      if (LOCKED.test(message)) throw new Error(OPEN_ELSEWHERE);
      if (!GONE.test(message)) throw err;
      throw new Error("Codex no longer has this session: it keeps none without a completed prompt. Create a new session.");
    }
    if (ends !== this.ends) return;
    await this.learnChildren();
    if (ends !== this.ends) return;
    this.loaded = true;
    this.opts.onLiveChange?.(this.id);
  }

  /**
   * Reads every stored subagent and the ids of its turns: before the first turn and right before a delete. A list that fails, fails the prompt.
   * Returns those that Codex listed; none when the place of one is not known.
   */
  private async learnChildren(): Promise<Set<string>> {
    const rows = await childThreads(this.server, this.id);
    const listed = new Set<string>(rows.map((t) => t.id));
    await Promise.all(
      rows.map(async (t) => {
        this.server.adopt(t.id, t.parentThreadId ?? this.id);
        this.agents.adopt(t.id, t.parentThreadId ?? this.id);
        const { own } = this.children.get(t.id) ?? this.know(t.id);
        // Without a seen spawn its turns prove nothing.
        const stored = own ? await this.turnIds(t.id) : null;
        const child = this.children.get(t.id);
        if (child) Object.assign(child, { stored, parent: t.parentThreadId });
      }),
    );
    return rows.every((t) => t.parentThreadId === this.id || listed.has(t.parentThreadId)) ? listed : new Set();
  }

  private turnIds = (threadId: string): Promise<string[] | null> =>
    pages(this.server, "thread/turns/list", { threadId, itemsView: "notLoaded", sortDirection: "asc", limit: 100 }).then((turns) => turns.map((t) => t.id), () => null);

  /**
   * Everything in it was made here: its spawn and every stored turn of it, and of every subagent below it, was seen by this session. Only such a child is
   * ever deleted (Codex deletes a thread with all below). Any other one is, or can be, history of another Codex: its mode counts as the widest.
   */
  private proven(threadId: string, child: Child): boolean {
    return !!child.own && child.stored !== null && (child.stored ?? []).every((id) => child.seen.has(id)) && [...this.children].every(([id, c]) => c.parent !== threadId || this.proven(id, c));
  }

  /** Adds a child. Only a saved record proves its spawn; else `spawns()` must see it. */
  private know(threadId: string): Child {
    const saved = validRecord(this.records?.get(this.id)?.[threadId]);
    const child: Child = { mapper: this.agents.mapper(threadId), modes: new Set(saved?.modes), seen: new Set(saved?.turns), unloaded: true, ...(saved && { own: true }) };
    this.children.set(threadId, child);
    return child;
  }

  /** The child used last is the last one; the first ones go when the record is full. Without a record a child is never deleted. */
  private save(threadId: string, { own, modes, seen, run }: Child) {
    if (!own || run || !this.records) return;
    const { [threadId]: _, ...others } = this.records.get(this.id) ?? {};
    const kept: [string, ChildRecord][] = [...Object.entries(others).filter(([, r]) => validRecord(r)), [threadId, { modes: [...modes], turns: [...seen] }]];
    let size = kept.reduce((n, [, r]) => n + 1 + r.turns.length, 0);
    while (size > RECORD_MAX) size -= 1 + kept.shift()![1].turns.length;
    this.records.set(this.id, Object.fromEntries(kept));
  }

  /** The only proof that this session started a child: the item of its spawn, not the one of a use (`resumeAgent`, `sendInput`; v2: `interacted`). */
  private spawns(method: string, p: Json, threadId: string) {
    if (method === "turn/completed") for (const [item, by] of this.spawning) if (by === threadId) this.spawning.delete(item);
    const item = p.item;
    let made: unknown[] = [];
    if (item?.type === "collabAgentToolCall" && item.tool === "spawnAgent") {
      if (method === "item/started") this.spawning.set(item.id, threadId);
      else this.spawning.delete(item.id);
      made = item.receiverThreadIds ?? [];
    } else if (item?.type === "subAgentActivity" && item.kind === "started") made = [item.agentThreadId];
    for (const id of made) {
      if (typeof id !== "string" || id === this.id) continue;
      const by = this.turnOf(p.turnId)?.mode;
      const child = this.child(id, by);
      if (threadId === this.id && item.type === "subAgentActivity") child.reports = true;
      if (by && !child.ran) child.spawned = true;
      if (child.own) continue;
      child.own = true;
      this.save(id, child);
    }
  }

  notify(method: string, p: Json, threadId: string) {
    this.received++;
    this.receivedAt = Date.now();
    // Also of a child's request.
    if (method === "serverRequest/resolved") {
      const ask = this.asks.get(p.requestId);
      this.asks.delete(p.requestId);
      if (ask) this.session.cancel(ask.card, "answered elsewhere");
      return;
    }
    // A child's turn end does not end ours.
    this.spawns(method, p, threadId);
    if (threadId !== this.id) return this.childNotify(threadId, method, p);
    const turn = this.turn;
    switch (method) {
      case "turn/started": {
        this.codexTurn = p.turn.id;
        const root: string | undefined = p.turn.rootTurnId;
        if (root && root !== p.turn.id) {
          const review = turn?.review && turn.sent && (turn.id ? root === turn.id : !this.past.has(root));
          if (!review) return this.reported(p.turn.id, root);
          return this.reviewStarted(turn, p.turn.id, root);
        }
        if (this.ofGoal(p.turn.id)) return this.reported(p.turn.id, p.turn.id, true);
        const working = this.working();
        this.endExpecting();
        this.refresh(working);
        const own = this.next ?? turn;
        if (own?.sent) {
          own.id ??= p.turn.id;
          this.ruled(own);
        }
        if (this.next) return this.settleOver();
        // Of a prompt that ended here before Codex started it.
        if (!this.ran(p.turn.id)) this.past.set(p.turn.id, { mode: this.last?.mode ?? this.mode, stopped: true });
        if (!turn) {
          void this.server.request("turn/interrupt", { threadId: this.id, turnId: p.turn.id }).catch((err: Error) => this.stopFailed(err));
          return;
        }
        // A Stop that came before the turn had an id.
        if (turn.stopped) void this.sendInterrupt(turn);
        return this.pump();
      }
      case "turn/completed": {
        if (this.codexTurn === p.turn.id || this.codexTurn === this.inner.get(p.turn.id)) this.codexTurn = undefined;
        this.mapper.shown.add(p.turn.id);
        const old = this.past.get(p.turn.id);
        if (old) old.over = p.turn;
        // Also the late end of a stopped turn.
        if (!turn?.sent || this.foreign(turn, p.turn.id)) return;
        turn.id = p.turn.id;
        turn.over = p.turn;
        return this.settleOver();
      }
      case "error": {
        if (p.willRetry || !turn?.sent || this.foreign(turn, p.turnId)) return;
        turn.id ??= p.turnId;
        return this.fail(turn, p.error);
      }
      case "warning":
        return this.notice(`warning:${randomUUID()}`, p.message);
      case "thread/tokenUsage/updated":
        this.readMail(method);
        return this.usage(p);
      case "thread/goal/updated":
        return this.goalChanged(p.goal);
      case "thread/goal/cleared":
        return this.goalChanged(undefined);
      case "thread/reverted":
        // The rewind itself waits for the answer.
        if (!this.rewinding) void this.settleLate();
        return;
      case "thread/closed":
        this.loaded = false;
        this.codexTurn = undefined;
        this.forgetRules();
        return;
      case "thread/archived":
        this.loaded = false;
        return this.changed?.(this.id, { archived: true });
      case "thread/unarchived":
        return this.changed?.(this.id, { archived: false });
      case "thread/name/updated":
        return this.changed?.(this.id, { title: p.threadName ?? undefined });
      case "item/commandExecution/terminalInteraction":
        return this.emitAll(this.typed(this.own, p));
      default: {
        if (p.item?.type === "userMessage") {
          this.joining.delete(p.item.clientId);
          // The prompt before, in the turn that this one took for its own: Codex started it late. The end of an inline task can be sent again: then both have it.
          if (turn?.sent && !turn.stopped && this.last?.message && this.last.message !== turn.message && p.item.clientId === this.last.message.id) void this.joinedOld(turn);
        }
        // Its start only: the end of an earlier command can come after its turn, when the next one was sent.
        if (method === "item/started" && p.item.source === "userShell") {
          const old = this.past.get(p.turnId);
          if (this.next?.bash && (p.turnId === turn?.id || old?.over)) {
            if (old?.refused && !this.next.stopped) this.notice(`old_turn:${randomUUID()}`, JOINED_COMMAND_NOTICE);
            this.next = undefined;
          }
          // The command joined a turn that was stopped at its start: it ends with that one.
          else if (turn?.bash && !turn.id && old?.refused) {
            turn.id = p.turnId;
            void this.joinedOld(turn, old);
          }
          // Or one that was over by then: no other end comes.
          else if (turn?.bash && !turn.id && old?.over) this.finish(turn);
        }
        if (method === "item/completed" && p.item?.type === "dynamicToolCall") void this.tools.end(p.item.id);
        const working = this.working();
        this.readMail(method, p.item);
        this.record(method, p, this.turnOf(p.turnId)?.mode ?? turn?.mode ?? this.lastTurnMode);
        this.emitAll(this.mapper.event(method, p));
        this.refresh(working);
      }
    }
  }

  /** Codex ended `turn` as `end` says. */
  private complete(turn: Turn, end: Json) {
    if (end.status === "interrupted") turn.stopped = true;
    if (end.status === "failed") {
      turn.failed = true;
      this.fail(turn, end.error);
    }
    this.finish(turn, end.durationMs);
  }

  private childNotify(threadId: string, method: string, p: Json) {
    if (method === "thread/deleted") return this.forget(threadId);
    const run = this.children.get(threadId)?.run;
    if (run && !run.feed(method, p.turn ? { ...p, turn: this.told(p.turn) } : p)) {
      // Nobody waits for another turn of it.
      if (method === "turn/started") void this.server.request("turn/interrupt", { threadId, turnId: p.turn.id }).catch(() => {});
      return;
    }
    // Codex unloads a finished child by itself (v2 keeps 3), and loads it when the model uses it again: it stays known.
    if (method === "thread/closed" || (method === "thread/status/changed" && p.status?.type === "notLoaded")) return this.unloaded(threadId);
    const working = this.working();
    // It can be reported after the next turn started, in another mode.
    const root = method === "turn/started" ? this.turnOf(p.turn.rootTurnId) : undefined;
    const child = this.child(threadId, root?.mode);
    switch (method) {
      case "turn/started":
        // One of a report turn names the first turn: it can have the mode of either.
        if (root?.mode && !child.ran && !child.spawned) for (const m of [root.mode, ...(root.later ?? [])]) child.modes.add(m);
        child.ran = true;
        child.turnId = p.turn.id;
        child.seen.add(p.turn.id);
        // After a Stop of the fork Codex does not tell the spawn.
        const fork = run ? undefined : this.runThreadOf(p.turn.rootTurnId);
        if (fork && !this.agents.parentOf(threadId)) this.agents.adopt(threadId, fork);
        this.save(threadId, child);
        this.emitAll(this.agents.started(threadId));
        const above = this.runOf(threadId);
        // An inline task has no subagents.
        if ((this.halted && !above?.inline?.background) || root?.stopped || above?.over || (above?.inline && !run)) void this.stopChild(threadId, child);
        if (!this.halted) void this.narrow();
        break;
      case "turn/completed":
        child.turnId = undefined;
        child.over = { id: p.turn.id, status: p.turn.status };
        // Codex tells it on the own thread just before or after this, also after the end of the running turn.
        if (child.reports && p.turn.status !== "interrupted" && child.mailed !== p.turn.id) {
          this.owed.add(threadId);
          if (!this.turn) this.expect();
        }
        this.dropAsks(threadId);
        this.emitAll([...this.agents.under(threadId, this.seen(child, child.mapper.endTurn())), ...this.agents.ended(threadId, this.told(p.turn))]);
        break;
      case "item/commandExecution/terminalInteraction":
        this.emitAll(this.agents.under(threadId, this.typed(child, p)));
        break;
      default:
        this.emitAll(this.agents.under(threadId, this.seen(child, child.mapper.event(method, p))));
    }
    this.refresh(working);
  }

  /** `parts` of a child: a run names its steps in its result. */
  private seen({ run }: Child, parts: Part[]): Part[] {
    run?.collector.saw(parts);
    return parts;
  }

  /** The turn of the thread ended: Codex waits for no answer. A card that stays would hold the session at "needs input". */
  private dropAsks(threadId: string) {
    for (const [requestId, ask] of [...this.asks]) if (ask.threadId === threadId && this.asks.delete(requestId)) this.session.cancel(ask.card, "the turn ended");
  }

  /** Nothing of it runs any more: what it shows ends. */
  private settleChild(threadId: string, child: Child | undefined) {
    this.dropAsks(threadId);
    if (child) this.emitAll([...this.agents.under(threadId, child.mapper.lost()), ...this.agents.settle(threadId)]);
  }

  private forget(threadId: string) {
    const working = this.working();
    this.settleChild(threadId, this.children.get(threadId));
    this.children.delete(threadId);
    const { [threadId]: gone, ...rest } = this.records?.get(this.id) ?? {};
    if (gone) this.records!.set(this.id, rest);
    this.refresh(working);
  }

  /** Nothing of it runs. */
  private unloaded(threadId: string) {
    const child = this.children.get(threadId);
    if (!child) return;
    const working = this.working();
    this.settleChild(threadId, child);
    this.children.set(threadId, { ...child, mapper: this.agents.mapper(threadId), turnId: undefined, ran: undefined, spawned: undefined, unloaded: true });
    this.refresh(working);
  }

  private child(threadId: string, mode = this.lastTurnMode ?? this.mode): Child {
    const child = this.children.get(threadId) ?? this.know(threadId);
    if (child.unloaded) {
      child.unloaded = undefined;
      if (!child.modes.has(mode)) {
        child.modes.add(mode);
        this.save(threadId, child);
      }
    }
    return child;
  }

  private record(method: string, p: Json, mode: PermissionMode | undefined) {
    if (method === "item/started" && p.item.type === "commandExecution" && p.item.source !== "userShell") this.started.set(p.item.id, mode ?? this.mode);
  }

  /** The session's state says whether anything still runs: told again when that changes without a turn. */
  private refresh(was: boolean) {
    if (!this.turn && was !== this.working() && this.session.currentState() === "idle") this.session.setState("idle");
  }

  /** Text Codex typed into a running terminal without asking (docs/spec.md "Codex engine"). */
  private typed(runner: Runner, p: Json): Part[] {
    if (!p.stdin) return [];
    const id = `${p.itemId}:stdin:${randomUUID()}`;
    const command = (runner.mapper.call(p.itemId)?.input as Json | undefined)?.command;
    const terminal = [command, runner !== this.own && "(of a subagent)"].filter(Boolean).join(" ");
    return [
      { type: "tool_call", id, toolUseId: id, tool: "TerminalInput", input: { terminal, stdin: p.stdin }, status: "done" },
      { type: "tool_result", id: `${id}:result`, toolUseId: id, output: "", isError: false },
    ];
  }

  private runners(): [string, Runner | Child][] {
    return [[this.id, this.own], ...this.children];
  }

  private async cleanTerminals(threadId: string, runner: Runner) {
    const commands = runner.mapper.runningCommands();
    for (const c of commands) {
      runner.mapper.stop(c.itemId);
      this.started.delete(c.itemId);
    }
    await this.server.request("thread/backgroundTerminals/clean", { threadId });
    const working = this.working();
    for (const c of commands) runner.mapper.stopped(c.itemId);
    this.refresh(working);
  }

  /** False when Codex refused to interrupt its turn. Below a run the end of the run and the Stop of the parent come together: they share one request. */
  private stopChild(threadId: string, child: Child): Promise<boolean> {
    if (child.stopping && child.stopping.turnId === child.turnId && this.runOf(threadId)) return child.stopping.done;
    const stopping = { turnId: child.turnId, done: this.stopTurnOf(threadId, child).finally(() => child.stopping === stopping && (child.stopping = undefined)) };
    child.stopping = stopping;
    return stopping.done;
  }

  private async stopTurnOf(threadId: string, child: Child): Promise<boolean> {
    const turnId = child.turnId;
    if (!turnId && !child.mapper.runningCommands().length) return true;
    let accepted = !turnId;
    try {
      if (turnId) {
        await this.server.request("turn/interrupt", { threadId, turnId });
        accepted = true;
        // Codex answers when the turn is over; the session must not count as working until its `turn/completed` comes.
        const working = this.working();
        if (child.turnId === turnId) child.turnId = undefined;
        this.refresh(working);
      }
      await this.cleanTerminals(threadId, child);
    } catch (err) {
      this.notice(`stop_failed:${randomUUID()}`, `Could not stop a subagent in Codex: ${(err as Error).message}`);
    }
    return accepted;
  }

  /** Not the background inline tasks: they belong to no turn. */
  private async stopChildren() {
    await Promise.all([...this.children].filter(([threadId]) => !this.runOf(threadId)?.inline?.background).map(([threadId, child]) => this.stopChild(threadId, child)));
  }

  /**
   * Ends what was started in a mode that allows more than the one that holds: the turn's while one runs (a mode change applies from
   * the next prompt), else the session's.
   */
  private narrow(): Promise<void> {
    this.narrowNext ??= this.narrowing = this.narrowing
      .catch(() => {})
      .then(() => {
        this.narrowNext = undefined;
        return this.narrowNow();
      });
    return atMost(NARROW_WAIT_MS, this.narrowNext);
  }

  /** Wider than the mode that holds. */
  private widerMode = (mode: PermissionMode | undefined) => !!mode && isStricter(this.turn && !this.turn.bash ? this.turn.mode : this.mode, mode);
  private wider = ([threadId, child]: [string, Child]) => [...child.modes].some(this.widerMode) || (this.widerMode("bypassPermissions") && !this.proven(threadId, child));

  /** Ends what a wider child runs. A very fast command can be over by then. */
  private async stopWide(threadId: string, child: Child) {
    if (!child.turnId && !child.mapper.runningCommands().length) return;
    // A new one, perhaps: the item that proves it comes when the running spawn ends.
    if (!child.own && child.stored === undefined && this.spawning.size) {
      for (let ms = 0; ms < SPAWN_WAIT_MS && !child.own && this.spawning.size; ms += 20) await new Promise((r) => setTimeout(r, 20));
      if (!this.wider([threadId, child])) return;
    }
    const text = !this.proven(threadId, child)
      ? "A subagent was stopped: its history is of another Codex, and it may have a wider permission mode than this session. Ask for a new subagent instead."
      : "A subagent that ran, or may have run, with a wider permission mode was stopped.";
    if (!child.told || child.told !== child.turnId) this.notice(`narrow:${randomUUID()}`, text);
    child.told = child.turnId;
    await this.stopChild(threadId, child);
  }

  private async narrowNow() {
    const work: Promise<unknown>[] = [];
    if (this.own.mapper.runningCommands().some((c) => this.widerMode(this.started.get(c.itemId)))) {
      this.notice(`narrow:${randomUUID()}`, "The background terminals of this session ran with a wider permission mode; they were ended.");
      work.push(this.cleanTerminals(this.id, this.own).catch((err: Error) => this.notice(`stop_failed:${randomUUID()}`, `Could not end the terminals in Codex: ${err.message}`)));
    }
    const tasks = this.tasks.runs().filter(([, t]) => t.bash && this.widerMode(t.mode));
    for (const [id, t] of tasks) this.notice(`narrow:${randomUUID()}`, `The background inline task "${t.title}" ran with a wider permission mode; it was stopped.`), work.push(this.stopTasks([[id, t]]));
    // Any other run has the stricter mode of its turn and the session already, and is over with its turn.
    const wide = [...this.children].filter((c) => !this.runOf(c[0]) && this.wider(c));
    work.push(Promise.all(wide.map(([threadId, child]) => this.stopWide(threadId, child))).then(() => this.deleteWide()));
    // One limit for all: a Codex that does not answer must not hold the prompt. A child that is still known is interrupted when it runs.
    await atMost(NARROW_WAIT_MS, Promise.all(work));
  }

  /**
   * Deletes the wider children that are proven to be made here, also finished ones: the model can use one again, with the policy of its spawn, also after Codex
   * unloaded it. `thread/archive` is not enough: an unloaded child then still runs with that policy.
   */
  private async deleteWide() {
    const failed = (threadId: string, err: unknown) =>
      this.notice(`narrow_failed:${threadId}`, `Could not delete a subagent in Codex that ran, or may have run, with a wider permission mode; it is interrupted if it runs again: ${(err as Error).message}`);
    // While the thread is not loaded another Codex can use its subagents: the next prompt reads them, then decides.
    const wide = () => [...this.children].filter((c) => c[1].own && !this.runOf(c[0]) && this.wider(c));
    if (!this.loaded || !wide().length) return;
    const at = Date.now();
    let listed: Set<string>;
    try {
      listed = await this.learnChildren();
      if (Date.now() - at > PROOF_MAX_MS) throw new Error("Codex took too long to list the subagents");
    } catch (err) {
      return failed(this.id, err);
    }
    const done = await Promise.all(wide().filter(([id, child]) => listed.has(id) && this.proven(id, child)).map(([threadId]) => this.deleteChild(threadId, failed)));
    const n = done.filter(Boolean).length;
    if (n) this.notice(`narrow:${randomUUID()}`, `Codex deleted ${n} subagent${n === 1 ? "" : "s"} that ran, or may have run, with a wider permission mode, with ${n === 1 ? "its" : "their"} history. What this session shows stays.`);
  }

  /** The only `thread/delete` of a child. True when this call deleted it. */
  private async deleteChild(threadId: string, failed: (threadId: string, err: unknown) => void): Promise<boolean> {
    if (!this.loaded || this.deleting.has(threadId)) return false;
    this.deleting.add(threadId);
    try {
      await this.server.request("thread/delete", { threadId });
      this.forget(threadId);
      return true;
    } catch (err) {
      // It stays known: its next turn is interrupted. Codex deletes the children of a child with it: such a one is gone already.
      const gone = GONE.test((err as Error).message);
      if (this.children.has(threadId) && !gone) failed(threadId, FORKED.test((err as Error).message) ? new Error("another session was forked from it and needs its history") : err);
      return gone && !this.children.has(threadId);
    } finally {
      this.deleting.delete(threadId);
    }
  }

  private fail(turn: Turn, error: Json | undefined) {
    if (!error) return;
    if (LIMITS.has(error.codexErrorInfo)) turn.limit = true;
    this.notice(`error:${turn.id}`, this.failure(error));
  }

  private usage(p: Json) {
    const u = p.tokenUsage;
    const last = u.last;
    // A resume repeats the last usage of an older turn.
    if (this.turn && p.turnId === this.turn.id) {
      const sum = this.turn.usage;
      sum.inputTokens += last.inputTokens - last.cachedInputTokens;
      sum.outputTokens += last.outputTokens;
      sum.cacheReadTokens += last.cachedInputTokens;
      sum.cacheCreationTokens += last.cacheWriteInputTokens ?? 0;
    }
    const max: number | undefined = u.modelContextWindow;
    if (!max) return;
    const used: number = last.totalTokens;
    this.usages.set(p.turnId, { used, max });
    this.showUsage(used, max);
  }

  private showUsage(used: number, max: number) {
    this.session.emit({ type: "context_usage", id: "context_usage", usage: { totalTokens: used, maxTokens: max, percentage: Math.round((used / max) * 100), categories: [{ name: "Used", tokens: used, kind: "used" }, { name: "Free", tokens: Math.max(max - used, 0), kind: "free" }] } });
  }

  private finish(turn: Turn, durationMs?: number) {
    if (this.turn !== turn) return;
    this.turn = undefined;
    this.finishing = true;
    try {
      this.settleTurn(turn, durationMs);
    } finally {
      this.finishing = false;
    }
    if (this.next) {
      const { next } = this;
      this.next = undefined;
      this.turn = next;
      if (turn.again) this.notices.unshift(turn.message!);
      this.lastTurnMode = next.mode;
      this.tools.begin();
      this.session.turnStarted();
      if (next.stopped) void this.stopTurn(next);
    } else if (turn.again) this.notices.unshift(turn.message!);
    this.pump();
    this.share();
  }

  private settleTurn(turn: Turn, durationMs?: number) {
    if (turn.id) this.mapper.shown.add(turn.id);
    this.last = turn;
    this.remember(turn);
    clearTimeout(turn.stopTimer);
    void this.tools.endAll();
    this.emitAll([...this.mapper.endTurn(), ...this.agents.endForks()]);
    const lost = this.settleMessages(turn);
    const key = turn.id ?? randomUUID();
    if (turn.stopped && !turn.ended) this.session.emit({ type: "turn_interrupted", id: `interrupted:${key}` });
    else if (!turn.bash && !turn.ended) this.session.emit({ type: "turn_result", id: `turn:${key}`, durationMs: durationMs ?? Date.now() - turn.at, usage: turn.usage, isError: !!turn.failed });
    this.dropAsks(this.id);
    // Codex starts the next turn of an active goal some ms later.
    if (this.mail || this.owed.size || (this.goal?.status === "active" && !turn.stopped && !turn.failed)) this.expect();
    this.session.turnOver();
    void this.narrow();
    // After idle, like claude-engine: the queue hold of onLimitStop lands before the queue's deferred kick.
    if (turn.limit && !turn.stopped) this.opts.onLimitStop?.(this.id, undefined, true);
    else this.opts.onTurnEnded?.(this.id);
    for (const m of lost) this.unread(m);
  }

  /** The turn ended: what the model did not read goes with the next turn, or is lost (returned) after a Stop or a failure. */
  private settleMessages(turn: Turn): Message[] {
    const unread = [...this.joining.values()];
    this.joining.clear();
    const { message } = turn;
    if (message?.task && !turn.id) this.tell(message);
    // The user or an error ended the work: the next turn is the user's.
    if (turn.stopped || turn.failed) this.tellNotices();
    if (turn.failed) return [...unread, ...this.waiting.splice(0)];
    if (turn.stopped) return [...(message && !message.task && !turn.sent ? [message] : []), ...unread, ...this.takeNotices()];
    this.wait(...unread);
    return [];
  }

  ask(method: string, p: Json, reply: (result: unknown) => void, threadId: string, requestId: number | string): boolean {
    if (method === "item/tool/call") return (this.tools.request(p, threadId, reply), true);
    // A request outside every turn has no mode to judge it by: refused.
    const own = threadId === this.id;
    const runner: Runner & Partial<Child> = own ? this.own : this.child(threadId);
    const run = own ? undefined : this.runOf(threadId);
    let turnMode = run?.mode ?? this.turn?.mode ?? this.lastTurnMode;
    if (!turnMode || run?.over || (run?.inline && !runner.run)) return false;
    // A child can be of an earlier turn than the last one: what only full access accepts unasked is asked for it.
    if (!own && !runner.run && turnMode === "bypassPermissions") turnMode = "default";
    const name = own ? undefined : this.agents.nameOf(threadId);
    const sub = own ? undefined : run?.inline ? `${run.inline.background ? "Background inline" : "Inline"} task "${run.inline.title}" asks` : name ? `${runner.run ? "Fork" : "Subagent"} "${name}" asks` : "A subagent asks";
    const titled = (...parts: (string | false | undefined | null)[]) => parts.filter(Boolean).join(" · ") || undefined;
    /** What the card cannot show is not asked: declined, and the user is told. */
    const refuse = (text: string, answer: unknown = { decision: "decline" }) => {
      this.notice(`refused:${randomUUID()}`, text);
      reply(answer);
      return true;
    };
    /** Declines and marks the own call; a refusal nobody chose and nothing shows gets a notice. */
    const denied = (itemId: string, auto: boolean, what: string) => {
      const parts = own ? runner.mapper.deny(itemId) : this.agents.under(threadId, this.seen(runner as Child, runner.mapper.deny(itemId)));
      this.emitAll(parts);
      if (auto && !parts.length) this.notice(`refused:${randomUUID()}`, `The permission mode declined ${what}.`);
    };
    switch (method) {
      case "item/commandExecution/requestApproval": {
        const itemId: string = p.itemId;
        const kind: string = p.kind ?? "command";
        if (!APPROVAL_KINDS.has(kind)) return refuse(`Codex asked for an approval claude-ui does not know (${kind}); declined.`);
        const stdin = kind === "writeStdin";
        const retry = String(p.approvalId ?? "").startsWith("sandbox-retry:");
        // The card shows the request: the call of the item can be an earlier command, or a shortened one.
        const command: string | undefined = typeof p.command === "string" && p.command ? (stdin ? p.command : commandText(p)) : undefined;
        const input = command ? { command, ...(p.cwd && { cwd: p.cwd }) } : stdin ? undefined : (runner.mapper.call(itemId)?.input as Json | undefined);
        if (!input?.command) return refuse("Codex asked to run a command it did not send; declined.");
        const title = titled(
          sub,
          stdin && "Codex types into a running terminal",
          p.reason,
          input.cwd && input.cwd !== this.session.cwd && `Runs in ${input.cwd}`,
          p.additionalPermissions && `Also allows: ${JSON.stringify(p.additionalPermissions)}`,
          p.networkApprovalContext && `Network access: ${JSON.stringify(p.networkApprovalContext)}`,
        );
        const refused = (auto: boolean) => {
          // The first run did execute, and typing is no call of its own: neither shows as denied.
          if (retry) runner.mapper.ran(itemId);
          if (retry || stdin) {
            if (auto) this.notice(`refused:${randomUUID()}`, `The permission mode declined ${stdin ? "typing into a terminal" : "a retry without sandbox"}.`);
          } else denied(itemId, auto, "a command");
        };
        const toolUseId = stdin ? `${itemId}:stdin:${randomUUID()}` : itemId;
        this.approve("command", turnMode, { toolUseId, tool: "Bash", input, title, refused }, reply, requestId, threadId);
        return true;
      }
      case "item/fileChange/requestApproval": {
        const changes = runner.mapper.changes(p.itemId);
        if (!changes.length) return refuse("Codex asked to change files it did not name; declined.");
        if (p.grantRoot) return refuse(`Codex asked for write access to the folder ${p.grantRoot}; claude-ui grants none. Declined.`);
        const [first] = changes;
        const moved: string | undefined = first!.kind?.move_path ?? undefined;
        const single = changes.length === 1 && !moved && (first!.kind?.type !== "update" || (first!.diff.match(/^@@/gm)?.length ?? 0) <= 1);
        const names = changes.map((c) => (c.kind?.move_path ? `${c.path} -> ${c.kind.move_path}` : c.path));
        const call = single ? runner.mapper.call(p.itemId)! : undefined;
        const patch = () =>
          changes.map((c) => `*** ${c.kind?.move_path ? "Move" : c.kind?.type === "add" ? "Add" : c.kind?.type === "delete" ? "Delete" : "Update"}: ${c.kind?.move_path ? `${c.path} -> ${c.kind.move_path}` : c.path}\n${c.kind?.move_path ? hunksOf(c.diff) : c.diff}`).join("\n");
        const title = titled(
          sub,
          changes.length > 1 ? `Codex asks to change ${changes.length} files: ${names.join(", ")}` : moved ? `Move ${first!.path} to ${moved}` : first!.kind?.type === "delete" && `Delete ${first!.path}`,
          p.reason,
        );
        this.approve("file", turnMode, { toolUseId: p.itemId, tool: call?.tool ?? "ApplyPatch", input: call?.input ?? { command: patch() }, title, paths: changes.flatMap((c) => [c.path, c.kind?.move_path ?? []].flat()), refused: (auto) => denied(p.itemId, auto, "a file change") }, reply, requestId, threadId);
        return true;
      }
      case "mcpServer/elicitation/request": {
        const meta = p._meta;
        const answer = (action: "accept" | "decline") => reply({ action, content: null, _meta: null });
        const declined = { action: "decline", content: null, _meta: null };
        if (meta?.codex_approval_kind !== "mcp_tool_call") return refuse(`The MCP server ${p.serverName} asked for input; claude-ui cannot show it yet.`, declined);
        if (!meta.tool_name) return refuse(`Codex asked to call a tool of the MCP server ${p.serverName} without naming it; declined.`, declined);
        const tool = `mcp__${p.serverName}__${meta.tool_name}`;
        const itemId = runner.mapper.mcpCall(tool, meta.tool_params);
        const input = meta.tool_params ?? (itemId ? runner.mapper.call(itemId)?.input : undefined);
        if (input === undefined) return refuse(`Codex asked to call ${tool} without its arguments; declined.`, declined);
        const toolUseId = itemId ?? randomUUID();
        const refused = (auto: boolean) => denied(toolUseId, auto, `a call of ${tool}`);
        this.approve("mcp", turnMode, { toolUseId, tool, input, title: titled(sub, p.message), refused }, (r) => answer((r as { decision: string }).decision === "accept" ? "accept" : "decline"), requestId, threadId);
        return true;
      }
      case "item/tool/requestUserInput":
        if (run?.inline) reply({ answers: {} });
        else if (turnMode === "dontAsk" || this.mode === "dontAsk") {
          this.notice(`question:${randomUUID()}`, "Codex asked a question; the mode Don't ask answered it with nothing.");
          reply({ answers: {} });
        } else this.question(p, reply, requestId, threadId);
        return true;
      case "item/permissions/requestApproval":
        this.notice(`permissions:${randomUUID()}`, "Codex asked for more permissions; claude-ui grants none. Choose another permission mode.");
        reply({ permissions: {}, scope: "turn" });
        return true;
      default:
        return false;
    }
  }

  private approve(
    kind: "command" | "file" | "mcp",
    turnMode: PermissionMode,
    c: { toolUseId: string; tool: string; input: unknown; title?: string; paths?: string[]; refused: (auto: boolean) => void },
    reply: (result: unknown) => void,
    requestId: number | string,
    threadId: string,
  ) {
    const decline = (auto: boolean) => {
      c.refused(auto);
      reply({ decision: "decline" });
    };
    const verdict = this.runOf(threadId)?.inline?.judge(kind, this.mode, c.paths ?? []) ?? verdictOf(kind, turnMode, this.mode);
    if (verdict === "decline") return decline(true);
    if (verdict === "accept") return reply({ decision: "accept" });
    // Its own id per request: a retry without sandbox asks again for the same item.
    const id = `codex:${randomUUID()}`;
    this.asks.set(requestId, { card: id, threadId });
    this.session.request({
      part: { type: "permission_request", id, requestId: id, toolUseId: c.toolUseId, tool: c.tool, input: c.input, ...(c.title && { title: c.title }), noEdit: true, suggestions: [], settled: false, at: Date.now() },
      reply: (r) => {
        this.settled();
        const answeredElsewhere = !this.asks.delete(requestId);
        if (answeredElsewhere) return;
        // `accept` only, never for the session: a grant for a file or a command rule outlives the mode.
        if (r.kind === "allow") return reply({ decision: "accept" });
        if (r.kind === "deny" && r.message) this.notice(`refusal:${randomUUID()}`, "Codex takes no text with a refusal: your message was not sent. Send it as a prompt.");
        decline(false);
      },
    });
  }

  /** A message can wait for the card: it is sent once the session has settled it, right after the reply. */
  private settled() {
    queueMicrotask(() => this.pump());
  }

  private question(p: Json, reply: (result: unknown) => void, requestId: number | string, threadId: string) {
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
    this.asks.set(requestId, { card: id, threadId });
    this.session.request({
      part: { type: "question", id, requestId: id, toolUseId: p.itemId, questions, settled: false, at: Date.now() },
      reply: (r: Reply) => {
        this.settled();
        if (!this.asks.delete(requestId)) return;
        // A detached question: the model reads that the answer comes later.
        const answers = r.kind === "answer" ? r.answers : r.kind === "detach" || r.kind === "expire" ? Object.fromEntries([...texts.keys()].map((text) => [text, r.message])) : {};
        reply({ answers: Object.fromEntries(Object.entries(answers).flatMap(([text, answer]) => (texts.has(text) ? [[texts.get(text)!, { answers: [answer] }]] : []))) });
      },
    });
  }

  private async sendInterrupt(turn: Turn) {
    // A review is stopped by the id it runs in; told when Codex starts it.
    if (!turn.id || turn.interrupted || turn.over || (turn.review && !this.inner.has(turn.id))) return;
    turn.interrupted = true;
    const commands = this.mapper.runningCommands();
    for (const c of commands) this.mapper.stop(c.itemId);
    try {
      await this.server.request("turn/interrupt", { threadId: this.id, turnId: this.inner.get(turn.id) ?? turn.id });
      // An interrupt ends the turn, not its commands.
      if (commands.length) await this.server.request("thread/backgroundTerminals/clean", { threadId: this.id });
    } catch (err) {
      // A closed session has no one to tell. Its prompt can have joined a turn that was interrupted before.
      if (!this.closed) this.stopFailed(err as Error);
    }
  }

  private stopFailed(err: Error) {
    this.notice(`stop_failed:${randomUUID()}`, `Could not stop the turn in Codex: ${err.message}`);
  }

  async interrupt() {
    this.halted = true;
    const turn = this.turn;
    if (this.goal?.status === "active" && !this.closed && !turn?.stopped && (turn || this.expecting)) this.session.emit({ type: "notice", id: `goal:${randomUUID()}`, level: "notice", text: GOAL_STOPPED });
    if (this.next) this.next.stopped = true;
    if (turn?.stopped) return this.stopChildren();
    if (turn) {
      // They belong to the stopped turn; one that waits for a stricter mode runs next.
      if (!isStricter(this.mode, turn.mode)) for (const m of this.waiting.splice(0)) this.joining.set(m.id, m);
      turn.stopped = true;
    }
    const working = this.working();
    // Before the cards go: the last one lets the next message start.
    if (!turn) for (const m of this.takeNotices()) this.unread(m);
    if (!turn) this.tellNotices();
    // First: their threads are let go of, and their cards say so.
    const tasks = turn ? undefined : this.stopTasks(this.tasks.runs());
    const calls = this.tools.endAll();
    // First: a request answered after the turn ended is not sent. A child's can wait while no turn runs.
    this.session.interruptPending();
    this.endExpecting();
    const children = this.stopChildren();
    if (!turn) {
      await Promise.all([children, tasks]);
      if (this.mapper.runningCommands().length) await this.cleanTerminals(this.id, this.own);
      return this.refresh(working);
    }
    if (!turn.sent) return this.finish(turn);
    // Codex passes no answer on after the interrupt: what the calls did goes first.
    await Promise.all([children, calls ? calls.then(() => (this.turn === turn ? this.stopTurn(turn) : undefined)) : this.stopTurn(turn)]);
  }

  private stopTurn(turn: Turn) {
    clearTimeout(turn.stopTimer);
    turn.stopTimer = setTimeout(() => {
      this.notice(`stop_timeout:${randomUUID()}`, "Codex did not confirm the Stop; the turn is ended here.");
      this.finish(turn);
    }, STOP_WAIT_MS);
    turn.stopTimer.unref();
    return this.sendInterrupt(turn);
  }

  ended(err: Error) {
    this.ends++;
    this.loaded = false;
    this.codexTurn = undefined;
    if (this.next?.message?.task) this.untold.push(this.next.message);
    this.next = undefined;
    // The resume tells it again.
    this.goal = undefined;
    this.forgetRules();
    this.spawning.clear();
    // It is no failure of theirs: the next daemon says how they ended.
    if (this.server.closed()) this.tasks.stopSilently();
    for (const run of this.runs.values()) (run.settle({ status: "error", error: err.message }), run.finished());
    // The next process can load them again, with the rights they had.
    for (const threadId of [...this.children.keys()]) this.unloaded(threadId);
    this.asks.clear();
    this.session.cancelAll("Codex stopped");
    const turn = this.turn;
    this.emitAll(this.mapper.lost());
    if (turn) {
      this.notice(`crash:${randomUUID()}`, `${err.message}. Send a prompt to continue.`);
      turn.failed = true;
      this.finish(turn);
    } else {
      for (const m of this.waiting.splice(0)) this.unread(m);
      this.tellNotices();
      if (this.session.currentState() === "idle") this.session.setState("idle");
    }
    this.opts.onLiveChange?.(this.id);
  }

  localDraft = () => this.localRun ?? Promise.resolve(undefined);

  /** The effort levels of a model; undefined: Codex does not list it. */
  private async levels(model: string): Promise<EffortLevel[] | undefined> {
    const name = model === "default" ? (await defaults(this.server, this.session.cwd)).model : model;
    const row = (await this.server.request<{ data: Json[] }>("model/list", {})).data.find((m) => m.model === name);
    return row && levelsOf(row);
  }

  private applyEffort(effort: Effort) {
    this.effort = effort;
    this.session.emit({ type: "session_effort", id: "session_effort", effort });
  }

  setModel = async (model: string) => {
    const levels = model === "default" && this.effort === "default" ? undefined : await this.levels(model);
    if (model !== "default" && !levels) throw new Error(`Model ${model} is not available for a Codex session`);
    this.model = model;
    this.session.emit({ type: "session_model", id: "session_model", model });
    const lacks = this.effort !== "default" && !levels?.includes(this.effort);
    if (lacks) this.applyEffort("default");
    this.opts.onSettings?.(this.settings(), this.id, lacks ? ["model", "effort"] : ["model"]);
    this.share();
  };

  setPermissionMode = async (mode: PermissionMode) => {
    if (!this.engine.permissionModes({ allowBypass: this.opts.allowBypass }).includes(mode)) throw new Error(`permission mode ${mode} is not enabled`);
    if (mode === this.mode) return;
    this.mode = mode;
    this.session.emit({ type: "session_permission_mode", id: "session_permission_mode", mode });
    this.opts.onSettings?.(this.settings(), this.id, ["permissionMode"]);
    // Nobody sent a goal turn: it does not go on with more than the session allows now.
    const goal = this.turn?.goal && !this.turn.stopped && isStricter(mode, this.turn.mode);
    if (this.turn && !this.turn.bash && !goal) this.notice(`mode:${randomUUID()}`, isStricter(mode, this.turn.mode) ? STRICTER_NOTICE : WIDER_NOTICE);
    // Back in the mode of the turn: what waited joins it.
    this.pump();
    this.share();
    if (goal) await this.pauseGoal(GOAL_NARROWED);
    await this.narrow();
  };

  /** Stops the running goal turn and keeps Codex from starting another one. */
  private async pauseGoal(why: string) {
    const active = this.goal?.status === "active";
    if (active) this.goal!.status = "paused";
    this.notice(`goal:${randomUUID()}`, why);
    // The thread keeps no wider rules for a turn that Codex could still start.
    const rules = this.giveRulesNow().catch((err: Error) => console.error(`giving Codex the mode of ${this.id} failed:`, err.message));
    await Promise.all([rules, this.interrupt(), active && this.server.request("thread/goal/set", { threadId: this.id, origin: "user", status: "paused" }).catch((err: Error) => this.stopFailed(err))]);
  }

  setEffort = async (effort: Effort) => {
    if (effort !== "default" && !(await this.levels(this.model))?.includes(effort)) throw new Error(`Effort ${effort} is not available for this model`);
    this.applyEffort(effort);
    this.opts.onSettings?.(this.settings(), this.id, ["effort"]);
    this.share();
  };

  setAgent = async () => gap(CODEX_SUPPORT, "agents");
  refreshAgents = async () => gap(CODEX_SUPPORT, "agents");
  readonly inlineBackground = true;
  inlineTask = (spec: InlineSpec, hooks: InlineHooks): Promise<InlineResult> => {
    if (!hooks.background) return inlineTask(this.runHost(), spec, hooks);
    const id = hooks.toolUseId;
    if (!id) return Promise.reject(new Error("A background inline task needs the id of its call."));
    const task: CodexBackground = { title: spec.title, startedAt: Date.now(), model: spec.model || hooks.settings?.codexModel || this.model, ac: new AbortController(), bash: spec.tools.includes("Bash") };
    const { ends } = this;
    const done = this.tasks.start(id, task, () => inlineTask(this.runHost(), spec, { ...hooks, signal: task.ac.signal }, task), (r) => this.taskEnded(id, task, r, ends !== this.ends));
    task.done = done;
    return done;
  };
  inlineOutput = (id: string) => this.tasks.output(id);
  inlineStop = (id: string) => this.tasks.stop(id);
  forkRun = (spec: ForkSpec, hooks: InlineHooks) => forkRun(this.runHost(), spec, hooks);

  private runHost(): RunHost {
    return {
      server: this.server,
      sessionId: this.id,
      cwd: this.session.cwd,
      runs: this.runs,
      modes: () => (this.turn && !this.turn.stopped ? { turn: this.turn.mode, now: this.mode } : undefined),
      model: async () => {
        const d = await defaults(this.server, this.session.cwd);
        return { model: this.model === "default" ? d.model : this.model, effort: this.effort === "default" ? d.effort : this.effort };
      },
      ready: async () => this.login?.check(this.id, this.session.cwd),
      open: ({ threadId, cardId, mode }: ThreadRun, run) => {
        this.server.adopt(threadId, this.id);
        run.inline ? this.agents.inlined(threadId, this.id, cardId) : this.agents.forked(threadId, this.id, cardId);
        this.children.set(threadId, { mapper: this.agents.mapper(threadId), modes: new Set([mode]), seen: new Set(), own: true, run });
      },
      stop: async (threadId) => {
        this.dropAsks(threadId);
        await Promise.all(this.agents.below(threadId).map((id) => this.children.has(id) && (this.dropAsks(id), this.stopChild(id, this.children.get(id)!))));
      },
      shut: (threadId) => this.unloaded(threadId),
      drop: (threadId) => this.forget(threadId),
      links: { get: (id) => validLinks(this.forks?.get(id)), set: (id, l) => this.forks?.set(id, l) },
    };
  }

  /** The run that the thread belongs to, also as a subagent below it. */
  private runOf(threadId: string): Run | undefined {
    let id: string | undefined = threadId;
    for (let n = 0; id && n < 20; n++, id = this.agents.parentOf(id)) {
      const run = this.children.get(id)?.run;
      if (run) return run;
    }
    return undefined;
  }

  /** The thread of the run whose turn this is. */
  private runThreadOf = (turnId: string | undefined) => (turnId ? [...this.children].find(([, c]) => c.run?.turnId === turnId)?.[0] : undefined);

  private links = () => validLinks(this.forks?.all());

  /** Stops the run of the card and all it started; Codex itself stops only the one it is told. */
  stopSubagent = async (cardId: string) => {
    if (this.tasks.has(cardId)) return (this.tasks.stop(cardId), true);
    const run = this.runs.get(cardId);
    if (run && !run.over) return (run.settle({ status: "stopped" }), true);
    const threadId = this.agents.threadOf(cardId);
    const running = (id: string) => !!this.children.get(id)?.turnId || !!this.children.get(id)?.mapper.runningCommands().length;
    const runs = threadId ? this.agents.below(threadId).filter(running) : [];
    if (!threadId || !runs.length) return false;
    const turnId = this.children.get(threadId)?.turnId;
    // First: an open card could still be answered.
    for (const { card, threadId: asks } of [...this.asks.values()]) if (runs.includes(asks)) this.session.cancel(card, "stopped");
    const accepted = await Promise.all(runs.map((id) => this.stopChild(id, this.children.get(id)!)));
    // The picked one is the last of `runs`.
    if (turnId && !this.children.get(threadId)?.run && accepted.at(-1) && (await this.interrupted(threadId, turnId))) await this.tellStopped(threadId);
    return true;
  };

  /** False when the turn ended by itself before the accepted interrupt reached it: the parent has its result. */
  private async interrupted(threadId: string, turnId: string): Promise<boolean> {
    const over = () => this.children.get(threadId)?.over;
    for (let ms = 0; ms < END_WAIT_MS && over()?.id !== turnId; ms += 20) await new Promise((r) => setTimeout(r, 20));
    const end = over();
    return end?.id !== turnId || end.status === "interrupted";
  }

  /** The model that waits for the subagent reads that it gets no result: Codex tells it nothing. It starts no turn and shows no item. */
  private async tellStopped(threadId: string) {
    const text = `The user stopped the subagent "${this.agents.nameOf(threadId) ?? threadId}". It gives no result. Do not wait for it.`;
    await this.inject(this.agents.parentOf(threadId) ?? this.id, text).catch((err: Error) => console.error("telling Codex about a stopped subagent failed:", err.message));
  }

  /** Codex shows no item of it, and it starts no turn. */
  private inject = (threadId: string, ...texts: string[]) =>
    this.server.request("thread/inject_items", { threadId, items: texts.map((text) => ({ type: "message", role: "user", content: [{ type: "input_text", text }] })) });

  /** Codex cannot move a running command to the background. */
  backgroundShell = async () => false;
  allowDenied = (): string | undefined => {
    throw new DeniedRetryError("unsupported", (CODEX_SUPPORT.deniedRetry as { gap: string }).gap);
  };
  alwaysAllowDenied = async () => this.allowDenied();

  stopShell = async (id: string) => {
    const [threadId, runner] = this.runners().find(([, r]) => r.mapper.runningCommands().some((c) => c.itemId === id)) ?? [];
    if (!runner) return false;
    const { data } = await this.server.request<{ data: Json[] }>("thread/backgroundTerminals/list", { threadId });
    const found = data.find((t) => t.itemId === id);
    if (!found) return false;
    runner.mapper.stop(id);
    await this.server.request("thread/backgroundTerminals/terminate", { threadId, processId: found.processId });
    return true;
  };

  shellOutput = async (toolUseId: string) => {
    // Codex sends the output as it comes: none yet is empty.
    const mapper = this.runners().find(([, r]) => r.mapper.call(toolUseId))?.[1].mapper ?? this.mapper;
    const output = mapper.output(toolUseId) ?? (mapper.call(toolUseId) && "");
    return output === undefined ? undefined : { output, truncated: false };
  };

  /** The turns from the one that the prompt `id` started, and those before. Codex cuts whole turns: a message that joined a turn is no cut point. Shows the turns that were not shown yet. */
  private async cutAt(id: string): Promise<Cut> {
    const turns = await readTurns(this.server, this.id);
    if (this.settleCut(turns)) throw new Error("Codex did the last rewind after all; the session shows it now.");
    const children = this.mapper.unseen(turns).length ? await readChildren(this.server, this.id, turns, this.links()) : [];
    const changed = !this.turn && this.mapper.unseen(turns).length > 0;
    if (changed) this.show(turns, children);
    const at = turns.findIndex((turn) => promptsOf(turn).includes(id));
    if (at < 0) throw new Error("Codex never read this message; there is nothing to rewind to.");
    if (!startedBy(turns[at]!, id)) throw new Error("This message joined a running turn. Codex rewinds whole turns: rewind to the prompt that started it.");
    const ids = turns.map((turn): string => turn.id);
    return { id, cut: ids.slice(at), kept: ids.slice(0, at), changed };
  }

  previewRewind = async (id: string): Promise<RewindPreview> => {
    const { cut, changed } = await this.cutAt(id);
    if (changed) throw new Error(TURNS_CHANGED);
    return { filesChanged: [], insertions: 0, deletions: 0, conversation: true, modes: ["conversation"], filesKept: true, lastTurn: cut.at(-1) };
  };

  rewind = async (id: string, mode: RewindMode, lastTurn?: string) => {
    if (mode !== "conversation") throw new Error("Codex rewinds the conversation only; files stay as they are");
    if (this.turn || this.rewinding || this.clearing || this.session.currentState() !== "idle") throw new Error(BUSY);
    this.rewinding = true;
    // As for a turn: a live session without the tools gets no notice of its workers.
    this.tools.begin();
    try {
      await this.ensureLoaded();
      if (this.closed) throw new Error("The session was closed");
      if (this.codexTurn) await this.stopOld(this.codexTurn, AGAIN_NOTICE);
      const cut = await this.cutAt(id);
      if (cut.changed || (lastTurn && lastTurn !== cut.cut.at(-1))) throw new Error(TURNS_CHANGED);
      // A subagent of a cut turn goes on and writes files; Codex ends the commands.
      if (this.working()) throw new Error("Background work still runs (a subagent, a command or an inline task). Stop it first, then rewind.");
      await this.revert(cut);
    } finally {
      this.rewinding = false;
      // The close found no loaded thread to let go of.
      if (this.closed) this.releaseQuery();
      else {
        if (!this.live()) this.opts.onLiveChange?.(this.id);
        this.wake();
        this.pump();
      }
    }
  };

  private async revert(cut: Cut) {
    const before = cut.cut.map((turnId) => [turnId, this.past.get(turnId)] as const);
    // A subagent of one that is reported from now on does not run. The subagents and their records stay: Codex keeps them.
    for (const [turnId, past] of before) this.past.set(turnId, { ...past, stopped: true });
    this.cutting = cut;
    try {
      await this.server.request("thread/revert", { threadId: this.id, beforeTurnId: cut.cut[0] });
    } catch (err) {
      if (REFUSED.test((err as Error).message)) {
        this.cutting = undefined;
        for (const [turnId, past] of before) past ? this.past.set(turnId, past) : this.past.delete(turnId);
        throw err;
      }
      // Only the answer can be lost.
      cut.lostAt = Date.now();
      if (!(await this.settleLate())) throw err;
      return;
    }
    this.settleCut([]);
  }

  private async settleLate(): Promise<boolean> {
    const turns = this.cutting && (await readTurns(this.server, this.id).catch(() => undefined));
    return !!turns && this.settleCut(turns);
  }

  /** Shows the cut when it is done: Codex no longer has its turns. `turns`: those Codex has now. */
  private settleCut(turns: Json[]): boolean {
    const cut = this.cutting;
    if (!cut || turns.some((turn) => turn.id === cut.cut[0])) return false;
    this.cutting = undefined;
    const tail = this.session.partsFrom(cut.id);
    this.session.emit({ type: "rewind", id: randomUUID(), userMessageId: cut.id });
    // The view drops all that is below the prompt. Codex keeps the end of the turn before, when that one still ran, and turns made since the cut.
    const last = cut.kept.at(-1);
    const end = tail.findIndex((p) => p.id === `turn:${last}` || p.id === `interrupted:${last}`);
    // Those of here that Codex has not stored yet.
    const open = [this.turn?.message, ...this.joining.values(), ...this.waiting].flatMap((m) => m?.id ?? []);
    const since = new Set([...open, ...turns.filter((turn) => !cut.kept.includes(turn.id)).flatMap((turn) => [...promptsOf(turn), ...(turn.items ?? []).map((i: Json) => i.id)])]);
    const from = tail.findIndex((p) => since.has(p.id));
    // What a subagent of a turn before did meanwhile is not cut: its card stays.
    const below = new Map(tail.map((p) => [p.id, p]));
    const ofKept = (p: Part): boolean => {
      const above = p.parentId ?? (p.type === "tool_result" ? p.toolUseId : undefined);
      return !!above && (!below.has(above) || ofKept(below.get(above)!));
    };
    // The end of a turn is an event for a coordinator: not told twice.
    this.emitAll(tail.filter((p, n) => p.type !== "turn_result" && p.type !== "turn_interrupted" && ((from >= 0 && n >= from) || (n < end && p.type !== "user_text") || ofKept(p))));
    if (from < 0) this.usageAfter(cut);
    return true;
  }

  /** Of the last turn that has one; 0 when no turn that ran here has. */
  private usageAfter({ kept }: Cut) {
    const usage = kept.flatMap((turnId) => this.usages.get(turnId) ?? []).at(-1);
    const max = usage?.max ?? [...this.usages.values()].at(-1)?.max;
    if (max && (usage || kept.every((turnId) => this.past.has(turnId)))) this.showUsage(usage?.used ?? 0, max);
  }

  /** Starts what waits in the queue. Not in a session that was closed meanwhile. */
  private wake() {
    if (!this.turn && this.session.currentState() === "idle") this.session.setState("idle");
  }

  /** Before a prompt: the turns another Codex made since, and what became of a cut without an answer. While this app-server holds the thread, no other one can write it. */
  sync = async () => {
    if (this.turn || this.rewinding || (this.loaded && !this.cutting)) return;
    // A failure is told by the resume of the prompt.
    const turns = await readTurns(this.server, this.id).catch(() => undefined);
    const children = turns && this.mapper.unseen(turns).length ? await readChildren(this.server, this.id, turns, this.links()) : [];
    if (!turns || this.turn || this.rewinding) return;
    this.settleCut(turns);
    if (!this.loaded) this.show(turns, children);
  };

  ready = async (text: string, images: string[]) => {
    // A new session needs no login; a compaction, a review and a goal are turns.
    const command = commandOf(text, images);
    if (!this.turn && (!command || startsTurn(command))) await this.login?.check(this.id, this.session.cwd);
  };

  close = async () => {
    this.closed = true;
    // The answer to its request can still come: then it is interrupted.
    if (this.next) this.next.stopped = true;
    this.next = undefined;
    this.joining.clear();
    this.waiting = [];
    this.notices = [];
    clearTimeout(this.later);
    this.endExpecting();
    this.tasks.stopSilently();
    // Codex would go on with it where nobody sees it.
    const paused = this.goal?.status === "active" && this.loaded && this.server.running() && this.server.request("thread/goal/set", { threadId: this.id, origin: "user", status: "paused" }).catch(() => {});
    await this.interrupt().catch(() => {});
    await paused;
    clearTimeout(this.turn?.stopTimer);
    this.turn = undefined;
    // From now on nobody here hears of them.
    for (const run of this.runs.values()) run.release();
    this.emitAll(this.agents.endForks());
    this.detach?.();
    const held = this.server.running() && this.loaded;
    this.loaded = false;
    if (held) await this.server.request("thread/unsubscribe", { threadId: this.id }).catch(() => {});
  };

  activity = () => ({ received: this.received, at: this.receivedAt, progress: this.received });
  /** Codex stores the thread: it had a turn. One without is lost when Codex unloads it. */
  private stored = () => this.wasStored || this.mapper.shown.size > 0;
  /**
   * Codex holds the thread for this session, as a CLI process does for a Claude session: not before its first turn, not after a release. A turn counts from
   * its prompt on, and a rewind from its start on, also while Codex starts or loads the thread: a worker takes its place under the cap then. A restored coordinator is not live: an event
   * of a worker then starts a turn, which has the tools.
   */
  live = () => !!this.turn || this.rewinding || (this.server.running() && this.loaded && this.stored());
  reloadPlugins = async () => undefined;
  restartQuery() {
    if (!this.live()) return;
    if (this.turn) throw new Error("session is running: interrupt the turn first");
    if (this.working()) throw new BackgroundRunningError();
    if (!this.releaseQuery()) throw new Error("session is busy: try again when its current step ends");
  }
  /** A rewind runs, or Codex can still do one: without the thread it would not be told. */
  private cutOpen = () => this.rewinding || (!!this.cutting && Date.now() - (this.cutting.lostAt ?? 0) < LATE_CUT_MS);
  /** All sessions share one process: closing one lets go of its thread, which Codex unloads 60 s later. The next prompt resumes it. */
  releaseQuery() {
    if (!this.live() || this.turn || this.finishing || this.cutOpen() || this.session.pendingCount() || this.working()) return false;
    this.loaded = false;
    this.forgetRules();
    // A stopped command whose end Codex did not report yet: from now on it reports nothing.
    this.emitAll(this.mapper.lost());
    this.releasing = this.server.request("thread/unsubscribe", { threadId: this.id }).catch(() => {});
    this.opts.onLiveChange?.(this.id);
    return true;
  }
  externalTurnRunning = () => false;
  untitled = () => false;

  /** `thread/shellCommand` runs without sandbox or question: the user typed the command. */
  bash(command: string) {
    if (this.mode === "dontAsk" && isAside(this.opts, this.id)) throw new Error("This aside is read-only. Choose another permission mode to run commands.");
    void this.run({ bash: true }, async (turn) => {
      turn.sent = true;
      await this.server.request("thread/shellCommand", { threadId: this.id, command });
    });
  }

  bashRunning = () => !!this.turn?.bash;
  working = () => !this.turn && (!!this.expecting || this.tasks.size > 0 || this.notices.length > 0 || this.runners().some(([, r]) => ("turnId" in r && !!r.turnId) || r.mapper.runningCommands().length > 0));
  takesQueued = () => !this.turn && !this.rewinding && !this.clearing && this.session.pendingCount() === 0;
  compactBlock = () => gapReason(CODEX_SUPPORT.quickCompactInPlace);
  quickCompacting = () => false;
  compactInPlace = async () => gap(CODEX_SUPPORT, "quickCompactInPlace");
}

/** `createHeir` is set by the catalogue. */
export type CodexEngine = Engine & { /** `settings` is read when the new thread is there. */ createHeir?: (cwd: string, settings: () => SessionSettings) => Promise<Session | undefined> };

export const createCodexEngine = (server: CodexServer, changed?: ThreadChange, records?: ChildRecords, login?: SessionLogin, forks?: ForkStore, taskEnds?: BackgroundStore): CodexEngine => {
  const engine: CodexEngine = {
    name: "codex",
    support: CODEX_SUPPORT,
    capabilities: CODEX_CAPABILITIES,
    permissionModes: codexModes,
    open: (session: Session, opts: SessionOpts, restored?: Restored) => new CodexSession(server, engine, session, opts, restored?.history as CodexHistory | undefined, changed, records, login, forks, taskEnds),
  };
  return engine;
};
