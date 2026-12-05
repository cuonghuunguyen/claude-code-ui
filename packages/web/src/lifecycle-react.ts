import { useEffect, useRef, useState } from "react";
import { HOLD_MS, type Phase } from "./lifecycle.ts";

/** True for HOLD_MS after `stamp` changes to a non-zero value; a new stamp restarts the hold. Already true on the first render when the stamp is set. */
export function useHold(stamp: number, ms = HOLD_MS): boolean {
  const [on, setOn] = useState(stamp > 0);
  useEffect(() => {
    if (!stamp) return setOn(false);
    setOn(true);
    const t = setTimeout(() => setOn(false), ms);
    return () => clearTimeout(t);
  }, [stamp, ms]);
  return on;
}

/** True for HOLD_MS after the shown session went thinking -> idle; cleared when it runs again. A change of the shown session is not a finish. */
export function useJustFinished(sessionId: string | undefined, phase: Phase): boolean {
  const prev = useRef({ sessionId, phase });
  const [done, setDone] = useState<{ id?: string; n: number }>({ n: 0 });
  useEffect(() => {
    const p = prev.current;
    prev.current = { sessionId, phase };
    if (p.sessionId !== sessionId) setDone((d) => (d.id === undefined ? d : { n: d.n }));
    if (p.sessionId === sessionId && p.phase === "thinking" && phase === "idle") setDone((d) => ({ id: sessionId, n: d.n + 1 }));
  }, [sessionId, phase]);
  return useHold(done.n) && done.id === sessionId && phase === "idle";
}

const ATTRS = ["data-phase", "data-motion", "data-page-hidden"];

/** `<html>`: data-phase of the shown session, data-motion on|off from prefers-reduced-motion (live), data-page-hidden while the tab is hidden. */
export function useRootLifecycle(phase: Phase) {
  useEffect(() => document.documentElement.setAttribute("data-phase", phase), [phase]);
  useEffect(() => {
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
  }, []);
}
