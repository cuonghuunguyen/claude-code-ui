// Quick compact, Claude Code side (docs/spec.md "Quick compact"): the SDK main chain as digest events, the three rows of an in-place compact, the Haiku summariser.
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { query as sdkQuery, type SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import { claudeEnv } from "./claude-env.ts";
import { foldDigest, stripText, summarySystem, type DigestEvent, type Summarise } from "./quick-compact.ts";

type Block = { type?: string; text?: string; id?: string; name?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown; is_error?: boolean };
const resultText = (c: unknown): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((b: Block) => (b.type === "text" ? b.text ?? "" : `[${b.type}]`)).join("\n") : "";

/**
 * The events of `getSessionMessages()`'s main chain. After a native compact the chain starts at the compact summary row
 * (earlier rows are gone), whose text is `earlier`. Subagent rows and meta rows are left out.
 */
export function claudeDigestEvents(main: SessionMessage[]): { earlier?: string; events: DigestEvent[] } {
  const events: DigestEvent[] = [];
  const byId = new Map<string, Extract<DigestEvent, { kind: "tool" }>>();
  let earlier: string | undefined;
  for (const row of main) {
    const r = row as SessionMessage & { isCompactSummary?: boolean; isMeta?: boolean; is_meta?: boolean };
    if (r.type !== "user" && r.type !== "assistant") continue;
    if (r.parent_tool_use_id) continue;
    const content = (r.message as { content?: unknown } | undefined)?.content;
    if (r.isCompactSummary) {
      earlier = stripText(resultText(content)) || undefined;
      continue;
    }
    if (r.isMeta || r.is_meta) continue;
    const blocks: Block[] = typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : [];
    for (const b of blocks) {
      if (b.type === "text") {
        const text = stripText(b.text ?? "");
        if (text) events.push({ kind: r.type, text });
      } else if (b.type === "image") events.push({ kind: "user", text: "[image]" });
      else if (b.type === "tool_use") {
        const e = { kind: "tool" as const, name: b.name ?? "tool", input: b.input ?? {} };
        if (b.id) byId.set(b.id, e);
        events.push(e);
      } else if (b.type === "tool_result") {
        const e = b.tool_use_id ? byId.get(b.tool_use_id) : undefined;
        if (e) Object.assign(e, { out: resultText(b.content), err: !!b.is_error });
      }
    }
  }
  return foldDigest({ ...(earlier && { earlier }), events });
}

const ACK_TEXT = "Quick compact loaded. Continue the conversation here.";
/** The assistant ack in the CLI's own `<synthetic>` shape: a file ending on a user row gets such a reply appended by the CLI ("No response requested."). */
function ackRow(o: { parentUuid: string; uuid: string; messageId: string; timestamp: string; base: Record<string, unknown> }) {
  return {
    parentUuid: o.parentUuid,
    ...o.base,
    type: "assistant",
    uuid: o.uuid,
    timestamp: o.timestamp,
    message: {
      id: o.messageId,
      model: "<synthetic>",
      role: "assistant",
      type: "message",
      stop_reason: "stop_sequence",
      stop_sequence: "",
      usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
      content: [{ type: "text", text: ACK_TEXT }],
    },
  };
}

/**
 * The three rows a quick compact in place appends to the session's transcript, in the shape the CLI 2.1.323 writes for `/compact`: the `compact_boundary`
 * (chain cut: `parentUuid` null, `logicalParentUuid` the last row), the `isCompactSummary` user row with the digest, and the ack. The CLI resumes at the
 * last row: it loads from the summary on. `lastUuid`: the last chain row of the file (undefined for an empty one). Three JSONL lines; `uuids` in row order.
 * `names` (`nameRows`) follow the ack: the SDK names a session from the last 64 KB of its file, which a large digest alone fills.
 */
export function inPlaceRows(o: { id: string; cwd: string; lastUuid?: string; digest: string; preTokens: number; now: Date; boundary?: string; uuid?: () => string; names?: readonly object[] }): { text: string; boundary: string; summary: string; ack: string } {
  const uuid = o.uuid ?? randomUUID;
  const boundary = o.boundary ?? uuid();
  const [summary, ack] = [uuid(), uuid()] as const;
  const base = { isSidechain: false, userType: "external", cwd: o.cwd, sessionId: o.id };
  const at = (ms: number) => new Date(o.now.getTime() + ms).toISOString();
  const rows = [
    { parentUuid: null, ...(o.lastUuid && { logicalParentUuid: o.lastUuid }), ...base, type: "system", subtype: "compact_boundary", content: "Conversation compacted", isMeta: false, timestamp: at(0), uuid: boundary, level: "info", compactMetadata: { trigger: "manual", preTokens: o.preTokens } },
    { parentUuid: boundary, ...base, type: "user", message: { role: "user", content: o.digest }, isVisibleInTranscriptOnly: true, isCompactSummary: true, uuid: summary, timestamp: at(1) },
    ackRow({ parentUuid: summary, uuid: ack, messageId: uuid(), timestamp: at(2), base }),
    ...(o.names ?? []),
  ];
  return { text: rows.map((r) => `${JSON.stringify(r)}\n`).join(""), boundary, summary, ack };
}

/** Row types the SDK names a session by, read from the file's last 64 KB (`listSessions`, `getSessionInfo`). */
const NAME_TYPES = ["custom-title", "ai-title", "last-prompt"] as const;

/** The last row of each NAME_TYPES type in `file`, in file order; [] when the file cannot be read. Re-appended after a compact (`inPlaceRows` `names`). */
export async function nameRows(file: string): Promise<object[]> {
  const last = new Map<string, { at: number; row: object }>();
  const needles = NAME_TYPES.map((t) => `"type":"${t}"`);
  let n = 0;
  try {
    for await (const line of createInterface({ input: createReadStream(file, "utf8"), crlfDelay: Infinity })) {
      n++;
      if (!needles.some((x) => line.includes(x))) continue;
      try {
        const row = JSON.parse(line) as { type?: string };
        if (NAME_TYPES.includes(row.type as never)) last.set(row.type!, { at: n, row });
      } catch {
        // A line that is no JSON.
      }
    }
  } catch {
    return [];
  }
  return [...last.values()].sort((a, b) => a.at - b.at).map((x) => x.row);
}

export const SUMMARY_TIMEOUT_MS = 120_000;

/** One tool-less Haiku turn per call (no warm spare: a quick compact over the cap is rare). `env`: the Project's Claude account. */
export function claudeSummarise(o: { cwd: string; env?: NodeJS.ProcessEnv; query?: typeof sdkQuery; timeoutMs?: number }): Summarise {
  return async (text, maxTokens, signal) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? SUMMARY_TIMEOUT_MS);
    signal?.addEventListener("abort", () => ctl.abort(), { once: true });
    try {
      const q = (o.query ?? sdkQuery)({
        prompt: text,
        options: { systemPrompt: summarySystem(maxTokens), thinking: { type: "disabled" }, tools: [], maxTurns: 1, persistSession: false, model: "haiku", cwd: o.cwd, env: o.env ?? claudeEnv(), settingSources: [], mcpServers: {}, strictMcpConfig: true, settings: { disableAllHooks: true }, abortController: ctl } as never,
      });
      for await (const m of q) {
        if (m.type !== "result") continue;
        if (m.subtype !== "success" || m.is_error) throw new Error(("result" in m && m.result) || `Claude failed (${m.subtype})`);
        if (!m.result.trim()) throw new Error("Claude returned no summary");
        return m.result.trim();
      }
      throw new Error(ctl.signal.aborted ? "the summary timed out" : "Claude returned no summary");
    } finally {
      clearTimeout(timer);
    }
  };
}
