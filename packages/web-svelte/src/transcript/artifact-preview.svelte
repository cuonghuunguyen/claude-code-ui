<script lang="ts">
  import { Button } from "@/components/ui/button";
  import { ArtifactPreviewContext, ArtifactTabContext } from "@/lib/context";
  import { t } from "@/lib/runes/i18n.svelte";
  import { previewOpen } from "./artifact-preview.svelte.ts";
  import ArtifactFrame from "./artifact-preview-artifact-frame.svelte";

  /** Collapsed "Show preview" of a local Artifact page (and "Open in tab" when a tab can open); open: an ArtifactFrame. `open`/`onOpenChange`: controlled by the card (the link menu's Preview). */
  interface Props {
    partId: string;
    title: string;
    open?: boolean;
    onOpenChange?: (o: boolean) => void;
  }
  let { partId, title, open: controlled, onOpenChange }: Props = $props();

  const load = ArtifactPreviewContext.get();
  const toTab = ArtifactTabContext.get();
  const own = previewOpen(() => partId);
  const open = $derived(controlled ?? own.open);
  const setOpen = (o: boolean) => (onOpenChange ?? own.set)(o);
  const btn = "min-h-11 md:min-h-0";
</script>

{#snippet tab()}
  {#if toTab}
    <Button variant="outline" size="sm" class={btn} onclick={() => toTab(partId)}>
      {t("files.openInTab")}
    </Button>
  {/if}
{/snippet}
{#snippet actions()}
  <Button variant="outline" size="sm" class={btn} aria-expanded={true} onclick={() => setOpen(false)}>
    {t("files.artifact.hide")}
  </Button>
  {@render tab()}
{/snippet}

{#if load}
  {#if !open}
    <div class="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" class={btn} aria-expanded={false} data-testid="artifact-preview-toggle" onclick={() => setOpen(true)}>
        {t("files.artifact.show")}
      </Button>
      {@render tab()}
    </div>
  {:else}
    <ArtifactFrame {partId} {title} {actions} />
  {/if}
{/if}
