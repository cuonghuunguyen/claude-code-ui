// Per-session client store keyed by part id; events apply idempotently by seq (docs/spec.md "Client state").
import { isAttention, partHash, KNOWN_MAX, type AgentInfo, type ContextUsage, type Cursor, type Effort, type Event, type Part, type PermissionMode, type PosPart, type QueuedPrompt, type RefPart, type SearchHit, type SessionState, type SlashCommand, type Snapshot, type SubscribeResult, type TimelinePage, type TodoItem } from "@claude-ui/protocol";
import { withPart } from "./parts-map.ts";
import { CONTEXT_TOOLS } from "./tools.ts";

export type ToolCall = Extract<Part, { type: "tool_call" }>;
export type PermissionRequest = Extract<Part, { type: "permission_request" }>;
export type QuestionRequest = Extract<Part, { type: "question" }>;
export type TimelineItem = { kind: "part"; part: Part } | { kind: "context"; id: string; calls: ToolCall[] };

export type SessionView = {
  /** Daemon run the seqs belong to (docs/spec.md "Event log and sequence numbers"). */
  logEpoch?: string;
  lastSeq: number;
  state: SessionState;
  /** Seq of the last "needs input" or "finished" (idle or error after work): what makes a session unread. 0 = none. */
  attentionSeq: number;
  /** Model, mode and effort: from the subscribe reply, then from later session_model / _permission_mode / _effort parts. */
  model?: string;
  permissionMode?: PermissionMode;
  effort?: Effort;
  /** OpenCode: the agent prompts run as (session_agent), and the primary agents to choose from (`agents` part). */
  agent?: string;
  agents?: AgentInfo[];
  /** OpenCode subagents for the prompt box's `@` picker (not in the chooser). */
  subagents?: AgentInfo[];
  /** OpenCode did not answer the agent list: the chooser offers a retry. */
  agentsFailed?: boolean;
  /** Seq of the subscribe reply: replayed changes up to it are older than the reply's values. */
  settingsSeq: number;
  commands: SlashCommand[];
  /** Latest context_usage; undefined until the daemon reports it. */
  contextUsage?: ContextUsage;
  /** A terminal CLI turn runs in this session (external_turn): the prompt box sends nothing until it ends. */
  externalTurn?: boolean;
  /** A quick compact in place runs in this session (quick_compact), started from any tab: the prompt box queues messages until it ends. */
  compacting?: boolean;
  /** A continue is scheduled at this time (ms) after a usage limit (auto_continue); undefined = none. */
  continueAt?: number;
  /** The last turn ended at the usage limit (limit_stop), with or without a scheduled continue; undefined = none. */
  limitStop?: { resetsAt?: number };
  /** OpenCode is retrying the model call (model_retry); undefined = not. */
  retry?: { attempt: number; message: string; next?: number };
  /** "Next for you": the predicted next prompt after the last turn (prompt_suggestion); undefined = none. */
  suggestion?: string;
  /** Queued messages (prompt_queue) the daemon sends when the session is idle; undefined = none. */
  queue?: { items: QueuedPrompt[]; held?: { reason: "usage_limit" | "not_live"; until?: number } };
  /** Idle, but a background task of the session's own query still runs (session_state `working`). */
  working?: boolean;
  /** Latest todo list (todo_update) of the live turn; cleared on idle, error and rewind. */
  todos: TodoItem[];
  /** Latest todo list (todo_update), kept past idle and error for the Focus page's finished rows; cleared by a rewind (the next todo_update replaces it). */
  lastTodos: TodoItem[];
  order: string[];
  parts: ReadonlyMap<string, Part>;
  /** Paging (docs/spec.md "Event log and sequence numbers"): the cursor of the oldest loaded turn; absent = the whole session is loaded. */
  older?: Cursor;
  /** Parts of the not loaded region that whole-session features need (subagent runs, turn results, running background shells, loaded on demand Edit/Write calls), in pos order. */
  aux: PosPart[];
  /** `session.edits` of this boundary is merged into `aux`. */
  auxEdits?: boolean;
  /** `session.artifacts` of this boundary is merged into `aux` (GH-176). */
  auxArtifacts?: boolean;
  /** The folders the session's CLI keeps plan files in (subscribe reply), to find an ExitPlanMode plan written there. */
  planDirs?: string[];
  /** The view cannot follow a rewind into the not loaded region: App takes a fresh snapshot. */
  stale?: boolean;
};

