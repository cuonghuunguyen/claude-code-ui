// The switcher button takes a vertical swipe: finger up = next tab, down = previous, one step per gesture, no wrap (the end rubber-bands).
// Horizontal does nothing and a tap opens the list (the select opens on the tap's mousedown). A touch that starts in the top 16px of the page is left to the system.
// The browser's own scroll is stopped by `touch-action: none` on the button plus a non-passive touchmove here; never on touchstart, which would kill the tap.
import { flushSync } from "svelte";
import { ROW_SWIPE, enterFrom, swipe, type SwipeConfig, type SwipeState } from "@web/swipe.ts";
import { stepNoWrap } from "@web/tabs.ts";
import { reducedMotion, type Swiped } from "./tabs-bar";

const TRIGGER_EDGE = 16;
const TRIGGER_BOUNCE = 12;
/** Movement (px) from which a touch in the system edge counts as a drag, not a tap. */
const EDGE_DRAG = 10;

export function createTriggerSwipe(o: { order: () => string[]; activeId: () => string | undefined; onSelect: (id: string) => void; swiped: Swiped }) {
  // The title is moved through its style, not state: every pointermove would re-render the bar, and the settle would need a second render on a timer.
  let title: HTMLElement | null = null;
  let shown = 0;
  const place = (y: number, animate: boolean) => {
    const el = title;
    if (!el) return;
    shown = y;
    el.style.transition = animate && !reducedMotion() ? "transform 200ms ease-out" : "none";
    el.style.transform = y ? `translateY(${y}px)` : "";
  };
  let state: SwipeState = { phase: "idle" };
  let cfg: SwipeConfig = { ...ROW_SWIPE, axis: "y", allow: "both", commitFraction: 0.5, commitMin: 24, flickVelocity: 0.4, flickMin: 12, rubberLimit: TRIGGER_BOUNCE };
  let height = 0;
  let edge = false;
  let pointer = -1;
  let edgeStart: { id: number; x: number; y: number } | undefined;
  /** The touch listeners of the button; returns the disposer. */
  const attach = (el: HTMLElement) => {
    const start = (e: TouchEvent) => void (edge = (e.touches[0]?.clientY ?? Infinity) < TRIGGER_EDGE);
    const move = (e: TouchEvent) => e.cancelable && !edge && e.preventDefault();
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    return () => (el.removeEventListener("touchstart", start), el.removeEventListener("touchmove", move));
  };
  const feed = (e: PointerEvent, type: "down" | "move" | "up") => {
    const before = state;
    const next = swipe(before, { type, p: { x: e.clientX, y: e.clientY, t: performance.now() } }, cfg, height);
    state = next;
    // A horizontal lock does nothing, but the touch may still end as a tap whose mousedown would open the list.
    if (next.phase === "ignored") o.swiped.at = performance.now();
    if (next.phase === "dragging") {
      o.swiped.at = performance.now();
      if (before.phase !== "dragging") (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      // The title follows the finger up to one button height (a blocked end is already rubber-banded within TRIGGER_BOUNCE).
      place(Math.max(-height, Math.min(height, next.offset)), false);
    } else if (next.phase === "committed" || next.phase === "settling") {
      o.swiped.at = performance.now();
      const to = next.phase === "committed" ? stepNoWrap(o.order(), o.activeId(), next.dir < 0 ? 1 : -1) : undefined;
      if (to && next.phase === "committed") {
        // One transition: the new title (rendered by the flush below, before the next paint) enters from the finger's far side.
        place(enterFrom(shown, next.dir, height), false);
        void title?.offsetHeight;
        o.onSelect(to);
        flushSync();
      }
      place(0, true);
    }
  };
  const props = {
    onpointerdown: (e: PointerEvent) => {
      if (e.pointerType === "mouse" || !e.isPrimary) return;
      if (e.clientY < TRIGGER_EDGE) return void ((state = { phase: "idle" }), (edgeStart = { id: e.pointerId, x: e.clientX, y: e.clientY }));
      edgeStart = undefined;
      pointer = e.pointerId;
      const order = o.order();
      const active = o.activeId();
      const i = active === undefined ? -1 : order.indexOf(active);
      // Up (negative offset) goes to the next tab, down to the previous one.
      const next = i >= 0 && i < order.length - 1;
      const prev = i > 0;
      cfg = { ...cfg, allow: next && prev ? "both" : next ? "negative" : prev ? "positive" : "none" };
      height = (e.currentTarget as HTMLElement).getBoundingClientRect().height;
      feed(e, "down");
    },
    onpointermove: (e: PointerEvent) => {
      // A drag that starts in the system edge is not ours, but it is no tap either: its release must not open the list.
      if (edgeStart && e.pointerId === edgeStart.id && Math.hypot(e.clientX - edgeStart.x, e.clientY - edgeStart.y) >= EDGE_DRAG) o.swiped.at = performance.now();
      if (e.pointerId === pointer && state.phase !== "idle") feed(e, "move");
    },
    onpointerup: (e: PointerEvent) => {
      if (e.pointerId !== pointer || state.phase === "idle") return;
      feed(e, "up");
      state = { phase: "idle" };
    },
    onpointercancel: (e: PointerEvent) => {
      if (e.pointerId !== pointer || state.phase === "idle") return;
      state = { phase: "idle" };
      place(0, true);
    },
  };
  return { attach, props, setTitle: (el: HTMLElement | null) => void (title = el) };
}
