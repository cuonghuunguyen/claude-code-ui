// Copied from the React source (the types live in a .tsx; never import a .tsx). Owner may extend, never remove.
import type { ArtifactPreviewResult } from "@claude-ui/protocol";

export type ArtifactPreviewLoader = (partId: string) => Promise<ArtifactPreviewResult>;
