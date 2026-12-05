// Pure helpers of update.tsx (the React file keeps them next to its component, so Svelte has its own copy).
import type { ServerMessage } from "@claude-ui/protocol";
import type { Request, RequestError } from "@web/client.ts";
import { t } from "@web/i18n.ts";
import type { UpdateInfo } from "./update.types.ts";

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

/** Installs the available version, then restarts once idle: the notice's and Settings > About's "Update and restart". */
export const installUpdate = (request: (m: Request) => Promise<unknown>) => request({ type: "update.install" }).then(() => request({ type: "update.restart" }));

/** A failed `update.check` in words: updates off here (update_unavailable), else the daemon's reason. */
export const checkError = (e: RequestError) => (e.code === "update_unavailable" ? t("app.update.off") : t("app.update.checkFailed", { reason: e.message }));

/** What the notice says in each phase. */
export function updateText(u: UpdateInfo, error?: string): { title: string; description?: string } {
  if (error) return { title: t("app.update.failed"), description: error };
  switch (u.state?.phase) {
    case "installing":
      return { title: t("app.update.installing", { version: u.version }), description: t("app.update.keepRunning") };
    case "waiting": {
      const { waitingFor, terminals } = u.state;
      const closes = terminals ? t(waitingFor ? "app.update.andClosesTerminals" : "app.update.restartClosesTerminals", { count: terminals }) : "";
      if (!waitingFor) return { title: t("app.update.installed"), description: `${closes}.` };
      return { title: t("app.update.installed"), description: `${t("app.update.restartsWhenIdle", { count: waitingFor })}${closes}. ${t("app.update.restartNowEnds", { count: waitingFor })}` };
    }
    case "restarting":
      return { title: t("app.update.restarting", { version: u.version }), description: t("app.update.reconnects") };
    default:
      return { title: t("app.update.available"), description: t("app.update.availableText", { version: u.version, current: u.current }) };
  }
}

export const ACTION =
  "cursor-pointer rounded-sm text-[13px] leading-5 font-medium text-muted-foreground outline-none first:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-info pointer-coarse:min-h-11";
