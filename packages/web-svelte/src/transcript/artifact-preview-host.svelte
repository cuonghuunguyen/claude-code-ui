<script lang="ts">
  // Test host of artifact-preview.svelte.test.ts: provides the artifact contexts and draws one of the artifact components.
  import { untrack } from "svelte";
  import { ArtifactConnectedContext, ArtifactOpenedContext, ArtifactPreviewContext, ArtifactTabContext } from "@/lib/context";
  import ArtifactFrame from "./artifact-preview-artifact-frame.svelte";
  import ArtifactLinkMenu from "./artifact-preview-artifact-link-menu.svelte";
  import FilePageFrame from "./artifact-preview-file-page-frame.svelte";
  import ArtifactPreview from "./artifact-preview.svelte";

  type Props = {
    kind?: "card" | "frame" | "both" | "link" | "controlled" | "file";
    load?: (id: string) => Promise<never>;
    connected?: boolean;
    tab?: (partId: string) => void;
    opened?: Set<string>;
    partId?: string;
    open?: boolean;
    onTitle?: (t: string) => void;
    request?: (m: unknown) => Promise<unknown>;
    showCard?: boolean;
  };
  let { kind = "card", load, connected = true, tab, opened, partId = "p1", open, onTitle, request, showCard = true }: Props = $props();

  ArtifactConnectedContext.set({
    get current() {
      return connected;
    },
  });
  // The providers are set once at init (a context value is not reactive).
  untrack(() => {
    if (load) ArtifactPreviewContext.set(load);
    if (tab) ArtifactTabContext.set(tab);
    if (opened) ArtifactOpenedContext.set(opened);
  });
  let own = $state(false);
</script>

{#if kind === "card"}
  <ArtifactPreview {partId} title="T" />
{:else if kind === "controlled"}
  <ArtifactPreview {partId} title="T" {open} />
{:else if kind === "frame"}
  <ArtifactFrame {partId} title="T" fill {onTitle} />
{:else if kind === "both"}
  {#if showCard}<ArtifactPreview {partId} title="T" />{/if}
  <div id="tab"><ArtifactFrame {partId} title="T" fill /></div>
{:else if kind === "link"}
  <ArtifactPreview {partId} title="T" open={own} onOpenChange={(o) => (own = o)} />
  <ArtifactLinkMenu url="https://claude.ai/artifact/abc" {partId} onPreview={() => (own = true)} />
{:else if kind === "file"}
  <FilePageFrame path="/p/a.html" cwd="/p" client={{ request } as never} title="a.html" />
{/if}
