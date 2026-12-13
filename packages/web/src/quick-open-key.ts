import { t } from "./i18n.ts";

/** The platform's modifier as shown in quick open's hints. */
export const mod = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
export const quickOpenLabel = () => t("app.quickOpen.searchKey", { key: `${mod}P` });
