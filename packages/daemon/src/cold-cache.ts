// Quick compact before a prompt to a cold session (docs/spec.md "Quick compact" › "Cold cache"): the decision as a pure table.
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
  }
  // The digest is at most the cap; a context already under it cannot grow.
  return { tokens: f.usage.totalTokens, cap: Math.min(f.usage.totalTokens, capOf(f.window)) };
}

const DEFAULT_WINDOW = 200_000;

/** The facts that need no Engine call; `canInPlace` = the session's `quickCompactInPlace` capability. */
export type ColdBase = Omit<ColdFacts, "inPlace" | "lifetimeMs" | "window"> & { canInPlace: boolean };
export type ColdEngine = { lifetimeMs: number; window: number } | undefined;

/**
 * coldOffer with the cheap checks first: a pass with the shortest known lifetime (API_KEY_CACHE_MS; a session warm under it is warm under any longer one) and no Engine call.
 * The Engine's lookup (OpenCode 1: provider list + context limit over HTTP) runs only when that pass offers. An Engine with a shorter lifetime than the shortest known one would be missed.
 */
export async function coldDecide(base: ColdBase, engine: () => Promise<ColdEngine>, now: number, force = false, lifetime = lifetimeOverride()): Promise<ColdOffer | { no: string }> {
  const { canInPlace, ...rest } = base;
  const pre = coldOffer({ ...rest, inPlace: canInPlace, lifetimeMs: lifetime ?? API_KEY_CACHE_MS, window: DEFAULT_WINDOW }, now, force);
  if ("no" in pre) return pre;
  const e = await engine().catch(() => undefined);
  return coldOffer({ ...rest, inPlace: canInPlace && !!e, lifetimeMs: lifetime ?? e?.lifetimeMs, window: e?.window ?? DEFAULT_WINDOW }, now, force);
}

/**
 * Commands that compact, clear or run without the model reading the context: a Quick compact before them is wasted work
 * (`/compact` would summarise the digest, `/clear` drops it). Custom and skill commands are not here: they expand into a prompt.
 */
const NO_CONTEXT_COMMANDS = new Set(["compact", "summarize", "clear", "reset", "new", "undo", "redo", "model", "cost", "context", "usage", "status", "help"]);

/** The prompt is one of `NO_CONTEXT_COMMANDS` (with or without arguments): the cold-cache check is skipped. */
export const skipsColdCheck = (text: string) => NO_CONTEXT_COMMANDS.has(/^\/([\w-]+)(?:\s|$)/.exec(text.trim())?.[1] ?? "");

/** Test-only: `CLAUDE_UI_CACHE_LIFETIME_MS` replaces the lifetime of every account. */
export const lifetimeOverride = () => Number(process.env.CLAUDE_UI_CACHE_LIFETIME_MS) || undefined;
export const SUBSCRIPTION_CACHE_MS = 3_600_000;
export const API_KEY_CACHE_MS = 300_000;
