// Replaces useHold, useJustFinished, useRootLifecycle (lifecycle-react.ts). Call during component init.
import { untrack } from "svelte";
import { HOLD_MS, type Phase } from "@web/lifecycle.ts";

/** True for `ms` after `stamp` changes to a non-zero value; a new stamp restarts the hold. Already true at once when the stamp is set. */
export function hold(stamp: () => number, ms: () => number = () => HOLD_MS): { readonly current: boolean } {
  let on = $state(stamp() > 0);
  $effect(() => {
    const s = stamp();
    const m = ms();
    if (!s) return void (on = false);
    on = true;
    const t = setTimeout(() => (on = false), m);
    return () => clearTimeout(t);
  });
  return {
    get current() {
      return on;
    },
  };
}

/** True for HOLD_MS after the shown session went thinking -> idle; cleared when it runs again. A change of the shown session is not a finish. */
export function justFinished(sessionId: () => string | undefined, phase: () => Phase): { readonly current: boolean } {
  let prev = { sessionId: sessionId(), phase: phase() };
  let done = $state<{ id?: string; n: number }>({ n: 0 });
  $effect(() => {
    const sid = sessionId();
    const ph = phase();
    const p = prev;
    prev = { sessionId: sid, phase: ph };
    untrack(() => {
      if (p.sessionId !== sid && done.id !== undefined) done = { n: done.n };
      if (p.sessionId === sid && p.phase === "thinking" && ph === "idle") done = { id: sid, n: done.n + 1 };
    });
  });
  const held = hold(() => done.n);
  return {
    get current() {
      return held.current && done.id === sessionId() && phase() === "idle";
    },
  };
}

const ATTRS = ["data-phase", "data-motion", "data-page-hidden"];

/** `<html>`: data-phase of the shown session, data-motion on|off from prefers-reduced-motion (live), data-page-hidden while the tab is hidden. */
export function rootLifecycle(phase: () => Phase) {
  $effect(() => document.documentElement.setAttribute("data-phase", phase()));
  $effect(() => {
    const html = document.documentElement;
    const mql = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : undefined;
    const motion = () => html.setAttribute("data-motion", mql?.matches ? "off" : "on");
    const hidden = () => html.toggleAttribute("data-page-hidden", document.visibilityState === "hidden");
    motion();
    hidden();
    mql?.addEventListener("change", motion);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      mql?.removeEventListener("change", motion);
      document.removeEventListener("visibilitychange", hidden);
      for (const a of ATTRS) html.removeAttribute(a);
    };
  });
}
