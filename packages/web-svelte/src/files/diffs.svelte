<script lang="ts">
  // React: MultiFileDiff (lazy wrapper of @pierre/diffs/react): parses the two sides, then draws the library's diff. Nothing shows while the chunk loads (the caller's skeleton does).
  import type { FileContents, FileDiffOptions } from "@pierre/diffs";
  import PierreFileDiff from "./diffs-pierre-file-diff.svelte";
  import { pierre } from "./diffs-pierre.svelte.ts";

  interface Props {
    oldFile: FileContents;
    newFile: FileContents;
    options?: FileDiffOptions<undefined, undefined>;
    class?: string;
  }

  let { oldFile, newFile, options, class: className }: Props = $props();
  const lib = pierre();
  // Parsed once per pair of file objects: the library re-parses and re-highlights on a new diff object.
  const fileDiff = $derived(lib.current?.parseDiffFromFile(oldFile, newFile, options?.parseDiffOptions));
</script>

{#if fileDiff}
  <PierreFileDiff {fileDiff} {options} class={className} />
{/if}
