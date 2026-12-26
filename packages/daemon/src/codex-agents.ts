// The subagents and Fork runs of a Codex session as cards (docs/spec.md "Codex engine", "Subagents", "Fork run"): each child thread is one run, live and read back. Only what is shown: which child
// may run, is stopped or deleted is decided in codex-engine.ts.
import type { Part, ToolStatus } from "@claude-ui/protocol";
import { CodexMapper, type AgentRow } from "./codex-parts.ts";

type Json = Record<string, any>;
type SubagentPart = Extract<Part, { type: "subagent" }>;
type Card = {
  part: SubagentPart & { parentId?: string };
  /** The name the parent gave it; without one its spawn was not seen. */
  name?: string;
  /** The last answer of its running or last turn. */
  text?: string;
  /** A turn of its thread began: that one ends the card. */
  ran?: true;
  /** Of an inline task: the tool call shows the run, only its steps are shown under it. */
  hidden?: true;
};

/** A stored child thread; without `turns` they could not be read. `call`: it is the Fork run of that call, with `inline` its inline task. */
export type StoredChild = { id: string; parent: string; turns?: Json[]; call?: string; inline?: true };

const NAME_MAX = 80;
const UNREAD = "The steps of this subagent could not be read.";
/** What the user already reads on the card itself, or in the row of its spawn. */
const SILENT = new Set(["wait", "closeAgent", "resumeAgent", "completed", "interrupted"]);
const STEPS = new Set<Part["type"]>(["assistant_text", "thinking", "tool_call", "tool_result", "subagent"]);

/** v2 names a subagent by its task, v1 only by its prompt. */
const nameOf = (item: Json): string | undefined => {
  const name = item.agentPath?.split("/").at(-1) || item.prompt?.split("\n").find((l: string) => l.trim())?.trim();
  return name && (name.length > NAME_MAX ? `${name.slice(0, NAME_MAX)}…` : name);
};

/** The answer of the `fork` tool (fork-guidance.ts), or why there is none. */
function forkAnswer(item: Json): { status: ToolStatus; text: string } {
  const text: string = (item.contentItems ?? []).map((c: Json) => c.text ?? "").join("\n");
  // Codex keeps no answer of a call that it interrupted.
  if (!item.success) return { status: text ? "error" : "stopped", text };
  try {
    const r = JSON.parse(text) as { status?: string; text?: string; error?: string };
    return { status: r.status === "done" || r.status === "error" ? r.status : "stopped", text: (r.status === "error" && r.error) || r.text || "" };
  } catch {
    return { status: "done", text };
  }
}

export class CodexAgents {
  /** Fork call → its card, also before it has a thread. */
  private readonly forks = new Map<string, Card>();
  /** Child thread → its card. */
  private readonly cards = new Map<string, Card>();
  /** Child thread → the thread that started it. */
  private readonly parents = new Map<string, string>();
  /** Child thread → the mapper of its stored turns: it knows which are shown. */
  private readonly stored = new Map<string, CodexMapper>();

  /** `redact`: see CodexMapper. */
  constructor(private readonly redact: (text: string) => string) {}

  /** A mapper for the items of a thread, whose subagent items make cards here. */
  mapper = (threadId: string) => new CodexMapper(this.redact, (item, completed, status) => (item.type === "dynamicToolCall" ? this.fork(threadId, item, completed, status) : this.item(threadId, item, completed)));

  /** A call of the `fork` tool in the thread `owner`. The turn of the fork ends its card; the call does when it has none. */
  private fork(owner: string, item: Json, completed: boolean, state: ToolStatus): Part[] {
    let card = this.forks.get(item.id);
    const out: Part[] = [];
    if (!card) {
      const name = String(item.arguments?.description ?? "");
      const parentId = this.cards.get(owner)?.part.id;
      card = { name, part: { type: "subagent", id: item.id, toolUseId: item.id, agentType: "fork", description: name, status: "running", startedAt: item.startedAtMs ?? Date.now(), ...(parentId && { parentId }) } };
      this.forks.set(item.id, card);
      out.push(card.part);
    }
    if (!completed || card.ran || card.part.status !== "running") return out;
    // A Stop puts a sentence for the model around the answer: no result to show.
    const { status, text } = state === "stopped" ? { status: state, text: "" } : forkAnswer(item);
    return this.close(card, state === "denied" ? state : status, text, item.completedAtMs ?? Date.now());
  }

