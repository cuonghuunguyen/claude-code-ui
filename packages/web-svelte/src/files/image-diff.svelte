<script lang="ts">
  // Changes tab, git modes: a changed image as images (docs/spec.md "Layout"): before (file at the base commit) and after (disk), both through fs.media.
  import { cn } from "@web/lib/utils";
  import { t } from "@/lib/runes/i18n.svelte";
  import ImagePaneView from "./image-diff-pane.svelte";
  import type { ImagePane } from "./image-diff.types.ts";

  interface Props {
    path: string;
    before?: ImagePane;
    after?: ImagePane;
    split: boolean;
  }

  let { path, before, after, split }: Props = $props();
  const panes = $derived(
    [before && (["before", t("files.imageDiff.before"), before] as const), after && (["after", t("files.imageDiff.after"), after] as const)].filter(Boolean) as (readonly ["before" | "after", string, ImagePane])[],
  );
</script>

<div class={cn("grid gap-2 p-2", split && panes.length === 2 ? "grid-cols-2" : "grid-cols-1")} data-testid="image-diff">
  {#each panes as [id, label, pane] (id)}
    <ImagePaneView {id} {label} {path} {pane} />
  {/each}
</div>
