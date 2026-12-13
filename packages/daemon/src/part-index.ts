// Materialized view of a session's event log (docs/spec.md "Event log and sequence numbers", paged subscribe): the same fold the
// client's applyEvent does, kept so the daemon can send whole-turn pages instead of replaying every delta.
import { HEAD_PART_TYPES, isArtifactPublish, isAttention, isBackgroundShell, isEditOf, isPlanFileWrite, planOfCall, PAGE_PARTS, PAGE_TURNS, TIMELINE_EXCLUDED } from "@claude-ui/protocol";
import type { Event, Part, PosPart, SessionState, TimelinePage } from "@claude-ui/protocol";

type Entry = { part: Part; pos: number; seq: number };
const EDIT_TOOLS = new Set(["Edit", "Write"]);

const isPlanCall = (p: Part): boolean => p.type === "tool_call" && p.tool === "ExitPlanMode";

export class PartIndex {
  private order: string[] = [];
  private byId = new Map<string, Entry>();
  private headEvents = new Map<Part["type"], Event>();
  private state: SessionState = "idle";
  /** Seq of the last "needs input" or "finished" (same rule as the client store). */
  attentionSeq = 0;

  /** The latest version of a timeline part; undefined when unknown (never seen, rewound or retracted). */
  get(id: string): Part | undefined {
    return this.byId.get(id)?.part;
  }

  /** Folds one event (seq set); returns the existing pos for an update of a timeline part, else undefined. */
  apply(e: Event): number | undefined {
    const { part } = e;
    if (HEAD_PART_TYPES.has(part.type)) {
      if (part.type === "session_state") {
        if (isAttention(this.state, part)) this.attentionSeq = e.seq;
        this.state = part.state;
      }
      this.headEvents.set(part.type, e);
      return undefined;
    }
    if (part.type === "rewind") {
      const at = this.order.indexOf(part.userMessageId);
      if (at >= 0) {
        for (const id of this.order.slice(at)) this.byId.delete(id);
        this.order.length = at;
      }
      this.headEvents.delete("todo_update");
      return undefined;
    }
    if (part.type === "retract") {
      const gone = new Set(part.partIds);
      gone.forEach((id) => this.byId.delete(id));
      this.order = this.order.filter((id) => !gone.has(id));
      return undefined;
    }
    if (TIMELINE_EXCLUDED.has(part.type)) return undefined;
    const known = this.byId.get(part.id);
    if (known) {
      known.part = part;
      known.seq = e.seq;
      return known.pos;
    }
    this.byId.set(part.id, { part, pos: e.seq, seq: e.seq });
    this.order.push(part.id);
    return undefined;
  }

  /** Latest session_state, commands, context_usage, external_turn, auto_continue, limit_stop, model_retry and todo_update events, by seq. */
  heads(): Event[] {
    return [...this.headEvents.values()].sort((a, b) => a.seq - b.seq);
  }

  private part(i: number) {
    return this.byId.get(this.order[i]!)!;
  }

  private isTurnStart(i: number) {
    const p = this.part(i).part;
    return p.type === "user_text" && !p.parentId;
  }

  /** Index of the turn start at or before `i` (0 when none: turn 0). */
  private turnStart(i: number) {
    while (i > 0 && !this.isTurnStart(i)) i--;
    return i;
  }

  private page(start: number, end: number): TimelinePage {
    const parts: Part[] = [];
    for (let i = start; i < end; i++) parts.push(this.part(i).part);
    return start > 0 ? { parts, older: { before: this.order[start]!, pos: this.part(start).pos } } : { parts };
  }

  private pageEnding(end: number, until?: string): TimelinePage {
    let start = end;
    for (let turns = 0; start > 0 && turns < PAGE_TURNS && end - start < PAGE_PARTS; turns++) start = this.turnStart(start - 1);
    if (until !== undefined) {
      const m = this.order.findIndex((id, i) => i < end && (id === until || id.startsWith(`${until}:`)));
      if (m >= 0) start = Math.min(start, this.turnStart(m));
    }
    return this.page(start, end);
  }

  lastPage(): TimelinePage {
    return this.pageEnding(this.order.length);
  }

  /** First seq of the first part of `page` (a page of this index); 0 for an empty page. */
  startPos(page: TimelinePage): number {
    const first = page.parts[0];
    return first ? (this.byId.get(first.id)?.pos ?? 0) : 0;
  }

