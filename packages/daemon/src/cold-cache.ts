// Quick compact before a prompt to a cold session (docs/spec.md "Quick compact" › "Cold cache"): the decision as a pure table.
import { QUICK_COMPACT_OFFER_PERCENT } from "@claude-ui/protocol";
import { capOf } from "./quick-compact.ts";

/** Everything the decision reads, gathered by the daemon from one session. */
export type ColdFacts = {
  /** The Engine writes the digest into the session itself (`quickCompactInPlace`). */
  inPlace: boolean;
  /** Why the session cannot be compacted now (`compactBlock`, a queue item, a shell command, a CLI turn, an auto continue); undefined when it can. */
  block?: string;
  /** When the last turn ended (ms); undefined = unknown. */
  idleSince?: number;
  /** The prompt cache lifetime of the session's account (ms); undefined = the Engine or provider has none we know. */
  lifetimeMs?: number;
  /** Latest context usage; undefined before the first one. */
  usage?: { totalTokens: number; maxTokens: number; percentage: number };
  /** The window the Engine's quick compact builds its digest for. */
  window: number;
  /** A compact boundary (native or quick) exists since the last user prompt. */
  boundary: boolean;
  /** An orchestration coordinator with live workers (keep-warm covers it). */
  coordinator: boolean;
};

export type ColdOffer = { tokens: number; cap: number };

/** `force`: the user picked Compact and send, so the cold time and the usage are not checked again. */
export function coldOffer(f: ColdFacts, now: number, force = false): ColdOffer | { no: string } {
  if (!f.inPlace) return { no: "not in place" };
  if (f.block) return { no: f.block };
  if (f.coordinator) return { no: "coordinator with workers" };
  if (!f.usage) return { no: "no context usage" };
  if (f.boundary) return { no: "compact boundary since the last prompt" };
  if (!force) {
    if (f.lifetimeMs === undefined) return { no: "no cache lifetime" };
    if (f.idleSince === undefined) return { no: "idle time unknown" };
    if (now - f.idleSince <= f.lifetimeMs) return { no: "cache warm" };
    if (f.usage.percentage <= coldPercent()) return { no: "context small" };
  }
  // The digest is at most the cap; a context already under it cannot grow.
  return { tokens: f.usage.totalTokens, cap: Math.min(f.usage.totalTokens, capOf(f.window)) };
}

/** Test-only: `CLAUDE_UI_COLD_COMPACT_PERCENT` replaces the 70 % threshold. */
export const coldPercent = () => Number(process.env.CLAUDE_UI_COLD_COMPACT_PERCENT) || QUICK_COMPACT_OFFER_PERCENT;
/** Test-only: `CLAUDE_UI_CACHE_LIFETIME_MS` replaces the lifetime of every account. */
export const lifetimeOverride = () => Number(process.env.CLAUDE_UI_CACHE_LIFETIME_MS) || undefined;
export const SUBSCRIPTION_CACHE_MS = 3_600_000;
export const API_KEY_CACHE_MS = 300_000;
