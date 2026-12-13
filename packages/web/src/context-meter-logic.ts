// Pure helpers of the context meter (no React); context-meter.tsx and the Svelte port import them.
import type { ContextUsage } from "@claude-ui/protocol";
import { numberFormat } from "./i18n.ts";
import type { Totals } from "./status-totals.ts";

export const compact = { format: (n: number) => numberFormat({ notation: "compact", maximumFractionDigits: 1 }).format(n) };
export const full = { format: (n: number) => numberFormat().format(n) };
export const usd = { format: (n: number) => numberFormat({ style: "currency", currency: "USD" }).format(n) };
export const share = (tokens: number, max: number) => `${((tokens / max) * 100).toFixed(1)}%`;

const COLORS = [1, 2, 3, 4, 5, 6].map((i) => `var(--context-${i})`);
// Per category name (Claude Code /context), so a category keeps its colour when another one is absent (no MCP row).
const SLOTS: Record<string, number> = { Messages: 0, "System prompt": 1, "System tools": 2, "MCP tools": 3, "Memory files": 4, Skills: 5 };
/** Colour of a category: its fixed slot, else one picked from its name; free space and buffer are faint. */
export const colorOf = ({ name, kind }: ContextUsage["categories"][number]) =>
  kind !== "used" ? "var(--faint)" : COLORS[SLOTS[name] ?? [...name].reduce((h, ch) => h + ch.charCodeAt(0), 0) % COLORS.length];

/** A sum that misses some turns' cost is a lower bound: "≥ $0.12". */
export const costText = (t: Totals) => (t.cost === undefined ? "—" : `${t.costPartial ? "≥ " : ""}${usd.format(t.cost)}`);

/** OpenCode ProgressCircle v2: 14px, stroke 1.5, from 12 o'clock. */
export const RING_R = 6.25;
export const RING_C = 2 * Math.PI * RING_R;
export const ringOffset = (percent: number) => RING_C * (1 - Math.min(percent, 100) / 100);