export const emptySession = (): SessionView => ({ lastSeq: 0, settingsSeq: 0, state: "idle", attentionSeq: 0, commands: [], todos: [], lastTodos: [], order: [], parts: new Map(), aux: [] });

/** A bash mode command of this session still runs: the prompt box shows Stop, Esc kills it. */
export const bashRunning = (s: SessionView) => [...s.parts.values()].some((p) => p.type === "bash" && p.status === "running" && !p.shell);

const detachedAsk = new WeakMap<object, boolean>();
/** An open question of a coordinator the daemon already answered (`detached`): the session is idle, the user's answer is still wanted. Cached per `parts` map. */
export function askingDetached(s: SessionView): boolean {
  let r = detachedAsk.get(s.parts);
  if (r === undefined) detachedAsk.set(s.parts, (r = pendingQuestion(s)?.detached === true));
  return r;
}

/** The state tabs, sidebar and header show: an idle session in which a terminal CLI turn or background work runs shows running. */
export const shownState = (s: SessionView | undefined) => ((s?.externalTurn || s?.working) && s.state === "idle" ? "running" : s?.state);

/**
 * Quick compact gate of a session: "turn" while a turn runs or waits for input (the digest would miss it); when idle but a background task of the session still runs:
 * "task" for an Engine that compacts in place but ends the tasks (`inPlace` without `keepsTasks`: the Claude CLI stops), nothing for one whose tasks survive the compact
 * in place (`keepsTasks`: they keep reporting to the same session), "background" for one that makes a new session (that task keeps reporting here: the caller confirms);
 * undefined otherwise. "turn" and "task" disable Quick compact; "unsupported" (the Engine has none) hides it. `listState` covers a session with no view yet.
 */
export type QuickCompactGate = "turn" | "task" | "background" | "unsupported";
export function quickCompactGate(s: SessionView | undefined, listState?: string, inPlace?: boolean, keepsTasks?: boolean, supported = true): QuickCompactGate | undefined {
  if (!supported) return "unsupported";
  const state = s?.state ?? listState;
  if (state === "running" || state === "needs_input" || s?.externalTurn) return "turn";
  if (!s?.working) return undefined;
  return inPlace ? (keepsTasks ? undefined : "task") : "background";
}
/** What tabs, sidebar and header show: `shownState`, but needs_input while a detached question waits (the state itself stays idle: the coordinator can take notices). Display only. */
export const tabState = (s: SessionView | undefined) => (s && shownState(s) === "idle" && askingDetached(s) ? ("needs_input" as const) : shownState(s));

const lineage = new WeakMap<string[], object>();
const extended = new WeakSet<string[]>();
/** Token shared by an `order` and the orders made from it by appending only (applyEvent); any other order has its own. Lets a memo over `order` extend instead of rebuild. */
export function orderLineage(order: string[]): object {
  let t = lineage.get(order);
  if (!t) lineage.set(order, (t = {}));
  return t;
}

