<script lang="ts">
  // React: PierreFileDiff = lazy @pierre/diffs/react FileDiff. Props mirror the used subset.
  import type { Snippet } from "svelte";
  import type { DiffLineAnnotation, FileDiffMetadata, FileDiffOptions } from "@pierre/diffs";

  interface Props {
    fileDiff: FileDiffMetadata;
    options?: FileDiffOptions<unknown, undefined>;
    lineAnnotations?: DiffLineAnnotation<unknown>[];
    /** React `renderAnnotation(a)`. */
    renderAnnotation?: Snippet<[DiffLineAnnotation<unknown>]>;
  }

  let { fileDiff, options, lineAnnotations, renderAnnotation }: Props = $props();
  void [fileDiff, options, lineAnnotations, renderAnnotation];
</script>

<div data-stub="diffs-pierre-file-diff"></div>
