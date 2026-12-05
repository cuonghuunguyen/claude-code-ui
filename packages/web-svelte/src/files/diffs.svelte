<script lang="ts">
  // React: MultiFileDiff (lazy wrapper of @pierre/diffs/react). Props mirror the used subset.
  import type { FileContents, FileDiffOptions } from "@pierre/diffs";

  interface Props {
    oldFile: FileContents;
    newFile: FileContents;
    options?: FileDiffOptions<undefined, undefined>;
  }

  let { oldFile, newFile, options }: Props = $props();
  void [oldFile, newFile, options];
</script>

<div data-stub="diffs"></div>