export function applyEvent(s: SessionView, e: Event): SessionView {
  if (e.seq <= s.lastSeq) return s;
  const { part } = e;
  if (part.type === "session_state") {
    const attention = isAttention(s.state, part);
    // Not live: drop the list, so a later turn without TodoWrite shows no stale one (OpenCode todoState "clear").
    const todos = part.state === "idle" || part.state === "error" ? [] : s.todos;
    return { ...s, lastSeq: e.seq, state: part.state, working: !!part.working, attentionSeq: attention ? e.seq : s.attentionSeq, todos };
  }
  if ((part.type === "session_model" || part.type === "session_permission_mode" || part.type === "session_effort" || part.type === "session_agent") && e.seq <= s.settingsSeq)
    return { ...s, lastSeq: e.seq };
  if (part.type === "session_model") return { ...s, lastSeq: e.seq, model: part.model };
  if (part.type === "session_permission_mode") return { ...s, lastSeq: e.seq, permissionMode: part.mode };
  if (part.type === "session_effort") return { ...s, lastSeq: e.seq, effort: part.effort };
  if (part.type === "session_agent") return { ...s, lastSeq: e.seq, agent: part.agent };
  if (part.type === "agents") return { ...s, lastSeq: e.seq, agents: part.agents, subagents: part.subagents ?? [], agentsFailed: !!part.failed };
  if (part.type === "commands") return { ...s, lastSeq: e.seq, commands: part.commands };
  if (part.type === "context_usage") return { ...s, lastSeq: e.seq, contextUsage: part.usage };
  if (part.type === "rewind") {
    const at = s.order.indexOf(part.userMessageId);
    // A paged view that does not hold the message: it is in the not loaded region, so the loaded parts are all after it.
    if (at < 0) return s.older ? { ...s, lastSeq: e.seq, order: [], parts: new Map(), todos: [], lastTodos: [], stale: true } : { ...s, lastSeq: e.seq, todos: [], lastTodos: [] };
    const parts = new Map(s.parts);
    for (const id of s.order.slice(at)) parts.delete(id);
    return { ...s, lastSeq: e.seq, order: s.order.slice(0, at), parts, todos: [], lastTodos: [] };
  }
  if (part.type === "retract") {
    const gone = new Set(part.partIds);
    const parts = new Map(s.parts);
    gone.forEach((id) => parts.delete(id));
    return { ...s, lastSeq: e.seq, order: s.order.filter((id) => !gone.has(id)), parts, aux: s.aux.filter((a) => !gone.has(a.part.id)) };
  }
  if (part.type === "external_turn") return { ...s, lastSeq: e.seq, externalTurn: part.running };
  if (part.type === "quick_compact") return { ...s, lastSeq: e.seq, compacting: part.running };
  if (part.type === "prompt_queue") return { ...s, lastSeq: e.seq, queue: part.items.length ? { items: part.items, ...(part.held && { held: part.held }) } : undefined };
  if (part.type === "auto_continue") return { ...s, lastSeq: e.seq, continueAt: part.at ?? undefined };
  if (part.type === "limit_stop") return { ...s, lastSeq: e.seq, limitStop: part.stopped ? { ...(part.resetsAt && { resetsAt: part.resetsAt }) } : undefined };
  if (part.type === "model_retry") return { ...s, lastSeq: e.seq, retry: part.retry ?? undefined };
  if (part.type === "prompt_suggestion") return { ...s, lastSeq: e.seq, suggestion: part.text ?? undefined };
  // Not rendered: App moves a tab that shows the session live.
  if (part.type === "session_cleared") return { ...s, lastSeq: e.seq };
  if (part.type === "todo_update") return { ...s, lastSeq: e.seq, todos: part.items, lastTodos: part.items };
  // An update of a part in the not loaded region (pos below the cursor): only its aux entry follows; the page fetched later has the latest value.
  if (s.older && e.pos !== undefined && e.pos < s.older.pos && !s.parts.has(part.id)) {
    const i = s.aux.findIndex((a) => a.part.id === part.id);
    if (i < 0) return { ...s, lastSeq: e.seq };
    const aux = s.aux.slice();
    aux[i] = { part, pos: e.pos };
    return { ...s, lastSeq: e.seq, aux };
  }
  // Read before `withPart`: it hands the native Map over, and a later read of `s.parts` copies it.
  const isNew = !s.parts.has(part.id);
  const parts = withPart(s.parts, part);
  let order = s.order;
  if (isNew) {
    order = [...s.order, part.id];
    // Only the first append from an order continues its lineage: a second one (a view branching from the same base) gets its own token.
    if (!extended.has(s.order)) {
      extended.add(s.order);
      lineage.set(order, orderLineage(s.order));
    }
  }
  return { ...s, lastSeq: e.seq, order, parts };
}

/** `withSubscribe` result for a reply that refers to a part the view does not hold: subscribe again with `fresh` (a plain snapshot, no `known`). */
export const MISSING_REFS: unique symbol = Symbol("missing-refs");

const hashes = new WeakMap<Part, string>();
const hashOf = (p: Part): string => {
  let h = hashes.get(p);
  if (h === undefined) hashes.set(p, (h = partHash(p)));
  return h;
};

/** `known` of a `session.subscribe`: [id, partHash] of the view's loaded parts, then of its aux, each newest first, at most KNOWN_MAX entries. */
export function knownOf(s: SessionView): [string, string][] {
  const out: [string, string][] = [];
  for (let i = s.order.length - 1; i >= 0 && out.length < KNOWN_MAX; i--) {
    const p = s.parts.get(s.order[i]!);
    if (p) out.push([p.id, hashOf(p)]);
  }
  for (let i = s.aux.length - 1; i >= 0 && out.length < KNOWN_MAX; i--) {
    const p = s.aux[i]!.part;
    if (!s.parts.has(p.id)) out.push([p.id, hashOf(p)]);
  }
  return out;
}

const isRef = (p: Part | RefPart): p is RefPart => "ref" in p;

