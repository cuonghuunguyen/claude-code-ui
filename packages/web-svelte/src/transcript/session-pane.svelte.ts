// Runes of session-pane.svelte (React: effects of SessionPane in App.tsx). Call during component init.
import { untrack } from "svelte";
import type { SearchHit } from "@claude-ui/protocol";
import { isImeKey } from "@web/ime.ts";
import { hitKey, type SessionView, type TimelineItem } from "@web/store.ts";
import { ZONE } from "./session-pane.ts";

// The last pointer press says where the user is when the focus is on the body (a click on timeline text).
let pointerZone: Element | null = null;
if (typeof window !== "undefined") window.addEventListener("pointerdown", (e) => (pointerZone = (e.target as Element | null)?.closest?.(ZONE) ?? null), true);

const smoothBehavior = (): ScrollBehavior => (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "auto");

/** Esc stops the turn, like Claude Code (or, in a subagent view, only that run). The command picker handles its own Esc first (preventDefault), and an open modal dialog owns Esc. */
export function escapeStops(h: { stops: () => boolean; active: () => boolean; aside: () => boolean; docked: () => boolean; sessionId: () => string; onEscape: () => void }) {
  $effect(() => {
    if (!h.stops() || !h.active()) return;
    // An Aside popup's pane answers Esc from inside the popup, a docked pane from inside its dock, an owner pane from outside both: one Esc stops one turn.
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || isImeKey(e) || e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      // A dock tab button counts as inside its docked session.
      // Focus on the body (a click on timeline text): the last pointer press says where the user is.
      const zone = (e.target === document.body ? pointerZone : (e.target as Element | null)?.closest?.(ZONE))?.closest?.(ZONE);
      if (h.aside() ? zone?.hasAttribute("data-aside-popup") : h.docked() ? (zone?.getAttribute("data-docked-session") ?? zone?.getAttribute("data-docked-tab")) === h.sessionId() : !zone) untrack(h.onEscape);
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  });
}

/** Focuses the Back panel of `partId` once it is mounted (the reply is revealed at the top; on a phone it is taller than the view, so the panel itself is brought to the top: scroll-mt clears the sticky prompt bar). */
export function focusPanel(partId: string, tries = 30) {
  const el = [...document.querySelectorAll<HTMLElement>("[data-back-panel]")].find((e) => e.dataset.backPanel === partId);
  if (el) {
    el.focus({ preventScroll: true });
    return el.scrollIntoView({ block: "start", behavior: smoothBehavior() });
  }
  if (tries > 0) requestAnimationFrame(() => focusPanel(partId, tries - 1));
}

/** Scrolls the element of `selector` whose `dataset[name]` is `partId` into view and focuses it (the Back and Discussion buttons' Go). */
export function goTo(attr: "backPanel" | "discussionPanel", partId: string) {
  const el = [...document.querySelectorAll<HTMLElement>(attr === "backPanel" ? "[data-back-panel]" : "[data-discussion-panel]")].find((e) => e.dataset[attr] === partId);
  el?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  el?.focus({ preventScroll: true });
}

type Reveals = {
  view: () => SessionView;
  items: () => TimelineItem[];
  loadingOlder: () => boolean | undefined;
  onLoadOlder: () => ((opts?: { until?: string; user?: boolean }) => void) | undefined;
  revealBack: () => string | undefined;
  onBackRevealed: () => (() => void) | undefined;
  revealRun: () => string | undefined;
  onRunRevealed: () => (() => void) | undefined;
  revealHit: () => { hit: SearchHit; query: string } | undefined;
  onRevealShown: () => (() => void) | undefined;
  /** The timeline scrolls to the item `key` (it can be outside the rendered window). */
  reveal: (key: string) => void;
  openRun: (id: string) => void;
};

/** The three reveals of the session pane: a Back mark (Open), a run card (Background tasks list) and a content search hit (palette Messages). An item in an older page loads that page first, once. */
export function revealEffects(h: Reveals) {
  let triedBack: string | undefined;
  $effect(() => {
    const id = h.revealBack();
    const parts = h.view().parts;
    const loading = h.loadingOlder();
    if (!id) return;
    untrack(() => {
      if (!parts.has(id)) {
        // Not loaded: it may be in an older page; load back to it once. Still missing: the panel shows at the end with "no longer in the session".
        if (loading) return;
        if (h.view().older && triedBack !== id) return (triedBack = id), h.onLoadOlder()?.({ until: id.split(":")[0] });
      } else h.reveal(id);
      h.onBackRevealed()?.();
      focusPanel(id);
    });
  });
  // A run card the Background tasks list asked for: the virtualized timeline scrolls to its item (older pages load first), then the card opens.
  let triedRun: string | undefined;
  $effect(() => {
    const id = h.revealRun();
    const parts = h.view().parts;
    const loading = h.loadingOlder();
    if (!id) return;
    untrack(() => {
      if (!parts.has(id)) {
        if (loading) return;
        if (h.view().older && triedRun !== id) return (triedRun = id), h.onLoadOlder()?.({ until: id.split(":")[0] });
      } else (h.reveal(id), h.openRun(id));
      h.onRunRevealed()?.();
    });
  });
  // Palette Messages: the session may still be loading; the hit is revealed once its message is in the timeline.
  let triedUntil: unknown;
  $effect(() => {
    const r = h.revealHit();
    const items = h.items();
    const loading = h.loadingOlder();
    if (!r) return;
    untrack(() => {
      const key = hitKey(items, r.hit, r.query);
      if (!key) {
        // Not loaded: it may be in an older page. Load back to it once; if it is still not there afterwards, give up.
        if (loading || !h.view().older) return;
        if (triedUntil === r) return h.onRevealShown()?.();
        triedUntil = r;
        return h.onLoadOlder()?.({ until: r.hit.messageId });
      }
      h.reveal(key);
      h.onRevealShown()?.();
    });
  });
}

/** Opens the run card of tool call `id` and brings it to the middle of the view once it is mounted (the virtualized timeline mounts it after a scroll, so this retries for a moment). Copy of `openRun` in run-card.tsx. */
export function openRun(id: string, tries = 40): void {
  const card = [...document.querySelectorAll<HTMLElement>("[data-run-id]")].find((e) => e.dataset.runId === id);
  if (!card) return void (tries > 0 && setTimeout(() => openRun(id, tries - 1), 50));
  // The trigger says whether the card is open (the collapsible's state attribute differs by library version).
  const trigger = card.querySelector<HTMLElement>("button[aria-expanded]");
  if (trigger?.getAttribute("aria-expanded") === "false") trigger.click();
  card.scrollIntoView({ block: "center", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "auto" });
}
