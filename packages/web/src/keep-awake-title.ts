// The keep-awake tooltip per state (no React): shared by keep-awake-button.tsx and the Svelte port.
import { wakeLockReason, type KeepAwakeStatus } from "./keep-awake.ts";
import { t as tr } from "./i18n.ts";

/** The tooltip for each state; the accessible name stays fixed and `aria-pressed` carries the state. */
export function keepAwakeTitle(status: KeepAwakeStatus, error?: string, t: typeof tr = tr): string {
  switch (status) {
    case "off":
      return t("awake.off");
    case "held":
    case "pending":
      return t("awake.label");
    case "idle":
      return t("awake.idle");
    case "hidden":
      return t("awake.hidden");
    case "refused":
      return t("awake.refused", { error: error ?? "error" });
    case "unsupported":
      return t("awake.unsupported", { reason: wakeLockReason() });
  }
}
