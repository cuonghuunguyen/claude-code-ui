// Assistant bubble (docs/spec.md "Assistant: bubble"): target, badge, placement, per-browser prefs.
import type { SessionListItem } from "@claude-ui/protocol";
import { ASIDE_MIN, clampRect, type Rect } from "./aside.ts";
import type { Waiting } from "./focus.ts";

export type BubblePrefs = { hidden?: boolean; target?: string; rect?: Rect };
export const BUBBLE_KEY = "claude-ui.assistant-bubble";
export const BUBBLE_EVENT = "assistant-bubble-change";
export const BUBBLE = { size: 44, inset: 16, gap: 8 } as const;

/** Stored prefs; unreadable storage or a bad field yields an empty value for that field. */
export function loadBubblePrefs(): BubblePrefs {
  try {
    const v = JSON.parse(localStorage.getItem(BUBBLE_KEY) ?? "{}") as { hidden?: unknown; target?: unknown; rect?: Record<string, unknown> } | null;
    const { x, y, w, h } = v?.rect ?? {};
    return {
      ...(v?.hidden === true && { hidden: true }),
      ...(typeof v?.target === "string" && v.target && { target: v.target }),
      ...([x, y, w, h].every(Number.isFinite) && { rect: { x, y, w, h } as Rect }),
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

/** The Assistant session the bubble shows: the stored one while listed and not archived, else the newest not archived one that no schedule started. */
export function pickTarget(list: SessionListItem[], stored?: string): string | undefined {
  const open = list.filter((s) => s.assistant && !s.archived);
  return (open.find((s) => s.id === stored) ?? open.filter((s) => !s.scheduledTaskId).sort((a, b) => b.lastActivity - a.lastActivity)[0])?.id;
}

/** Requests of sessions an Assistant watches (not archived) plus Assistant sessions with unread output; a scheduled run is not in the bubble, so it does not count. */
export function bubbleBadge(list: SessionListItem[], waiting: Waiting[], unread: ReadonlySet<string>): number {
  const watched = new Set(list.filter((s) => s.watchedBy && !s.archived).map((s) => s.id));
  return waiting.filter((w) => watched.has(w.sessionId)).length + list.filter((s) => s.assistant && !s.scheduledTaskId && !s.archived && unread.has(s.id)).length;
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

/** `r` moved and shrunk to lie wholly inside the viewport (a rect stored on a bigger screen), never below ASIDE_MIN. */
export function fitRect(r: Rect, viewport: { w: number; h: number }): Rect {
  const w = Math.min(Math.max(r.w, ASIDE_MIN.w), viewport.w);
  const h = Math.min(Math.max(r.h, ASIDE_MIN.h), viewport.h);
  return { w, h, x: Math.min(Math.max(r.x, 0), viewport.w - w), y: Math.min(Math.max(r.y, 0), viewport.h - h) };
}