/**
 * Call with the `session.subscribe` reply before its events: a different logEpoch empties the view for the full replay.
 * The reply's model, mode and effort are current; the replay must not override them with older values (e.g. a long log
 * replays an old plan mode for seconds).
 */
export function withSubscribe(s: SessionView, reply: Omit<SubscribeResult, "title" | "snapshot"> & { snapshot?: Snapshot }): SessionView;
export function withSubscribe(s: SessionView, reply: Omit<SubscribeResult, "title">): SessionView | typeof MISSING_REFS;
export function withSubscribe(s: SessionView, { logEpoch, seq, session, snapshot: wire, planDirs }: Omit<SubscribeResult, "title">): SessionView | typeof MISSING_REFS {
  if (wire) {
    // A reply with refs: each {ref} is the view's own part (same object, it may hold media the snapshot omits).
    let missing = false;
    const held = (id: string) => s.parts.get(id) ?? s.aux.find((a) => a.part.id === id)?.part;
    const resolve = (p: Part | RefPart): Part => {
      if (!isRef(p)) return p;
      const have = held(p.ref);
      if (!have) missing = true;
      return have as Part;
    };
    const snapshot = {
      heads: wire.heads,
      attentionSeq: wire.attentionSeq,
      page: { parts: wire.page.parts.map(resolve), ...(wire.page.older && { older: wire.page.older }) },
      aux: wire.aux.map((a) => ({ part: resolve(a.part), pos: a.pos })),
    };
    if (missing) return MISSING_REFS;
    // A snapshot is authoritative as of `seq`: heads give the state, the page the parts. Nothing is replayed after it.
    let v: SessionView = { ...emptySession(), logEpoch };
    for (const h of snapshot.heads) v = applyEvent(v, h);
    const { page } = snapshot;
    return {
      ...v,
      lastSeq: seq,
      settingsSeq: seq,
      model: session.model,
      permissionMode: session.permissionMode,
      effort: session.effort,
      agent: session.agent,
      attentionSeq: snapshot.attentionSeq,
      order: page.parts.map((p) => p.id),
      parts: new Map(page.parts.map((p) => [p.id, p])),
      older: page.older,
      aux: snapshot.aux,
      planDirs,
      auxEdits: false,
      auxArtifacts: false,
      stale: false,
    };
  }
  const view = s.logEpoch === logEpoch ? s : { ...emptySession(), logEpoch };
  return { ...view, model: session.model, permissionMode: session.permissionMode, effort: session.effort, agent: session.agent, settingsSeq: seq, planDirs: planDirs ?? view.planDirs };
}

/**
 * The latest heads (state, commands, todos, ...) of a replay reply (`catchUp`, GH-1192): applied at once, so the view shows the current state before the buffered replay lands.
 * `lastSeq` does not move (the replay's events have seq above it and must still apply); `attentionSeq` is the daemon's, the superseded `session_state` events that computed it are not sent.
 */
export function withHeads(s: SessionView, heads: readonly Event[], attentionSeq: number): SessionView {
  let v: SessionView = { ...s, lastSeq: -1 };
  for (const h of heads) v = applyEvent(v, h);
  return { ...v, lastSeq: s.lastSeq, attentionSeq: Math.max(s.attentionSeq, attentionSeq) };
}

/** The page before `before` arrived: prepends it. Ignored when the view's cursor moved on (reset, double request). Aux entries the page now holds are dropped. */
export function withPage(s: SessionView, before: string, page: TimelinePage): SessionView {
  if (s.older?.before !== before) return s;
  const fresh = page.parts.filter((p) => !s.parts.has(p.id));
  const parts = new Map(s.parts);
  fresh.forEach((p) => parts.set(p.id, p));
  const boundary = page.older?.pos ?? 0;
  return { ...s, order: [...fresh.map((p) => p.id), ...s.order], parts, older: page.older, aux: s.aux.filter((a) => a.pos < boundary) };
}

/** `session.edits` for the cursor `before` arrived: merges the Edit/Write parts into aux (by pos, no duplicates). */
export const withEdits = (s: SessionView, before: string, edits: PosPart[]): SessionView => mergeAux(s, before, edits, "auxEdits");

/** `session.artifacts` for the cursor `before` arrived: merges the Artifact publishes into aux (GH-176). */
export const withArtifacts = (s: SessionView, before: string, parts: PosPart[]): SessionView => mergeAux(s, before, parts, "auxArtifacts");

