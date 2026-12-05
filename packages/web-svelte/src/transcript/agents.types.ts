// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.
import type { Part } from "@claude-ui/protocol";

export type Run = Extract<Part, { type: "subagent" }>;

// OpenCode ghost-muted ButtonV2 (copy of GHOST in toolbar.tsx, a composer file; replace by a shared import once the composer area exports it).
const FOCUS = "outline-none focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-info";
export const GHOST = `h-7! cursor-pointer gap-1.5 rounded-md border-0 bg-transparent px-[11px] text-muted-foreground text-sm font-normal tracking-[-0.04px] hover:bg-accent hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground pointer-coarse:h-11! dark:bg-transparent ${FOCUS}`;
