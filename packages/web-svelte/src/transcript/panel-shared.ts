// Constants and helpers shared by the Back and Discussion panels (each is a module-level const in the React files).
import { RING } from "@web/ring.ts";

export const clock = (at: number) => new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(at);
/** Panel and row targets: 28 px from md up, 44 px below. */
export const BTN = `max-md:h-11 max-md:px-3 ${RING}`;
export const INPUT = "h-7 min-w-0 rounded-md border-[0.5px] border-border bg-background px-2 text-base text-foreground outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-[2.5px] focus-visible:outline-ring max-md:h-11 md:text-[13px]";
