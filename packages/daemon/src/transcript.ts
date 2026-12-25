// Incremental read of a session's JSONL transcript: each read parses only the lines the CLI appended since the last one.
import { readdirSync, readFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import type { SessionMessage, SessionStore, SessionStoreEntry } from "@anthropic-ai/claude-agent-sdk";

/**
 * The restore order of a session's history: each subagent run's messages (they name the Agent call that started it with
 * `parent_tool_use_id`) right after the message of that call's result (else of the call), so a run sits inside its turn as it does live
 * and a page of whole turns holds it with its children. A run whose call is not found goes before the main chain, with the oldest page.
 * `pruneOrphans` (restore): such a run was started before a compaction (the chain restores from its summary), so its subagent part never
 * exists and its parts render nowhere; it and the runs nested in it keep only their Edit/Write calls and results (the changes tab reads
 * them), else a just compacted session's first page would carry every earlier run. The restore still counts every read message as known
 * (`Session.restore` `read`), so a sync does not log the pruned ones. A sync leaves unanchored runs whole: there such a run is a continuing
 * run whose call the session already knows (also an orphan still writing after the restore; its messages render nowhere). A run with no
 * `parent_tool_use_id` at all (not seen from the SDK) counts as an orphan.
 */
export function interleaveRuns(main: SessionMessage[], runs: SessionMessage[][], opts: { pruneOrphans?: boolean } = {}): SessionMessage[] {
  const blocks = (m: SessionMessage) => ((m.message as { content?: unknown } | undefined)?.content ?? []) as { type?: string; id?: string; name?: string; tool_use_id?: string }[];
  const anchor = new Map<string, string>();
  for (const m of [...main, ...runs.flat()]) {
    const content = blocks(m);
    if (!Array.isArray(content)) continue;
    for (const b of content) {
      if (b.type === "tool_use" && b.id && !anchor.has(b.id)) anchor.set(b.id, m.uuid);
      // A result is the better anchor: the children follow it, as the adapter saw them before.
      else if (b.type === "tool_result" && b.tool_use_id) anchor.set(b.tool_use_id, m.uuid);
    }
  }
  const placedAt = new Map<string, SessionMessage[][]>();
  let lost: SessionMessage[][] = [];
  for (const run of runs) {
    const call = run.find((m) => m.parent_tool_use_id)?.parent_tool_use_id;
    const at = call ? anchor.get(call) : undefined;
    if (at) placedAt.set(at, [...(placedAt.get(at) ?? []), run]);
    else lost.push(run);
  }
  if (opts.pruneOrphans) {
    // Runs nested in an orphan run are orphans too.
    for (let i = 0; i < lost.length; i++)
      for (const m of lost[i]!) {
        const here = placedAt.get(m.uuid);
        if (here) (placedAt.delete(m.uuid), lost.push(...here));
      }
    lost = lost.map(editsOf).filter((run) => run.length);
  }
  const out: SessionMessage[] = [];
  const emit = (list: SessionMessage[]) => {
    for (const m of list) {
      out.push(m);
      const here = placedAt.get(m.uuid);
      if (here) (placedAt.delete(m.uuid), here.forEach(emit));
    }
  };
  lost.forEach(emit);
  emit(main);
  // Runs anchored in a message no emitted run holds.
  [...placedAt.values()].flat().forEach(emit);
  return out;
}

const EDIT_TOOLS = new Set(["Edit", "Write"]);

/** The Edit/Write calls of a run and their results, each message cut to those blocks. */
function editsOf(run: SessionMessage[]): SessionMessage[] {
  const calls = new Set<string>();
  return run.flatMap((m) => {
    const message = m.message as { content?: unknown } | undefined;
    if (!Array.isArray(message?.content)) return [];
    const content = message.content as { type?: string; id?: string; name?: string; tool_use_id?: string }[];
    const kept = content.filter((b) => (b.type === "tool_use" && b.id && EDIT_TOOLS.has(b.name ?? "") ? !!calls.add(b.id) : b.type === "tool_result" && calls.has(b.tool_use_id ?? "")));
    if (!kept.length) return [];
    return [kept.length === content.length ? m : { ...m, message: { ...message, content: kept } }];
  });
}

/** Time slice of a JSONL parse before it yields to the event loop (GH-274: a 5 MB transcript parsed in one go blocked 30-120 ms). */
export const PARSE_SLICE_MS = 8;

/** Parsed lines of `buf` up to `end` (exclusive), unparsable and blank lines skipped; yields (setImmediate) after each `sliceMs` of work. */
export async function parseJsonl(buf: Buffer, end = buf.length, sliceMs = PARSE_SLICE_MS): Promise<unknown[]> {
  const out: unknown[] = [];
  let start = 0;
  let t = performance.now();
  while (start < end) {
    let nl = buf.indexOf(10, start);
    if (nl < 0 || nl > end) nl = end;
    const text = buf.toString("utf8", start, nl);
    start = nl + 1;
    if (text.trim()) {
      try {
        out.push(JSON.parse(text));
      } catch {
        // Not JSON, or a line cut by a concurrent write.
      }
    }
    if (performance.now() - t > sliceMs) {
      await new Promise<void>((r) => setImmediate(r));
      t = performance.now();
    }
  }
  return out;
}

/**
 * Parsed lines of one JSONL file, read on from the last read's offset. A cut last line (a write in progress) waits for the
 * next read; a shorter or replaced file is read again from the start. Unparsable lines are skipped, as the SDK does.
 * Parsed in time slices (parseJsonl); overlapping reads run one after another.
 * ponytail: holds every entry in memory while the session is mirrored (a 43 MB transcript: ~100 MB heap).
 */
export class JsonlTail {
  entries: SessionStoreEntry[] = [];
  private offset = 0;
  private ino?: number;
  private chain: Promise<void> = Promise.resolve();

  read(file: string): Promise<void> {
    const run = this.chain.then(() => this.readNow(file));
    this.chain = run.catch(() => {});
    return run;
  }

  private async readNow(file: string) {
    const fh = await open(file, "r");
    let buf: Buffer;
    let end: number;
    try {
      const { size, ino } = await fh.stat();
      if (size < this.offset || ino !== this.ino) Object.assign(this, { entries: [], offset: 0, ino });
      if (size === this.offset) return;
      buf = Buffer.alloc(size - this.offset);
      const { bytesRead } = await fh.read(buf, 0, buf.length, this.offset);
      end = buf.lastIndexOf(10, bytesRead - 1);
      if (end < 0) return;
    } finally {
      await fh.close();
    }
    const parsed = await parseJsonl(buf, end + 1);
    for (const e of parsed) this.entries.push(e as SessionStoreEntry);
    this.offset += end + 1;
  }

  /** A read-only SDK session store over the entries: getSessionMessages() builds the chain without reading the file again. */
  store(): SessionStore {
    return { load: async () => this.entries, append: async () => {} };
  }
}

/** What the stale-turn check reads of a transcript: its size and its last main-chain user or assistant record. */
export type TranscriptEnd = { size: number; last?: SessionMessage };

/**
 * The end of a JSONL transcript without parsing all of it (GH-239): the file size and the last record of type user or assistant
 * that is not a subagent's (`isSidechain`), from the last `tailBytes`. None found there (a huge last record): no `last`.
 */
export async function transcriptEnd(file: string, tailBytes = 256 * 1024): Promise<TranscriptEnd> {
  const fh = await open(file, "r");
  try {
    const { size } = await fh.stat();
    const from = Math.max(0, size - tailBytes);
    const buf = Buffer.alloc(size - from);
    const { bytesRead } = await fh.read(buf, 0, buf.length, from);
    const lines = buf.toString("utf8", 0, bytesRead).split("\n");
    for (let i = lines.length - 1; i >= (from ? 1 : 0); i--) {
      try {
        const r = JSON.parse(lines[i]!) as { type?: string; isSidechain?: boolean; uuid?: string; message?: unknown };
        if ((r.type === "user" || r.type === "assistant") && !r.isSidechain) return { size, last: { ...r, parent_tool_use_id: null } as unknown as SessionMessage };
      } catch {
        // A cut last line (a write in progress), or not JSON.
      }
    }
    return { size };
  } finally {
    await fh.close();
  }
}

/**
 * Whether a running Claude Code process reports a turn of this session: each interactive CLI writes
 * `<claudeDir>/sessions/<pid>.json` with its `sessionId` and `status` (`busy`, `waiting` for a permission prompt, `idle`).
 * A file of an exited process stays behind, so the PID must be alive. A CLI without `status` (before 2.1.2xx) counts as not running.
 * `anyStatus`: whether any live CLI process runs the session, idle too (SDK-spawned CLIs write the file as well, entrypoint `sdk-ts`).
 * Probed (GH-239, CLI 2.1.285): an SDK-spawned CLI writes `busy` from its init through a turn, a silent 6 s Bash call and a
 * background task included, `idle` at the result, and removes the file when its query closes.
 * A reused PID of a stale file is told apart by `procStart` (`reused`).
 */
export function cliTurnRunning(claudeDir: string, sessionId: string, anyStatus = false) {
  return cliHolders(claudeDir, sessionId).some((h) => anyStatus || h.status === "busy" || h.status === "waiting");
}

/** The live Claude Code processes with session `sessionId` open (see `cliTurnRunning`): `sdk` when an SDK started it (entrypoint `sdk-ts`), else a terminal CLI. */
export function cliHolders(claudeDir: string, sessionId: string, procRoot = "/proc"): { pid: number; sdk: boolean; status?: string }[] {
  const dir = join(claudeDir, "sessions");
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => /^\d+\.json$/.test(n));
  } catch {
    return [];
  }
  return names.flatMap((n) => {
    try {
      const { pid, sessionId: id, status, entrypoint, procStart } = JSON.parse(readFileSync(join(dir, n), "utf8"));
      return id === sessionId && alive(pid) && !reused(procRoot, pid, procStart) ? [{ pid, sdk: typeof entrypoint === "string" && entrypoint.startsWith("sdk"), ...(typeof status === "string" && { status }) }] : [];
    } catch {
      return [];
    }
  });
}

