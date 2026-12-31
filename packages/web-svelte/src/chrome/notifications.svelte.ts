// Replaces useNotifications (notifications.tsx). The model is notify.ts; this turns live events into cards (with the delays), NotificationStack draws them.
import { untrack } from "svelte";
import type { Event } from "@claude-ui/protocol";
import { addCard, createTracker, dismissSession, reconcile, visibleCards, type Card, type Signal } from "@web/notify.ts";
import { phone } from "@/lib/runes/narrow.svelte";
import { FINISH_DELAY_MS, MAX_CARDS } from "./notifications.ts";
import type { Gate } from "./notifications.types.ts";

/**
 * The cards. `observe(e, live)` takes every event; only live ones can make a card, and only while the gate allows it when the event
 * arrives and (for a finish and a worker's request) when its delay ends. Cards leave through `reconcile` on every change of the views,
 * the list, the shown tab and the switch. Call during component init; `gate` is read when needed.
 */
export function notifications(gate: () => Gate, onCard?: (card: Card) => void) {
  let cards = $state.raw<Card[]>([]);
  const isPhone = phone();
  const max = () => (isPhone.current ? 1 : MAX_CARDS);
  const tracker = createTracker();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  // The most recent card shown per session, to announce a card once and an in-place update of the same kind never.
  const kinds = new Map<string, string>();

  // The Focus page lists the waiting requests (no card for them there), but not a finished turn: that still gets its card.
  const allowed = (sessionId: string, request = true, escalated = false) => {
    const g = gate();
    return g.enabled && g.focused && !(request && g.focusPage) && !g.shown(sessionId) && g.list.some((s) => s.id === sessionId && !s.archived) && (g.workers || escalated || !g.list.some((s) => s.id === sessionId && s.coordinatorId));
  };
  const add = (card: Card) => {
    // A finished or error card that does not fit is dropped by the stack at once: it is never said either.
    const fits = (card.kind !== "finished" && card.kind !== "error") || visibleCards(addCard(cards, card), max()).shown.some((c) => c.sessionId === card.sessionId);
    cards = addCard(cards, card);
    if (!fits) return;
    const key = `${card.kind}:${card.requestId ?? ""}`;
    if (kinds.get(card.sessionId) !== key) onCard?.(card);
    kinds.set(card.sessionId, key);
  };
  const later = (key: string, ms: number, run: () => void) => {
    clearTimeout(timers.get(key));
    timers.set(
      key,
      setTimeout(() => (timers.delete(key), run()), ms),
    );
  };
  const cancel = (key: string) => {
    clearTimeout(timers.get(key));
    timers.delete(key);
  };

  const handle = (s: Signal) => {
    if (s.type === "resume") {
      cancel(`finish:${s.sessionId}`);
      if (cards.some((c) => c.sessionId === s.sessionId && c.stay)) cards = dismissSession(cards, s.sessionId);
      return;
    }
    if (s.type === "request") {
      if (!allowed(s.sessionId, true, s.escalated)) return;
      const show = (tries = 0) => {
        const part = gate().views[s.sessionId]?.parts.get(s.requestId);
        // The event is applied to the views by the update that follows it: wait for that update (at most 1 s).
        if (!part && tries < 20 && allowed(s.sessionId, true, s.escalated)) return later(`req:${s.requestId}`, 50, () => show(tries + 1));
        if (!allowed(s.sessionId, true, s.escalated) || !part || (part.type !== "permission_request" && part.type !== "question") || part.settled) return;
        add({ sessionId: s.sessionId, kind: s.kind, requestId: s.requestId, since: part.at ?? Date.now() });
      };
      // A worker's request is escalated: it waits for the user, so no delay. The part arrives with this update; the view may not hold it yet when the event is handled.
      cancel(`req:${s.requestId}`);
      later(`req:${s.requestId}`, 0, () => show());
      return;
    }
    // finish: the turn ended; it counts if the session is still idle (or in error) with nothing waiting after the delay.
    later(`finish:${s.sessionId}`, FINISH_DELAY_MS, () => {
      const v = gate().views[s.sessionId];
      const done = v && (v.state === "error" ? s.kind === "error" : v.state === "idle" && !v.working && s.kind === "finished");
      const waits = v && [...v.parts.values()].some((p) => (p.type === "permission_request" || p.type === "question") && !p.settled);
      if (!done || waits || !allowed(s.sessionId, false)) return;
      // The usage limit is known only after the idle: a run it stopped failed, one that continues has not ended.
      const continues = v.continueAt !== undefined;
      if (s.run === "silent" && s.kind === "finished" && (!v.limitStop || continues)) return;
      add({ sessionId: s.sessionId, kind: s.kind, text: s.text, since: Date.now(), ...(s.run === "notify" && !continues && { stay: true as const }) });
    });
  };

  // Cards that no longer apply leave.
  $effect(() => {
    const g = gate();
    const current = cards;
    const next = reconcile(current, { views: g.views, list: g.list, shown: g.shown, focusPage: g.focusPage, enabled: g.enabled });
    untrack(() => {
      if (next !== cards) cards = next;
      const ids = new Set(current.map((c) => c.sessionId));
      for (const id of [...kinds.keys()]) if (!ids.has(id)) kinds.delete(id);
    });
  });
  $effect(() => () => timers.forEach(clearTimeout));

  return {
    get cards() {
      return cards;
    },
    observe(e: Event, live: boolean) {
      const known = gate().views[e.sessionId]?.state;
      for (const s of tracker.observe(e, live, known)) handle(s);
    },
    dismiss(sessionId: string) {
      cards = dismissSession(cards, sessionId);
    },
  };
}
