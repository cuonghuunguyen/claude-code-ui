// Lifecycle attributes for addon themes (docs/site/features/addon-parts.md "Lifecycle", docs/spec.md "Addon themes and CSS"):
// data-phase, data-just-finished, data-focus-opened, <html data-motion>, <html data-page-hidden>. Derived on the client from the session view, so engine-neutral.
import type { SessionView } from "./store.ts";

export type Phase = "thinking" | "waiting" | "idle";

/** How long `data-just-finished` and `data-focus-opened` stay: a CSS animation stops when its selector stops matching, so one frame is too short. */
export const HOLD_MS = 1200;

/** `running` (the OpenCode retry row included) is thinking, `needs_input` (permission or question) is waiting, everything else idle. */
export const phaseOf = (view?: Pick<SessionView, "state">): Phase => (view?.state === "running" ? "thinking" : view?.state === "needs_input" ? "waiting" : "idle");
