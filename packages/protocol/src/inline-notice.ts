// Background inline task (GH-1075, docs/spec.md "Inline tasks"): the placeholder result the `inline_task` call returns at once, and the
// end notice the daemon sends into the parent conversation later, in Claude Code's <task-notification> format. One format for all adapters.

export const INLINE_TASK_TOOL = "mcp__claude-ui__inline_task";
export const INLINE_NOTICE_MAX = 20_000;
const FILES_KEPT = 50;
const ERROR_CHARS = 200;

export type InlineNoticeStatus = "completed" | "failed" | "stopped" | "limit" | "denied";
const STATUS: Record<string, InlineNoticeStatus> = { done: "completed", error: "failed", stopped: "stopped", limit: "limit", denied: "denied" };

/** The `inline_task` result of a background call while it runs. `id`: the task id (Claude: the call's tool_use id). */
export function inlinePlaceholder(id: string, title: string) {
  return { status: "running", background: true, id, title, note: "Runs in the background. Its result arrives as a notice; do not poll. inline_task_output reads progress, inline_task_stop stops it." } as const;
}

/** The result of a background call whose run ended with no notice (the daemon stopped while it ran). */
export function inlineOrphan(reason?: InlineStopReason) {
  return { status: "stopped", background: true, orphan: true, ...(reason && { reason }), text: "", filesChanged: [] as string[] };
}
/** Why a background run stopped with no notice: the session was closed or the conversation cleared; no reason = the daemon stopped. */
export type InlineStopReason = "closed" | "cleared";
const REASON_TEXT: Record<InlineStopReason, string> = { closed: "the session was closed", cleared: "the conversation was cleared" };

type Result = Record<string, unknown> & { status?: unknown; error?: unknown; limit?: unknown; filesChanged?: unknown; text?: unknown };

const clean = (s: string) => s.replace(/[<>\n\r]+/g, " ").trim();

function summary(title: string, r: Result, status: InlineNoticeStatus, orphan: boolean): string {
  const t = `Inline task "${clean(title)}"`;
  if (orphan) return `${t} stopped: ${REASON_TEXT[r.reason as InlineStopReason] ?? "the daemon restarted"}`;
  switch (status) {
    case "completed":
      return `${t} completed`;
    case "failed": {
      const e = clean(typeof r.error === "string" ? r.error : "");
      return `${t} failed${e ? `: ${e.length > ERROR_CHARS ? `${e.slice(0, ERROR_CHARS - 1)}…` : e}` : ""}`;
    }
    case "stopped":
      return `${t} was stopped`;
    case "limit":
      return `${t} hit the ${typeof r.limit === "string" ? r.limit : "turns"} limit`;
    case "denied":
      return `${t} was denied`;
  }
}

/**
 * The end notice of background inline run `id` (call `toolUseId`): Claude Code's <task-notification> with `<task-type>inline_task</task-type>`
 * and the run's result JSON. At most 20,000 chars: above that `filesChanged` keeps its first 50 entries, then the text keeps its tail.
 */
export function inlineNoticeText(o: { id: string; toolUseId: string; title: string; result: Result }): string {
  const status = STATUS[String(o.result.status)] ?? "failed";
  const head = `<task-notification>\n<task-id>${o.id}</task-id>\n<tool-use-id>${o.toolUseId}</tool-use-id>\n<task-type>inline_task</task-type>\n<status>${status}</status>\n<summary>${summary(o.title, o.result, status, o.result.orphan === true)}</summary>\n<result>`;
  const tail = "</result>\n</task-notification>";
  const make = (r: Result) => `${head}${JSON.stringify(r)}${tail}`;
  let r = o.result;
  let text = make(r);
  const files = Array.isArray(r.filesChanged) ? (r.filesChanged as string[]) : [];
  if (text.length > INLINE_NOTICE_MAX && files.length > FILES_KEPT) text = make((r = { ...r, filesChanged: [...files.slice(0, FILES_KEPT), `… ${files.length - FILES_KEPT} more`] }));
  // A long error or denied list: cut to their first part.
  if (text.length > INLINE_NOTICE_MAX) {
    const short = (v: unknown) => (typeof v === "string" && v.length > 2_000 ? `${v.slice(0, 1_999)}…` : v);
    r = { ...r, ...(typeof r.error === "string" && { error: short(r.error) }), ...(Array.isArray(r.denied) && { denied: (r.denied as unknown[]).slice(0, 20).map(short) }) };
    text = make(r);
  }
  if (text.length > INLINE_NOTICE_MAX && typeof r.text === "string") {
    const over = text.length - INLINE_NOTICE_MAX;
    // JSON escaping can make a char longer: cut a little more than the excess, in steps, until it fits.
    for (let cut = over; text.length > INLINE_NOTICE_MAX && cut <= (r.text as string).length + over; cut += Math.max(64, over)) text = make({ ...r, text: (r.text as string).slice(cut), truncated: true });
  }
  return text;
}

export type InlineNotice = { taskId: string; toolUseId: string; status: InlineNoticeStatus; summary: string; result?: Record<string, unknown> };

/** An inline task's end notice (`<task-type>inline_task</task-type>`); undefined for any other text. The header is read before `<result>`, which may quote any tag. */
export function inlineNotice(text: string): InlineNotice | undefined {
  if (!text.startsWith("<task-notification>")) return undefined;
  const at = text.indexOf("<result>");
  const head = at < 0 ? text : text.slice(0, at);
  const tag = (name: string) => new RegExp(`<${name}>(.*?)</${name}>`).exec(head)?.[1];
  if (tag("task-type") !== "inline_task") return undefined;
  const taskId = tag("task-id") ?? "";
  const toolUseId = tag("tool-use-id") ?? taskId;
  const status = (Object.values(STATUS) as string[]).includes(tag("status") ?? "") ? (tag("status") as InlineNoticeStatus) : "failed";
  let result: Record<string, unknown> | undefined;
  const end = text.lastIndexOf("</result>");
  if (at >= 0 && end > at) {
    try {
      const v = JSON.parse(text.slice(at + 8, end));
      if (v && typeof v === "object" && !Array.isArray(v)) result = v;
    } catch {
      // not JSON: the card keeps the status only
    }
  }
  return { taskId, toolUseId, status, summary: tag("summary") ?? "", ...(result && { result }) };
}

/** Whether a tool result output is a background placeholder (status running, background true). */
export function isInlinePlaceholder(output: unknown): boolean {
  if (typeof output !== "string" || !output.startsWith("{")) return false;
  try {
    const v = JSON.parse(output) as { status?: unknown; background?: unknown };
    return v.status === "running" && v.background === true;
  } catch {
    return false;
  }
}

/** The task id and title of a background placeholder output (OpenCode matches the call to its run by the id); undefined for any other output. */
export function inlinePlaceholderOf(output: unknown): { id: string; title: string } | undefined {
  if (!isInlinePlaceholder(output)) return undefined;
  const v = JSON.parse(output as string) as { id?: unknown; title?: unknown };
  return typeof v.id === "string" && v.id ? { id: v.id, title: typeof v.title === "string" ? v.title : "" } : undefined;
}
