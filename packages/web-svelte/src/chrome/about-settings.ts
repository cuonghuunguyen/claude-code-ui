// Pure helpers of Settings > About (React: about-settings.tsx, update.tsx). Text goes through the reactive `t` rune.
import type { Request, RequestError } from "@web/client.ts";
import { t } from "@/lib/runes/i18n.svelte";
import type { UpdateInfo } from "./update.types.ts";

export const BUTTON = "h-7 shrink-0 rounded-md border px-2.5 text-foreground text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 max-md:h-11";

/** Installs the available version, then restarts once idle (same as update.tsx `installUpdate`). */
export const installUpdate = (request: (m: Request) => Promise<unknown>) => request({ type: "update.install" }).then(() => request({ type: "update.restart" }));

/** A failed `update.check` in words: updates off here (update_unavailable), else the daemon's reason (same as update.tsx `checkError`). */
export const checkError = (e: RequestError) => (e.code === "update_unavailable" ? t("app.update.off") : t("app.update.checkFailed", { reason: e.message }));

/** What the notice says in each phase (same as update.tsx `updateText`). */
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
