// Excerpt Points painted over a reply with the CSS Custom Highlight API (docs/spec.md "Discussion mode"): no DOM change, so a markdown re-render only needs the ranges resolved again.
// Browsers without `CSS.highlights` paint nothing; the Discussion panel is the way to every Point.
import { useSyncExternalStore } from "react";
import type { DiscussionPoint } from "@claude-ui/protocol";

export const highlightsSupported = () => typeof CSS !== "undefined" && "highlights" in CSS && typeof Highlight === "function";

/** One highlight name per state: the underline differs, never only the colour. */
export const HIGHLIGHT_NAME: Record<DiscussionPoint["status"], string> = { open: "cu-point", failed: "cu-point", summarizing: "cu-point-busy", done: "cu-point-done", skipped: "cu-point-skipped" };
const NAMES = [...new Set(Object.values(HIGHLIGHT_NAME))];

export type Painted = { pointId: string; status: DiscussionPoint["status"]; range: Range };
const registry = new Map<Element, Painted[]>();

function rebuild() {
  if (!highlightsSupported()) return;
  for (const name of NAMES) {
    const ranges = [...registry.values()].flat().filter((p) => HIGHLIGHT_NAME[p.status] === name).map((p) => p.range);
    if (ranges.length) CSS.highlights.set(name, new Highlight(...ranges));
    else CSS.highlights.delete(name);
  }
}
/** Replaces the ranges painted for `el` (one reply). */
export function paint(el: Element, painted: Painted[]) {
  if (painted.length) registry.set(el, painted);
  else registry.delete(el);
  rebuild();
}
export function clear(el: Element) {
  if (registry.delete(el)) rebuild();
}

/** The painted Point under the viewport point (x, y), the last one when ranges overlap. */
export function pointAt(painted: readonly Painted[], x: number, y: number): Painted | undefined {
  return [...painted].reverse().find((p) => [...p.range.getClientRects()].some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom));
}

// Points whose excerpt is not in the reply any more: the panel says so.
let missing: ReadonlySet<string> = new Set();
const subs = new Set<() => void>();
/** `ids`: Points of one reply whose excerpt is gone; `all`: every Point of that reply (the rest of them are found again). */
export function setMissing(ids: string[], all: string[]) {
  const next = new Set([...missing].filter((id) => !all.includes(id)));
  ids.forEach((id) => next.add(id));
  if (next.size === missing.size && [...next].every((id) => missing.has(id))) return;
  missing = next;
  subs.forEach((f) => f());
}
export const useMissing = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => missing);
