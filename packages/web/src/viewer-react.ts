import { type Engine } from "@claude-ui/protocol";
import { createContext, useCallback, useRef } from "react";
import type { OpenViewer, ViewerState } from "./viewer.ts";

/** "Open in tab" of the plan card and the plan permission panel; absent = no button (Focus page). */
export const PlanTabContext = createContext<(() => void) | undefined>(undefined);
/** Run in background of a Bash card (GH-440): the session view's request for that call. */
export const BackgroundShellContext = createContext<((toolUseId: string) => Promise<unknown>) | undefined>(undefined);
/** Move to background of an inline task card (GH-1075): true for engines that can (Claude); the request is BackgroundShellContext's. */
export const InlineMoveContext = createContext(false);
/** The engine of the session the conversation shows (GH-1099): texts that name who is told of a stopped run. */
export const SessionEngineContext = createContext<Engine>("claude");
/** Allow and retry (GH-711) of a tool card the auto mode classifier denied: the session view's request for that call; absent = no button. */
export const AllowDeniedContext = createContext<((toolUseId: string) => Promise<unknown>) | undefined>(undefined);
/** Always allow (GH-756): saves the allow rule of that denied call for the scope, then retries it; absent = no button. */
export const AlwaysAllowDeniedContext = createContext<((toolUseId: string, scope: "session" | "local") => Promise<unknown>) | undefined>(undefined);
/** True inside the steps of an inline task run (GH-791): its denied steps cannot be retried. Subagent steps keep the buttons. */
export const InlineStepContext = createContext(false);
/** The local settings file Always allow "This project" writes (asked when the panel opens); absent = the generic hint. */
export const LocalSettingsFileContext = createContext<(() => Promise<string>) | undefined>(undefined);
export const ViewerContext = createContext<OpenViewer | undefined>(undefined);

/**
 * A callback of stable identity (it is the ViewerContext value: a new one per App render would re-render every tool card)
 * that opens the viewer for the latest shown session. `opener`: the clicked element (Safari and Firefox on macOS do not
 * focus a button on click); without it the focused element.
 */
export function useOpenViewer(shown: { id: string; cwd: string } | undefined, set: (v: ViewerState) => void): OpenViewer {
  const latest = useRef({ shown, set });
  latest.current = { shown, set };
  return useCallback((target, opener) => {
    const { shown, set } = latest.current;
    if (shown) set({ target, sessionId: shown.id, cwd: shown.cwd, opener: opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null) });
  }, []);
}