  /** The thread that runs for a `fork` call. */
  forked(threadId: string, parent: string, callId: string) {
    this.adopt(threadId, parent);
    const card = this.forks.get(callId);
    if (card) this.cards.set(threadId, card);
  }

  /** The thread that runs for an `inline_task` call. */
  inlined(threadId: string, parent: string, callId: string) {
    this.adopt(threadId, parent);
    this.cards.set(threadId, { hidden: true, part: { type: "subagent", id: callId, toolUseId: callId, description: "", status: "running", startedAt: Date.now() } });
  }

  /** The turn of the calls ended: so did each fork. */
  endForks(): Part[] {
    return [...this.forks.values()].flatMap((c) => (c.part.status === "running" ? this.close(c, "stopped", c.text ?? "", Date.now()) : []));
  }

  /** A subagent item of the thread `owner`: the parts of the card, or the row it is shown as; undefined: the row of any other item. */
  private item(owner: string, item: Json, completed: boolean): Part[] | AgentRow | undefined {
    const kind: string = item.tool ?? item.kind;
    if (item.status === "failed") return undefined;
    const threadId: string | undefined = item.agentThreadId ?? item.receiverThreadIds?.[0];
    if (kind === "spawnAgent" || kind === "started") {
      // v1 names the thread only at the end; without one it started none.
      if (!threadId) return completed ? undefined : [];
      return this.spawned(owner, threadId, item);
    }
    if (kind === "sendInput" || kind === "interacted") return { tool: "SendMessage", input: { to: (threadId && this.nameOf(threadId)) ?? "subagent", ...(item.prompt && { message: item.prompt }) } };
    return SILENT.has(kind) ? [] : undefined;
  }

  private spawned(owner: string, threadId: string, item: Json): Part[] {
    this.adopt(threadId, owner);
    const card = this.cards.get(threadId);
    if (card?.name) return [];
    const name = nameOf(item);
    // Its turn can come before the item: the card it got then is named now.
    const part = card ? card.part : this.open(threadId, item.id, item.startedAtMs).part;
    const parentId = this.cards.get(owner)?.part.id;
    this.cards.set(threadId, { ...card, name, part: { ...part, ...(name && { description: name }), ...(parentId && { parentId }) } });
    return [this.cards.get(threadId)!.part];
  }

  private open(threadId: string, id = `agent:${threadId}`, startedAt = Date.now()): Card {
    const parentId = this.cards.get(this.parents.get(threadId) ?? "")?.part.id;
    const card: Card = { part: { type: "subagent", id, toolUseId: id, description: "Subagent", status: "running", startedAt, ...(parentId && { parentId }) } };
    this.cards.set(threadId, card);
    return card;
  }

  private close(card: Card, status: ToolStatus, output: string, at: number): Part[] {
    const { endedAt: _, ...part } = card.part;
    card.part = { ...part, status, endedAt: Math.max(at, part.startedAt) };
    const { id, parentId } = part;
    if (card.hidden) return [];
    const isError = status === "error" || status === "denied";
    return [card.part, { type: "tool_result", id: `${id}:result`, toolUseId: id, output: isError ? this.redact(output) : output, isError, ...(parentId && { parentId }) }];
  }

  /** A turn of the child began: a later one runs in the same card. */
  started(threadId: string): Part[] {
    const known = this.cards.get(threadId);
    const card = known ?? this.open(threadId);
    card.text = undefined;
    card.ran = true;
    if (known?.part.status === "running") return [];
    const { endedAt: _, ...part } = card.part;
    card.part = { ...part, status: "running" };
    return card.hidden ? [] : [card.part];
  }

  /** `turn` of the child ended just now: a later read of the thread leaves it out. */
  ended(threadId: string, turn: Json): Part[] {
    if (!this.cards.has(threadId)) return [];
    this.storedMapper(threadId).shown.add(turn.id);
    return this.end(threadId, turn, Date.now());
  }

  private end(threadId: string, turn: Json, at: number): Part[] {
    const card = this.cards.get(threadId)!;
    if (turn.status === "failed") return this.close(card, "error", turn.error?.message ?? "The turn failed.", at);
    return this.close(card, turn.status === "completed" ? "done" : "stopped", card.text ?? "", at);
  }

