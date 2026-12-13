// What the web app shows after a quick compact (docs/spec.md "Quick compact"): tab layout and toast, from the daemon's reply.
import type { QuickCompactResult } from "@claude-ui/protocol";

/**
 * `inPlace`: same session, nothing to open. `replace`: the new session takes the source tab's place (source archived).
 * `beside`: new session opens, the source tab goes into a split beside it (a background task still reports there). `open`: new session opens, the source tab stays.
 */
export type QuickCompactLayout = "inPlace" | "replace" | "beside" | "open";
export type QuickCompactToast = { key: string; params?: Record<string, string | number> };

/** `toast`: sentences shown joined by a space, in order. */
export function quickCompactOutcome(r: Pick<QuickCompactResult, "session" | "tokens" | "fallback" | "source">, sourceId: string): { layout: QuickCompactLayout; toast: QuickCompactToast[] } {
  if (r.session.id === sourceId) return { layout: "inPlace", toast: [{ key: "app.quickCompact.done", params: { n: r.tokens } }] };
  const reason: QuickCompactToast[] = r.fallback ? [{ key: "app.quickCompact.fallback", params: { reason: r.fallback } }] : [];
  if (r.source === "archived") return { layout: "replace", toast: [...reason, { key: "app.quickCompact.archived" }] };
  if (r.source === "waiting") return { layout: "beside", toast: [...reason, { key: "app.quickCompact.waiting" }] };
  // The archive failed: the source stays listed, its tab stays.
  return { layout: "open", toast: [...reason, { key: "app.quickCompact.newSession" }] };
}
