<script lang="ts">
  import { ArtifactConnectedContext, ArtifactPreviewContext } from "@/lib/context";
  import type { ArtifactPreviewLoader } from "./artifact-tab.types.ts";
  import ArtifactFrame from "./artifact-preview-artifact-frame.svelte";

  /** The body of an artifact tab (GH-400): the page of `partId` of session `owner`, filling the tab. `load` is bound to the owner by the caller; `onTitle` gets the title of the daemon's reply. */
  interface Props {
    partId: string;
    title: string;
    load: ArtifactPreviewLoader;
    connected: boolean;
    onTitle?: (title: string) => void;
  }
  let { partId, title, load, connected, onTitle }: Props = $props();

  // Providers are read once by descendants: `load` is stable per tab, `connected` changes and is a Ref.
  ArtifactConnectedContext.set({
    get current() {
      return connected;
    },
  });
  ArtifactPreviewContext.set((id: string) => load(id));
</script>

<div class="flex min-h-0 flex-1 flex-col gap-2 p-2">
  <ArtifactFrame {partId} {title} fill {onTitle} />
</div>