function mergeAux(s: SessionView, before: string, extra: PosPart[], flag: "auxEdits" | "auxArtifacts"): SessionView {
  if (s.older?.before !== before) return s;
  const have = new Set(s.aux.map((a) => a.part.id));
  const aux = [...s.aux, ...extra.filter((e) => !have.has(e.part.id) && !s.parts.has(e.part.id))].filter((a) => a.pos < s.older!.pos).sort((a, b) => a.pos - b.pos);
  return { ...s, aux, [flag]: true };
}

/** A part by id: loaded, else from the not loaded region's aux. */
export const partOf = (s: SessionView, id: string): Part | undefined => s.parts.get(id) ?? s.aux.find((a) => a.part.id === id)?.part;

/** Every part a whole-session feature (agents, totals, background shells, changes) reads: aux (older) then the loaded parts in order. */
export function wholeParts(s: SessionView): Part[] {
  const loaded = s.order.map((id) => s.parts.get(id)!);
  return s.aux.length ? [...s.aux.filter((a) => !s.parts.has(a.part.id)).map((a) => a.part), ...loaded] : loaded;
}

const HIDDEN = new Set<Part["type"]>(["tool_result", "permission_request"]);

const isContextCall = (p: Part): p is ToolCall => p.type === "tool_call" && CONTEXT_TOOLS.has(p.tool);

/** The text and images of prompt `id` (`/fork` puts them back into the new session's box); undefined when it is not loaded. */
export function promptDraft(s: SessionView, id: string): { text: string; images: string[] } | undefined {
  const p = s.parts.get(id);
  return p?.type === "user_text" ? { text: p.text, images: p.images } : undefined;
}

/** Timeline key of a content search hit: a prompt by its uuid; an answer by its API message id, the text block that has the query (else its first). Undefined until loaded. */
export function hitKey(items: TimelineItem[], hit: SearchHit, query: string): string | undefined {
  const parts = items.flatMap((i) => (i.kind === "part" ? [i.part] : []));
  if (hit.role === "user") return parts.find((p) => p.type === "user_text" && p.id === hit.messageId)?.id;
  const blocks = parts.filter((p) => p.type === "assistant_text" && p.id.startsWith(`${hit.messageId}:`));
  const q = query.toLowerCase();
  return (blocks.find((p) => p.type === "assistant_text" && p.text.toLowerCase().includes(q)) ?? blocks[0])?.id;
}

/**
 * Render order: tool_result parts fold into their tool card; permission_request parts are not shown; thinking parts are shown only with `opts.thinking` (never when empty); consecutive read/search calls form one context group.
 * Top level by default; with `parentId`, the child parts of that subagent.
 */
export function timeline(s: SessionView, parentId?: string, opts: { thinking?: boolean } = {}): TimelineItem[] {
  const items: TimelineItem[] = [];
  for (const id of s.order) {
    const part = s.parts.get(id)!;
    // Results fold into their card; reasoning shows only when asked, and not empty; a permission request is marked by its tool card.
    if (part.type === "thinking" && (!opts.thinking || !part.text.trim())) continue;
    if (HIDDEN.has(part.type) || part.parentId !== parentId) continue;
    const prev = items.at(-1);
    if (isContextCall(part) && prev?.kind === "context") prev.calls.push(part);
    else if (isContextCall(part) && prev?.kind === "part" && isContextCall(prev.part))
      items[items.length - 1] = { kind: "context", id: prev.part.id, calls: [prev.part, part] };
    else items.push({ kind: "part", part });
  }
  // A thinking block streams only while it is the last item of a running view: a later item, or a turn that is over, settles it (OpenCode 2 sends no final part for an empty end).
  return items.map((it, i) =>
    it.kind === "part" && it.part.type === "thinking" && it.part.streaming && (i < items.length - 1 || s.state !== "running") ? { kind: "part", part: { ...it.part, streaming: false } } : it,
  );
}

/** A run card shows its result text once: the run's last assistant text step is dropped when it is exactly that text. A truncated result (tail only) keeps the step: its head would be lost. */
export function withoutResultText(items: TimelineItem[], result: string, truncated = false): TimelineItem[] {
  const want = result.trim();
  if (!want) return items;
  let i = items.length - 1;
  while (i >= 0 && !(items[i]!.kind === "part" && (items[i] as { part: Part }).part.type === "assistant_text")) i--;
  const it = items[i];
  if (!it || it.kind !== "part" || it.part.type !== "assistant_text") return items;
  const got = it.part.text.trim();
  return got === want && !truncated ? items.filter((_, n) => n !== i) : items;
}

