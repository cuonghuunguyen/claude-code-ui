<script lang="ts">
  import type { ArtifactPreviewLoader } from "./artifact-tab.types.ts";

  interface Props {
    partId: string;
    title: string;
    load: ArtifactPreviewLoader;
    connected: boolean;
    onTitle?: (title: string) => void;
  }

  let { partId, title, load, connected, onTitle }: Props = $props();
  void [partId, title, load, connected, onTitle];
</script>

<div data-stub="artifact-tab"></div>
