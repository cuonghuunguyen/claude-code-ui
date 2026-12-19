// Placement of the Assistant bubble (docs/spec.md "Assistant: bubble"): measured against the prompt boxes it could cover. Lazy: the entry chunk keeps only the button.
import { bubbleBottom } from "@web/assistant-bubble.ts";

const PROMPT = '[data-testid="prompt-box"]';
/** Restored Aside overlays (not the bubble's own) float over the corner too. */
const ASIDE = "[data-aside-overlay]:not([data-assistant-overlay])";
const touchesPrompt = (n: Node) => n instanceof Element && (n.matches(PROMPT) || n.querySelector(PROMPT) !== null);

/** Reports the bubble's bottom offset on resize, when a prompt box resizes and when a prompt box is added or removed (never for other DOM changes, e.g. streamed text); one measure per animation frame. */
export function startLift(onBottom: (bottom: number) => void): { rescan: () => void; stop: () => void } {
  let frame = 0;
  let last = -1;
  const measure = () => {
    frame = 0;
    const area = document.querySelector('[data-testid="work-area"]');
    const boxes = [...(area ?? document).querySelectorAll<HTMLElement>(PROMPT), ...document.querySelectorAll<HTMLElement>(ASIDE)].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    const next = bubbleBottom({ w: window.innerWidth, h: window.innerHeight }, boxes);
    if (next !== last) onBottom((last = next));
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(measure);
  };
  const ro = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);
  const observe = () => {
    ro?.disconnect();
    for (const el of document.querySelectorAll(`${PROMPT},${ASIDE}`)) ro?.observe(el);
    schedule();
  };
  // Panes (a split, a lazy pane) come and go inside the work area: only a prompt box among the changed nodes counts.
  const mo = new MutationObserver((list) => {
    if (list.some((m) => [...m.addedNodes, ...m.removedNodes].some(touchesPrompt))) observe();
  });
  const area = document.querySelector('[data-testid="work-area"]');
  if (area) mo.observe(area, { childList: true, subtree: true });
  window.addEventListener("resize", schedule);
  observe();
  return {
    rescan: observe,
    stop() {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule);
      mo.disconnect();
      ro?.disconnect();
    },
  };
}