  /** The turn of `id` to the end; undefined when `id` is unknown or that is more than `cap` parts. */
  pageFrom(id: string, cap: number): TimelinePage | undefined {
    const i = this.order.indexOf(id);
    if (i < 0) return undefined;
    const start = this.turnStart(i);
    return this.order.length - start > cap ? undefined : this.page(start, this.order.length);
  }

  /** The page before the part `before`; undefined when it is unknown (an unknown cursor). */
  pageBefore(before: string, until?: string): TimelinePage | undefined {
    const end = this.order.indexOf(before);
    return end < 0 ? undefined : this.pageEnding(end, until);
  }

  /** First seq of a part, undefined when unknown. */
  posOf(id: string): number | undefined {
    return this.byId.get(id)?.pos;
  }

  /** Parts before `beforePos` that whole-session features need: subagents, turn results, background Bash calls (any status), the newest ExitPlanMode call, and the plan file behind it (the newest plan-file Write and the Edit / MultiEdit calls of that file after it). `dirs`: the session's plan folders. */
  aux(beforePos: number, dirs?: readonly string[]): PosPart[] {
    // Recent CLIs call ExitPlanMode with an empty input and keep the plan in a file the model wrote and revised.
    const keep = new Set<string>();
    let call = false;
    let path: string | undefined;
    for (let i = this.order.length - 1; i >= 0 && !(call && path); i--) {
      const e = this.byId.get(this.order[i]!)!;
      if (e.pos >= beforePos) continue;
      if (!call && isPlanCall(e.part)) (keep.add(e.part.id), (call = true));
      else if (!path && isPlanFileWrite(e.part, dirs)) {
        keep.add(e.part.id);
        path = (e.part.input as { file_path: string }).file_path;
        for (let j = i + 1; j < this.order.length; j++) {
          const later = this.byId.get(this.order[j]!)!;
          if (later.pos < beforePos && isEditOf(later.part, path)) keep.add(later.part.id);
        }
      }
    }
    return this.scan(beforePos, (p) => keep.has(p.id) || p.type === "subagent" || p.type === "turn_result" || (p.type === "tool_call" && isBackgroundShell(p)));
  }

  /** The plan of the ExitPlanMode call `toolUseId` (see planOfCall; a call not indexed yet counts as the newest part). */
  planOf(toolUseId: string, dirs?: readonly string[]): string | undefined {
    const parts = this.order.map((id) => this.byId.get(id)!.part);
    let at = parts.findIndex((p) => p.type === "tool_call" && p.toolUseId === toolUseId);
    if (at < 0) {
      parts.push({ type: "tool_call", id: toolUseId, toolUseId, tool: "ExitPlanMode", input: {}, status: "running" });
      at = parts.length - 1;
    }
    return planOfCall(parts, at, dirs);
  }

  /** Edit/Write calls before `beforePos` and their results. */
  edits(beforePos: number): PosPart[] {
    const calls = new Set<string>();
    return this.scan(beforePos, (p) => {
      if (p.type === "tool_call" && EDIT_TOOLS.has(p.tool)) return !!calls.add(p.toolUseId);
      return p.type === "tool_result" && calls.has(p.toolUseId);
    });
  }

  /** Done Artifact publishes before `beforePos` and their results (GH-176; the same filter as the client's artifact list). */
  artifacts(beforePos: number): PosPart[] {
    const calls = new Set<string>();
    return this.scan(beforePos, (p) => {
      if (p.type === "tool_call") return isArtifactPublish(p) && !!calls.add(p.toolUseId);
      return p.type === "tool_result" && calls.has(p.toolUseId);
    });
  }

  /** The latest version of every timeline part `keep` accepts, in order (rewound and retracted parts are gone); no position cap. */
  timeline(keep: (p: Part) => boolean): Part[] {
    return this.order.map((id) => this.byId.get(id)!.part).filter(keep);
  }

  private scan(beforePos: number, keep: (p: Part) => boolean): PosPart[] {
    const out: PosPart[] = [];
    for (const id of this.order) {
      const e = this.byId.get(id)!;
      if (e.pos >= beforePos) break;
      if (keep(e.part)) out.push({ part: e.part, pos: e.pos });
    }
    return out;
  }
}
