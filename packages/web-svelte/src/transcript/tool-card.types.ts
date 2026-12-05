// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.
import type { Snippet } from "svelte";
import type { Part } from "@claude-ui/protocol";

export type ToolResult = Extract<Part, { type: "tool_result" }>;
export type RunSteps = { steps: Snippet; stepCount: number; hasParts: boolean };
export type Subagent = Extract<Part, { type: "subagent" }>;
