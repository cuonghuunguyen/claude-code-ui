// Pure helpers of update.tsx (the React file keeps them next to its component, so Svelte has its own copy).
import type { ServerMessage } from "@claude-ui/protocol";
import type { UpdateInfo } from "@web/update.ts";

export { installUpdate, updateText } from "@web/update.ts";
export type { UpdateInfo };
export type UpdateMessage = Extract<ServerMessage, { type: "update_available" | "update_state" }>;

/** The notice after a daemon message: `update_available` starts over (also after a failed install). */
export function nextUpdate(u: UpdateInfo | undefined, m: UpdateMessage): UpdateInfo | undefined {
  if (m.type === "update_available") return { version: m.version, current: m.current };
  const { type: _, ...state } = m;
  return u && { ...u, state };
}

export const DISMISSED_KEY = "claude-ui.update.dismissed";
export function dismissed() {
  try {
    return localStorage.getItem(DISMISSED_KEY);
  } catch {
    return null;
  }
}
/** A manual check that finds a version shows the notice again, even after "Not yet" (App also remounts the toast). */
export function undismissUpdate() {
  try {
    localStorage.removeItem(DISMISSED_KEY);
  } catch {}
}

export const ACTION =
  "cursor-pointer rounded-sm text-[13px] leading-5 font-medium text-muted-foreground outline-none first:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-info pointer-coarse:min-h-11";
