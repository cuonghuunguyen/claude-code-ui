// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.
import type { FsMediaResult } from "@claude-ui/protocol";

export type ImagePane = { media?: FsMediaResult; error?: string; notice?: boolean };
