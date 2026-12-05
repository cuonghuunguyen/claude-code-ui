// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.
import type { UpdateState } from "@claude-ui/protocol";

export type UpdateInfo = { version: string; current: string; state?: UpdateState };
