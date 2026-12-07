// Files changed in a session, for the changes tab (docs/spec.md "Layout"): built from its successful Edit/Write calls.
import type { Part, PosPart } from "@claude-ui/protocol";
import { lineStats } from "./diff-stats.ts";
import { orderLineage, partOf, wholeParts, type SessionView, type ToolCall } from "./store.ts";
import { diffStats } from "./tools.ts";

const EDIT_TOOLS = new Set(["Edit", "Write"]);

/** `original`: the file before the session's first change of it, when the daemon sent it (live queries only). */
export type FileChange = { path: string; original?: string | null; calls: ToolCall[]; results: (Part | undefined)[] };

type Entry = { id: string; rid: string };
/** Per order lineage (store.ts `orderLineage`): what the last `sessionChanges` walk saw, so an appended part costs O(new parts + edit calls), not O(parts). */
type Memo = { len: number; lastId: string | undefined; aux: PosPart[]; entries: Entry[]; seen: (Part | undefined)[]; res: (Part | undefined)[]; out: FileChange[] };
const memo = new WeakMap<object, Memo>();

const editEntry = (p: Part | undefined): Entry | undefined => (p?.type === "tool_call" && EDIT_TOOLS.has(p.tool) ? { id: p.id, rid: `${p.toolUseId}:result` } : undefined);

/** The changed files of the Edit/Write calls `entries` (in whole-session order), by the rules of `sessionChanges`. */
function build(s: SessionView, order: string[], entries: Entry[]): Memo {
  const byPath = new Map<string, FileChange>();
  const seen: (Part | undefined)[] = [];
  const res: (Part | undefined)[] = [];
  for (const e of entries) {
    const p = partOf(s, e.id);
    const result = partOf(s, e.rid);
    seen.push(p);
    res.push(result);
    if (p?.type !== "tool_call" || p.status !== "done") continue;
    const path = (p.input as { file_path?: unknown }).file_path;
    if (typeof path !== "string") continue;
    const c = byPath.get(path) ?? { path, calls: [], results: [] };
    if (!byPath.has(path)) byPath.set(path, c);
    // Only the first call's original is the file before the session: the daemon sends one per path per query, so after a restart a later call's
    // original already holds the earlier edits.
    if (!c.calls.length && result?.type === "tool_result" && "original" in result) c.original = result.original;
    c.calls.push(p);
    c.results.push(result);
  }
  return { len: order.length, lastId: order[order.length - 1], aux: s.aux, entries, seen, res, out: [...byPath.values()] };
}

/**
 * Changed files in order of their first change, subagents included.
 * Memoized along the append-only lineage of `s.order`: a streamed update that adds no Edit/Write call and changes none returns the same array.
 */
export function sessionChanges(s: SessionView): FileChange[] {
  const token = orderLineage(s.order);
  const m = memo.get(token);
  let entries: Entry[];
  if (m && m.aux === s.aux && s.order.length >= m.len && (m.len === 0 || s.order[m.len - 1] === m.lastId)) {
    entries = m.entries;
    let full = false;
    let grown = false;
    let known: Set<string> | undefined;
    for (let i = m.len; i < s.order.length; i++) {
      const id = s.order[i]!;
      const e = editEntry(s.parts.get(id));
      if (!e) continue;
      known ??= new Set(m.entries.map((x) => x.id));
      if (known.has(id)) {
        full = true;
        break;
      }
      if (!grown) {
        entries = entries.slice();
        grown = true;
      }
      entries.push(e);
      known.add(id);
    }
    if (!full) {
      const same = !grown && m.entries.every((e, i) => partOf(s, e.id) === m.seen[i] && partOf(s, e.rid) === m.res[i]);
      if (same) {
        if (m.len !== s.order.length) memo.set(token, { ...m, len: s.order.length, lastId: s.order[s.order.length - 1] });
        return m.out;
      }
      const next = build(s, s.order, entries);
      memo.set(token, next);
      return next.out;
    }
  }
  entries = [];
  for (const p of wholeParts(s)) {
    const e = editEntry(p);
    if (e) entries.push(e);
  }
  const next = build(s, s.order, entries);
  memo.set(token, next);
  return next.out;
}

/** Whether `part` occurs exactly once in `text`, overlapping matches counted. */
const once = (text: string, part: string) => {
  const i = text.indexOf(part);
  return i >= 0 && text.indexOf(part, i + 1) < 0;
};

/**
 * The file before the session's changes: the daemon's original, else the calls undone backwards from `after` (the disk).
 * Undefined when that is ambiguous: a replace_all Edit (its new text may also have been there before), an Edit whose new text is empty or not
 * found exactly once, a Write that is not the creation of the file by the first call.
 * ponytail: a restored transcript has no originals, so such files show the per-call diffs instead.
 */
export function baseline(after: string, c: FileChange): string | undefined {
  if (c.original !== undefined) return c.original ?? "";
  let text = after;
  for (let i = c.calls.length - 1; i >= 0; i--) {
    const call = c.calls[i]!;
    const input = call.input as { old_string?: unknown; new_string?: unknown; replace_all?: unknown };
    if (call.tool === "Write") {
      const out = c.results[i]?.type === "tool_result" ? (c.results[i] as { output: unknown }).output : undefined;
      // Only a created file has a known before: nothing.
      return i === 0 && typeof out === "string" && /created successfully/i.test(out) ? "" : undefined;
    }
    const { old_string: from, new_string: to } = input;
    if (typeof from !== "string" || typeof to !== "string" || !to || input.replace_all === true || !once(text, to)) return undefined;
    text = text.replace(to, () => from);
  }
  return text;
}

export type Stats = { added: number; removed: number };

/** Undefined when the diff is large (see lineStats): the caller shows the file without a diff until the user asks. */
export function fileStats(before: string, after: string, name: string): Stats | undefined {
  return lineStats(name, before, after);
}

/** Sum of the per-call diffs: the stats of a file without a baseline. */
export function callStats(c: FileChange): Stats {
  return c.calls.reduce(
    (t, call) => {
      const s = diffStats(call.tool, call.input);
      return s ? { added: t.added + s.added, removed: t.removed + s.removed } : t;
    },
    { added: 0, removed: 0 },
  );
}
