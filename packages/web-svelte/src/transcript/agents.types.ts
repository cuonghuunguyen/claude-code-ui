// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.
import type { Part } from "@claude-ui/protocol";

export type Run = Extract<Part, { type: "subagent" }>;
