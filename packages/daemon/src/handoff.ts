// Continue on another Side (docs/spec.md "Continue on another Side"): pure rules of the handoff turn and the outgoing link.
import type { ContinuedLink } from "@claude-ui/protocol";

/** The headings of a handoff, in this order (the web app warns about a missing one). */
export const HANDOFF_SECTIONS = ["Goal", "Done", "Left", "Decisions", "Open questions", "Files and commands", "How to verify"] as const;

/** The handoff turn's prompt: the tag line (the web app folds it) and the instruction; the daemon builds it, a browser never sends this text. */
export function handoffPrompt(id: string, o: { side: string; branch?: string }): string {
  const side = o.side.replace(/[\r\n"]/g, " ").slice(0, 100);
  return [
    `<claude-ui-handoff id="${id}"/>`,
    `The user moves this work to ${side}${o.branch ? ` (branch ${o.branch.replace(/[\r\n]/g, " ")})` : ""} and starts a new session there with your handoff as its first message. That session has none of this conversation.`,
    "Use your full context. Do not use tools.",
    "Write Markdown with exactly these headings, in this order:",
    ...HANDOFF_SECTIONS.map((h) => `## ${h}`),
    "Name files by repository-relative path. Inline short content of files outside the repository instead of naming their path; uploads may be named by absolute path, they are copied.",
    "Write `None` under a heading with nothing to say.",
  ].join("\n");
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max: number, min = 0): v is string => typeof v === "string" && v.length >= min && v.length <= max && !v.includes("\0");

/** A link as the trust boundary accepts it (session.continued, sessions.json). */
export function linkOk(v: unknown): v is ContinuedLink {
  return isObj(v) && str(v.sessionId, 200, 1) && str(v.side, 100, 1) && str(v.sideLabel, 200) && str(v.cwd, 4096, 1) && (v.title === undefined || str(v.title, 200)) && typeof v.at === "number" && Number.isFinite(v.at) && v.at >= 0;
}
/** Links kept per session. */
export const MAX_LINKS = 20;
export const HANDOFF_ID = /^[0-9a-f]{12}$/;

/** The stored map without malformed entries, at most MAX_LINKS newest. */
export function cleanLinks(v: unknown): Record<string, ContinuedLink> | undefined {
  if (!isObj(v)) return undefined;
  const list = Object.entries(v).filter((e): e is [string, ContinuedLink] => HANDOFF_ID.test(e[0]) && linkOk(e[1]));
  const kept = list.sort((a, b) => b[1].at - a[1].at).slice(0, MAX_LINKS);
  return kept.length ? Object.fromEntries(kept) : undefined;
}
