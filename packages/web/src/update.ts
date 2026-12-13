// Pure helpers of the update notice and Settings > About, shared by the React and Svelte clients.
import type { UpdateState } from "@claude-ui/protocol";
import type { Request, RequestError } from "./client.ts";
import { t } from "./i18n.ts";

export type UpdateInfo = { version: string; current: string; state?: UpdateState };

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
