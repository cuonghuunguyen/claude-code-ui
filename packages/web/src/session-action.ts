// Pure session action types and menu classes (no React); session-actions.tsx re-exports them.
import type { QuickCompactGate } from "./store.ts";

export type SessionAction = "rename" | "rename-inline" | "quick-compact" | "continue-side" | "archive" | "unarchive" | "delete" | "copy-id" | "close-tab" | "close-worker" | "remove-worker" | "close-finished" | "remove-closed" | "cleanup-workers" | "unwatch" | "open-schedule" | "schedule-here";

/**
 * `busy`: running or needs input; it must be stopped before it can be deleted. `transcript`: false before the first prompt, nothing to rename or archive.
 * `compactGate`: "turn" and "task" disable Quick compact with their reason on a second line; "unsupported" hides it; "background" only matters to the confirm the caller shows. `copyId`: offers Copy session ID (the tab menu has its own). `tab`: the session has an open tab. `watched`: an Assistant watches it (offers Stop Assistant watch). `worker`: a worker row (Close worker / Remove worker… instead of Delete…); `closed`: it has no CLI process.
 * `coordinator`: a session with listed workers; counts of the bulk actions.
 */
export type ActionTarget = { title: string; archived: boolean; busy: boolean; transcript: boolean; compactGate?: QuickCompactGate; copyId?: boolean; tab?: boolean; watched?: boolean; scheduled?: boolean; schedulable?: boolean; worker?: { closed: boolean }; coordinator?: { finished: number; closed: number; cleanUp?: boolean } };

export const POPUP =
  "z-50 min-w-40 max-h-(--available-height) overflow-y-auto overscroll-contain rounded-2xl border bg-popover p-1 text-popover-foreground text-sm shadow-floating outline-none origin-(--transform-origin) transition-[scale,opacity] duration-100 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none";
export const ITEM =
  "flex h-8 cursor-pointer select-none items-center rounded-md px-2 outline-none data-disabled:cursor-not-allowed data-disabled:text-muted-foreground data-highlighted:bg-secondary max-md:h-11";