/**
 * Whether `pid` is now another process than the one that wrote the session file (WSL gives low PIDs out again after a reboot).
 * On Linux the CLI's `procStart` is field 22 of `/proc/<pid>/stat`. Nothing to compare (no `/proc`, another format) = not reused.
 */
function reused(procRoot: string, pid: number, procStart: unknown) {
  if (typeof procStart !== "string" || !/^\d+$/.test(procStart)) return false;
  try {
    const stat = readFileSync(join(procRoot, String(pid), "stat"), "utf8");
    // Field 2, the command name in parentheses, may hold spaces and parentheses; the split starts at field 3.
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] !== procStart;
  } catch {
    return false;
  }
}

function alive(pid: unknown) {
  if (!Number.isInteger(pid)) return false;
  try {
    process.kill(pid as number, 0);
    return true;
  } catch (e) {
    // EPERM: it runs under another user.
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * A fork run's transcript (`subagents/agent-<id>.jsonl`) starts with a copy of the parent's Agent call (same tool_use id) and a synthetic
 * user entry holding a tool_result for that id ("Fork started") plus the fork boilerplate (SDK 0.3.285). Both are dropped: they would make
 * a second subagent part with the parent's id and re-anchor the call at the run's own result. Detected by content, so a run without the
 * prefix (another SDK version, a normal subagent) comes back as it is.
 */
export function withoutForkPrefix(run: SessionMessage[]): SessionMessage[] {
  const first = run[0];
  const call = first?.parent_tool_use_id;
  if (!call || first!.type !== "assistant") return run;
  const blocks = (m: SessionMessage) => ((m.message as { content?: unknown } | undefined)?.content ?? []) as { type?: string; id?: string; tool_use_id?: string }[];
  if (!Array.isArray(blocks(first!)) || !blocks(first!).some((b) => b.type === "tool_use" && b.id === call)) return run;
  const at = run.findIndex((m, i) => i > 0 && m.type === "user" && Array.isArray(blocks(m)) && blocks(m).some((b) => b.type === "tool_result" && b.tool_use_id === call));
  return at < 0 ? run : run.slice(at + 1);
}
