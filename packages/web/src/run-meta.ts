// Pure parts of run-card.tsx (shared with the Svelte port): the run's meta line and opening a run card.
import { tokens } from "./status-totals.ts";
import { inlineTokens, type InlineTokens } from "./tools.ts";
import { t as tr } from "./i18n.ts";

export type RunMetaInput = { model?: string; turns?: { used: number; max?: number }; usage?: InlineTokens; elapsed?: string };

/** `model · 3/10 turns · 2.0k tokens`, what is known. */
export function runMeta({ model, turns, usage, elapsed }: RunMetaInput): string {
  return [
    model,
    turns && (turns.max ? tr("session.run.turnsOf", { used: turns.used, max: turns.max }) : tr("session.run.turns", { count: turns.used })),
    usage && tr("session.run.tokens", { count: tokens(inlineTokens(usage)) }),
    elapsed,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Opens the run card of tool call `id` and brings it to the middle of the view once it is mounted (the virtualized timeline mounts it after a scroll, so this retries for a moment). */
export function openRun(id: string, tries = 40): void {
  const card = [...document.querySelectorAll<HTMLElement>("[data-run-id]")].find((e) => e.dataset.runId === id);
  if (!card) return void (tries > 0 && setTimeout(() => openRun(id, tries - 1), 50));
  // The trigger says whether the card is open (the collapsible's state attribute differs by library version).
  const trigger = card.querySelector<HTMLElement>("button[aria-expanded]");
  if (trigger?.getAttribute("aria-expanded") === "false") trigger.click();
  card.scrollIntoView({ block: "center", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "auto" });
}