/** A run's result text: its last assistant text step (a Fork run returns its final text); empty while that step streams or when there is none. */
export function lastTextOf(items: TimelineItem[]): string {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]!;
    if (it.kind === "part" && it.part.type === "assistant_text") return it.part.streaming ? "" : it.part.text;
  }
  return "";
}

/** The steps a run card counts: tool calls, also those folded into a context group. */
export function stepCountOf(items: TimelineItem[]): number {
  return items.reduce((n, i) => n + (i.kind === "context" ? i.calls.length : i.part.type === "tool_call" ? 1 : 0), 0);
}

/** The assistant text of the turn up to and including item `index` (back to its prompt), blocks joined by a blank line; tool calls and reasoning are not text parts. */
export function turnText(items: readonly (TimelineItem | { kind: "fold" })[], index: number): string {
  const texts: string[] = [];
  for (let i = index; i >= 0; i--) {
    const item = items[i]!;
    if (item.kind !== "part") continue;
    if (item.part.type === "user_text" || item.part.type === "bash") break;
    if (item.part.type === "assistant_text" && item.part.streaming) return "";
    if (item.part.type === "assistant_text" && item.part.text) texts.unshift(item.part.text);
  }
  return texts.join("\n\n");
}

/** The oldest unsettled permission request; while one exists the permission panel replaces the prompt box. */
export function pendingPermission(s: SessionView): PermissionRequest | undefined {
  for (const id of s.order) {
    const p = s.parts.get(id)!;
    if (p.type === "permission_request" && !p.settled) return p;
  }
}

const awaiting = new WeakMap<SessionView["parts"], Set<string>>();

/** Tool use ids, and subagent ids, of calls waiting for a permission answer; their cards render expanded. Cached per `parts` map, which every update replaces. */
export function awaitingPermission(s: SessionView): Set<string> {
  let ids = awaiting.get(s.parts);
  if (ids) return ids;
  ids = new Set();
  for (const p of s.parts.values())
    if (p.type === "permission_request" && !p.settled) {
      ids.add(p.toolUseId);
      // The daemon sends no parentId on permission requests; walk up from the call, so every enclosing subagent opens too.
      for (let parent = partOf(s, p.toolUseId)?.parentId; parent && !ids.has(parent); parent = partOf(s, parent)?.parentId)
        ids.add(parent);
    }
  awaiting.set(s.parts, ids);
  return ids;
}

/** The oldest unsettled question; while one exists (and no permission request) the question panel replaces the prompt box. */
export function pendingQuestion(s: SessionView): QuestionRequest | undefined {
  for (const id of s.order) {
    const p = s.parts.get(id)!;
    if (p.type === "question" && !p.settled) return p;
  }
}

/**
 * A whole-session derivation that depends only on the parts `ids` names. Memoized along the append-only lineage of `s.order`: an update that changes none of
 * them returns the same value and reads only the new parts and the tracked ones. `ids`: the part ids to track because of part `p` (its type and tool never
 * change). `seen`: what `compute` can see of a tracked part (undefined: nothing). `dep`: any other input, compared by identity.
 */
export function sessionMemo<T>(o: { ids: (p: Part) => string[]; seen: (p: Part) => unknown; dep: (s: SessionView) => unknown; compute: (s: SessionView) => T }): (s: SessionView) => T {
  type Memo = { len: number; lastId: string | undefined; aux: PosPart[]; dep: unknown; ids: string[]; seen: unknown[]; out: T };
  const memo = new WeakMap<object, Memo>();
  return (s) => {
    const token = orderLineage(s.order);
    const dep = o.dep(s);
    const m = memo.get(token);
    const len = s.order.length;
    const valid = !!m && m.aux === s.aux && m.dep === dep && len >= m.len && (m.len === 0 || s.order[m.len - 1] === m.lastId);
    const added = valid ? s.order.slice(m.len).flatMap((id) => o.ids(s.parts.get(id)!)) : wholeParts(s).flatMap(o.ids);
    const ids = valid ? (added.length ? [...m.ids, ...added] : m.ids) : added;
    // Aux entries change only with `s.aux`; one that is loaded now shows up here.
    const seen = ids.map((id) => {
      const p = s.parts.get(id);
      return p && o.seen(p);
    });
    const out = valid && seen.every((x, i) => x === m.seen[i]) ? m.out : o.compute(s);
    memo.set(token, { len, lastId: s.order[len - 1], aux: s.aux, dep, ids, seen, out });
    return out;
  };
}
