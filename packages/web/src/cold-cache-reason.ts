// The "Not compacted: <reason>" toast of a cold-cache prompt (docs/spec.md "Quick compact" › "Cold cache"): the daemon's English refusal reason → an i18n key.
// Sources of the strings: daemon cold-cache.ts coldOffer, claude-engine.ts / opencode-engine.ts compactBlock + compactInPlace, claude-catalogue.ts / opencode-catalogue.ts quickCompact,
// quick-compact-opencode-db.ts Moved, area-sessions.ts coldBase/compactThenSend. A reason not listed (a failure message) stays as written.
import type { QuickCompactToast } from "./quick-compact-outcome.ts";

export const COLD_REASON_KEYS: Record<string, string> = {
  "Turn running": "app.quickCompact.turnRunning",
  "Background task running": "app.quickCompact.taskRunning",
  "Quick compact running": "app.coldCache.reason.compacting",
  "Queued input": "app.coldCache.reason.queued",
  "Open in a terminal CLI": "app.coldCache.reason.terminal",
  "Open in another Claude Code process": "app.coldCache.reason.otherProcess",
  "Claude Code did not stop in time; try again": "app.coldCache.reason.cliSlow",
  "An undo is pending in this session: send a message or redo first": "app.coldCache.reason.undo",
  "An undo is pending in this session": "app.coldCache.reason.undo",
  "OpenCode is compacting this session": "app.coldCache.reason.openCodeCompacting",
  "A message arrived while the digest was built": "app.coldCache.reason.messageArrived",
  "Quick compact needs a reply in this session first": "app.coldCache.reason.empty",
  "Quick compact needs a message in this session first": "app.coldCache.reason.empty",
  "not in place": "app.coldCache.reason.notInPlace",
  "coordinator with workers": "app.coldCache.reason.coordinator",
  "no context usage": "app.coldCache.reason.noUsage",
  "compact boundary since the last prompt": "app.coldCache.reason.boundary",
  "no engine for the session": "app.coldCache.reason.noEngine",
};
const IN_PLACE = "In place not possible: ";

/** The reason as a key, or undefined: show the text as is. */
export function coldReason(reason: string): QuickCompactToast | undefined {
  if (Object.hasOwn(COLD_REASON_KEYS, reason)) return { key: COLD_REASON_KEYS[reason]! };
  if (reason.startsWith(IN_PLACE)) return { key: "app.coldCache.reason.inPlace", params: { reason: reason.slice(IN_PLACE.length) } };
  return undefined;
}
