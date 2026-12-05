// Copied from the React source (artifacts-pane.tsx; never import a .tsx).
import type { SessionView } from "@web/store.ts";
import type { ArtifactPreviewLoader } from "./artifact-tab.types.ts";

export type ArtifactsPaneProps = {
  view: SessionView | undefined;
  /** The session the pane shows (selection key). */
  owner: string;
  /** Main tab: "Artifacts · <title>"; dock: "Artifacts". */
  label: string;
  /** Preview loader bound to `owner`. */
  load: ArtifactPreviewLoader;
  connected: boolean;
  onOpenTab: (partId: string) => void;
  /** Loads the Artifact publishes older than the loaded page (App sends session.artifacts once per boundary). */
  requestOlder: () => void;
  /** Its tab or dock pane is not the selected one: no preview is requested or mounted. */
  hidden?: boolean;
  /** The session's subscribe failed: no view will come on its own. */
  failed?: boolean;
};
