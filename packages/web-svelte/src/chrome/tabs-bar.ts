// Pure constants and helpers of tabs-bar.tsx for the Svelte port (React keeps its own copies there).
import type { TabInfo } from "@web/tab-status.ts";
import { ENGINE_NAME } from "@web/engine-name.ts";

export { CHIP_HOVER_DELAY_MS, CHIP_POPUP, STATUS_LABEL, TAB_DRAG_TYPE, draggedTab, setDraggedTab, status } from "@web/tab-status.ts";
export type { TabInfo, TabStatus } from "@web/tab-status.ts";
export { ITEM, POPUP } from "@web/session-action.ts";

/** No tab is pinned. */
export const NO_PINS: ReadonlySet<string> = new Set();
export const GROUP_DRAG_TYPE = "application/x-claude-ui-tab-group";

/** The look of an icon button; `aria-disabled` keeps it focusable and its tooltip readable. */
export const ICON_BUTTON =
  "grid size-7 shrink-0 cursor-pointer place-items-center max-md:size-11 pointer-coarse:size-11 rounded-md text-faint outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-secondary aria-pressed:text-foreground aria-pressed:shadow-[inset_0_-2px_0_var(--foreground)] aria-expanded:bg-secondary aria-expanded:text-foreground aria-expanded:shadow-[inset_0_-2px_0_var(--foreground)] [&_svg]:size-4 aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-transparent aria-disabled:hover:text-faint";

/** Quiet pressed state of the aria-pressed toggles (sidebar, titlebar terminal, side panel header terminal; not the aria-expanded side panel toggle): no fill, no shadow, faint icon; hover shows the accent. */
export const QUIET_PRESSED = "aria-pressed:bg-transparent aria-pressed:text-faint aria-pressed:shadow-none aria-pressed:hover:bg-accent aria-pressed:hover:text-foreground";

// Classes of toolbar.tsx (composer area, not importable): the phone switcher button and its rows.
const FOCUS = "outline-none focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-info";
export const GHOST = `h-7! cursor-pointer gap-1.5 rounded-md border-0 bg-transparent px-[11px] text-muted-foreground text-sm font-normal tracking-[-0.04px] hover:bg-accent hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground pointer-coarse:h-11! dark:bg-transparent ${FOCUS}`;
export const ROW = "min-h-7 cursor-pointer gap-2 rounded-sm py-1 pr-8 pl-3 font-normal pointer-coarse:min-h-11 data-[selected]:font-medium";

/** The accessible name parts a Side badge replaces the icon for: the Side and the Engine (the badge itself is no text for a tab's name). */
export const sideNote = (t: TabInfo, side?: string) => (t.groupSides && !t.kind ? [side, t.engine && ENGINE_NAME[t.engine]].filter(Boolean) : []);

const SWIPE_CLICK_MS = 400;
/** The time of the last swipe on the switcher: the click that follows it must not select a row (the select commits a selection on click). */
export type Swiped = { at: number };
export const justSwiped = (s: Swiped) => performance.now() - s.at < SWIPE_CLICK_MS;

/** A touch screen is the main input: a long press must open the context menu, not start a native drag (Chrome on Android drags a draggable element instead). Reorder there: Move left / right in the menu. */
export const touchPrimaryNow = () => !!window.matchMedia?.("(pointer: coarse)").matches;
export const reducedMotion = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const COMPAT_MOUSE_MS = 700;
/** From the next pointerup on, the compat mouse events of that release (mousedown, mouseup, click) outside the cleanup menu are stopped for COMPAT_MOUSE_MS; returns the disposer. */
export function keepMenuOpenAfterRelease(): () => void {
  const types = ["mousedown", "mouseup", "click"] as const;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const swallow = (e: Event) => {
    if (!(e.target as Element | null)?.closest?.('[data-testid="tab-cleanup-menu"]')) e.stopImmediatePropagation();
  };
  const dispose = () => {
    clearTimeout(timer);
    window.removeEventListener("pointerup", arm, true);
    for (const t of types) window.removeEventListener(t, swallow, true);
  };
  function arm() {
    window.removeEventListener("pointerup", arm, true);
    for (const t of types) window.addEventListener(t, swallow, true);
    timer = setTimeout(dispose, COMPAT_MOUSE_MS);
  }
  window.addEventListener("pointerup", arm, true);
  return dispose;
}
