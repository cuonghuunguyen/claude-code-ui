// Copied from the React source (artifact-preview.tsx; never import a .tsx).
import type { ArtifactPreviewResult, HtmlPreviewResult } from "@claude-ui/protocol";

/** What a preview loader answers: an Artifact part (artifact.preview) or an HTML file (fs.htmlPreview). */
export type PreviewReply = Pick<ArtifactPreviewResult, "url" | "unavailable" | "title"> & Pick<HtmlPreviewResult, "outside">;
export type PreviewReplied = { url: string; n: number; unavailable: string[]; title?: string; outside?: boolean };
export type PreviewState = "idle" | "loading" | PreviewReplied | { error: string; retry?: boolean };
export type PreviewLoader = (id: string) => Promise<PreviewReply>;
