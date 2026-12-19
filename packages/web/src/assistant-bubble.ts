// Assistant bubble (docs/spec.md "Assistant: bubble"): target, badge, placement, per-browser prefs.
import type { SessionListItem } from "@claude-ui/protocol";
import { clampRect, type Rect } from "./aside.ts";
import type { Waiting } from "./focus.ts";

export type BubblePrefs = { hidden?: boolean; target?: string; rect?: Rect };
export const BUBBLE_KEY = "claude-ui.assistant-bubble";
export const BUBBLE_EVENT = "assistant-bubble-change";
export const BUBBLE = { size: 44, inset: 16, gap: 8 } as const;

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Stored prefs; unreadable storage or a bad field yields an empty value for that field. */
export function loadBubblePrefs(): BubblePrefs {
  try {
    const v = JSON.parse(localStorage.getItem(BUBBLE_KEY) ?? "{}") as Record<string, unknown> | null;
    if (!v || typeof v !== "object") return {};
    const r = v.rect as Record<string, unknown> | undefined;
    return {
      ...(v.hidden === true && { hidden: true }),
      ...(typeof v.target === "string" && v.target && { target: v.target }),
      ...(r && finite(r.x) && finite(r.y) && finite(r.w) && finite(r.h) && { rect: { x: r.x, y: r.y, w: r.w, h: r.h } }),
    };
  } catch {
    return {};
  }
}

export function saveBubblePrefs(p: BubblePrefs): void {
  try {
    localStorage.setItem(BUBBLE_KEY, JSON.stringify(p));
  } catch {
    // Storage blocked: the prefs still apply to this page.
  }
  window.dispatchEvent(new Event(BUBBLE_EVENT));
}

/** The Assistant session the bubble shows: the stored one while listed and not archived, else the newest not archived one. */
export function pickTarget(list: SessionListItem[], stored?: string): string | undefined {
  const open = list.filter((s) => s.assistant && !s.archived);
  if (stored && open.some((s) => s.id === stored)) return stored;
  return open.reduce<SessionListItem | undefined>((best, s) => (!best || s.lastActivity > best.lastActivity ? s : best), undefined)?.id;
}

/** Requests of sessions an Assistant watches (not archived) plus Assistant sessions with unread output. */
export function bubbleBadge(list: SessionListItem[], waiting: Waiting[], unread: ReadonlySet<string>): number {
  const watched = new Set(list.filter((s) => s.watchedBy && !s.archived).map((s) => s.id));
  const requests = waiting.filter((w) => watched.has(w.sessionId)).length;
  return requests + list.filter((s) => s.assistant && !s.archived && unread.has(s.id)).length;
}

export const badgeText = (n: number) => (n > 99 ? "99+" : String(n));

/** Bubble bottom (px from the viewport bottom): BUBBLE.inset, or just above the highest prompt box its box (plus gap) overlaps. */
export function bubbleBottom(viewport: { w: number; h: number }, boxes: { left: number; right: number; top: number; bottom: number }[]): number {
  const { size, inset, gap } = BUBBLE;
  const mine = { left: viewport.w - inset - size - gap, right: viewport.w - inset + gap, top: viewport.h - inset - size - gap, bottom: viewport.h - inset + gap };
  const hit = boxes.filter((b) => b.left < mine.right && b.right > mine.left && b.top < mine.bottom && b.bottom > mine.top);
  if (!hit.length) return inset;
  const lifted = viewport.h - Math.min(...hit.map((b) => b.top)) + gap;
  return Math.max(inset, Math.min(lifted, viewport.h - size - inset));
}

/** Overlay rect anchored above the bubble whose top edge is `bubbleTop` px from the viewport bottom. */
export function overlayRect(viewport: { w: number; h: number }, bubbleTop: number): Rect {
  const w = Math.min(420, viewport.w - 32);
  const h = Math.min(640, viewport.h - bubbleTop - 24);
  return clampRect({ x: viewport.w - w - 16, y: viewport.h - bubbleTop - BUBBLE.gap - h, w, h }, viewport);
}
