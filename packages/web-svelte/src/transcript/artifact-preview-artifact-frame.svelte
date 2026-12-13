<script lang="ts">
  import type { Snippet } from "svelte";
  import { untrack } from "svelte";
  import { ArtifactPreviewContext } from "@/lib/context";
  import { artifactUrl } from "./artifact-preview.svelte.ts";
  import PreviewFrame from "./artifact-preview-preview-frame.svelte";

  /** The page of a part in a sandboxed iframe (no same-origin, scripts only, the daemon's CSP allows no network) under a toolbar: `actions`, then Reload. `fill`: the iframe takes the height of its flex parent (a tab). `onTitle`: the title of the daemon's reply. */
  interface Props {
    partId: string;
    title: string;
    fill?: boolean;
    actions?: Snippet;
    onTitle?: (title: string) => void;
  }
  let { partId, title, fill, actions, onTitle }: Props = $props();

  const load = ArtifactPreviewContext.get();
  const url = artifactUrl(() => partId);
  const replied = $derived(typeof url.state === "object" && "url" in url.state ? url.state : undefined);
  $effect(() => {
    const r = replied;
    untrack(() => {
      if (r?.title) onTitle?.(r.title);
    });
  });
</script>

{#if load}
  <PreviewFrame state={url.state} reload={url.reload} {title} {fill} {actions} />
{/if}
