import { t as tr } from "./i18n.ts";
import { tokens } from "./status-totals.ts";
import { inlineTokens, type InlineTokens } from "./tools.ts";

/** `model · 3/10 turns · 2.0k tokens`, what is known. */
export function runMeta({ model, turns, usage, elapsed }: { model?: string; turns?: { used: number; max?: number }; usage?: InlineTokens; elapsed?: string }): string {
  return [
    model,
    turns && (turns.max ? tr("session.run.turnsOf", { used: turns.used, max: turns.max }) : tr("session.run.turns", { count: turns.used })),
    usage && tr("session.run.tokens", { count: tokens(inlineTokens(usage)) }),
    elapsed,
  ]
    .filter(Boolean)
    .join(" · ");
}
