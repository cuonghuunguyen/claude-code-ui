// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.

export type ProjectMode = "open" | "new" | "clone";
export type CloneProgress = { line: string; phase?: string; percent?: number };

export const FIELD = "h-9 w-full min-w-0 rounded-md bg-secondary/60 px-3 text-sm outline-none placeholder:text-muted-foreground hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-2 focus-visible:ring-ring read-only:opacity-60 max-md:h-11 max-md:text-base";
