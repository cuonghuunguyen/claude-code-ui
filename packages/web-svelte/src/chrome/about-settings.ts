// Pure helpers of Settings > About (React: about-settings.tsx, update.tsx). Text goes through the reactive `t` rune.

export const BUTTON = "h-7 shrink-0 rounded-md border px-2.5 text-foreground text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 max-md:h-11";

export { checkError, installUpdate, updateText } from "@web/update.ts";
