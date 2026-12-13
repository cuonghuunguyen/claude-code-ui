// Constants and types of sidebar-menus.tsx for Svelte.
import { cn } from "@web/lib/utils";
import { ITEM } from "@web/session-action.ts";

export const CHECK_ITEM = cn(ITEM, "gap-2");

/** The `icon` of a menu entry (`MenuIcon` is opaque in `@web/sidebar-menus.ts`): the Side icon of this cwd. */
export type SideIconRef = { sideCwd: string };