  /** The parts of a child as steps of its card. Its prompt and the end of its turns show on the card; a notice is never hidden in one. */
  under(threadId: string, parts: Part[]): Part[] {
    const known = this.cards.get(threadId);
    const steps = parts.some((p) => STEPS.has(p.type));
    const card = known ?? (steps ? this.open(threadId) : undefined);
    const out: Part[] = card && !known ? [card.part] : [];
    for (const p of parts) {
      if (p.type === "notice") out.push(p);
      if (!card || !STEPS.has(p.type)) continue;
      if (p.type === "assistant_text" && !p.streaming) card.text = p.text;
      out.push({ ...p, parentId: card.part.id });
    }
    return out;
  }

  /** Nothing of the child runs any more: a running card ends as stopped. A fork that never ran: its call says why. */
  settle(threadId: string): Part[] {
    const card = this.cards.get(threadId);
    return card?.part.status === "running" && (card.ran || card.part.agentType !== "fork") ? this.close(card, "stopped", card.text ?? "", Date.now()) : [];
  }

  /** `parts` of the stored turns of the session, with the stored steps of each subagent right after its card: a page of the history holds both. */
  history(parts: Part[], children: StoredChild[]): Part[] {
    const left = new Map(children.map((c) => [c.id, c]));
    for (const c of children) !c.call ? this.adopt(c.id, c.parent) : c.inline ? this.inlined(c.id, c.parent, c.call) : this.forked(c.id, c.parent, c.call);
    /** Fork cards with the end of their own turn: the answer of the call says the same. */
    const ended = new Set<string>();
    const expand = (list: Part[]): Part[] =>
      list.flatMap((p): Part[] => {
        if (p.type === "tool_result" && ended.has(p.id)) return [];
        const threadId = p.type === "subagent" || p.type === "tool_call" ? this.threadOf(p.id) : undefined;
        if (!threadId) return [p];
        const child = left.get(threadId);
        left.delete(threadId);
        if (child?.inline) return [p, ...(child.turns?.length ? steps(child, child.turns) : [])];
        if (child?.turns?.length) {
          if (child.call) ended.add(`${p.id}:result`);
          return steps(child, child.turns);
        }
        const card = this.cards.get(threadId)!;
        return card.part.status === "running" ? this.close(card, "done", UNREAD, card.part.startedAt) : [p];
      });
    const steps = ({ id }: StoredChild, turns: Json[]): Part[] => {
      const mapper = this.storedMapper(id);
      if (!mapper.unseen(turns).length) return [];
      // The error of a failed turn shows on the card.
      const inner = expand(this.under(id, mapper.history(turns).filter((p) => p.type !== "notice")));
      const last = turns.at(-1)!;
      const at = Math.max((last.completedAt ?? last.startedAt ?? 0) * 1000, ...(last.items ?? []).map((i: Json) => i.completedAtMs ?? 0));
      const [card, result] = this.end(id, last, at);
      return card ? [card, ...inner, result!] : inner;
    };
    const out = expand(parts);
    // Used again since. A child without a card was started in a turn that a rewind cut.
    for (const c of left.values()) if (c.turns?.length && this.cards.has(c.id)) out.push(...steps(c, c.turns));
    return out;
  }

  private storedMapper(threadId: string): CodexMapper {
    const mapper = this.stored.get(threadId) ?? this.mapper(threadId);
    this.stored.set(threadId, mapper);
    return mapper;
  }

  threadOf(cardId: string): string | undefined {
    return [...this.cards].find(([, c]) => c.part.id === cardId)?.[0];
  }

  nameOf(threadId: string): string | undefined {
    return this.cards.get(threadId)?.name;
  }

  parentOf(threadId: string): string | undefined {
    return this.parents.get(threadId);
  }

  adopt(threadId: string, parent: string) {
    this.parents.set(threadId, parent);
  }

  /** The thread and all below it, the deepest first. */
  below(threadId: string, seen = new Set<string>()): string[] {
    if (seen.has(threadId)) return [];
    seen.add(threadId);
    return [...[...this.parents].filter(([, parent]) => parent === threadId).flatMap(([id]) => this.below(id, seen)), threadId];
  }
}
