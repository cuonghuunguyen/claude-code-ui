// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.
import type { PermissionMode, Effort, Engine } from "@claude-ui/protocol";

export type StartOptions = { model: string; mode: PermissionMode; effort: Effort; draft?: string; engine?: Engine; /** OpenCode: the agent the session starts as. */ agent?: string };
export type FirstMessage = { text: string; images: string[] } | { command: string };
