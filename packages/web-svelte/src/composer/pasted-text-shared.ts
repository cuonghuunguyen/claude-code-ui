// Classes and the line-count suffix shared by the pasted-text components.
import { newlineCount } from "@web/pasted-text.ts";
import { t } from "@/lib/runes/i18n.svelte";

export const BTN =
  "grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-info pointer-coarse:size-11 max-md:size-11 [&_svg]:size-4";
export const PRE = "m-0 overflow-auto whitespace-pre-wrap font-mono text-xs [overflow-wrap:anywhere]";

export const lines = (body: string) => {
  const k = newlineCount(body);
  return k === 0 ? "" : t("session.pasted.lines", { count: k });
};
