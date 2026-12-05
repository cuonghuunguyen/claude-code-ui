<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    tool: string;
    input: unknown;
    fallback?: Snippet;
    diffStyle?: "unified" | "split";
    /** False under a header of the caller's own (changes tab). */
    fileHeader?: boolean;
  }

  let { tool, input, fallback, diffStyle, fileHeader }: Props = $props();
  void [tool, input, fallback, diffStyle, fileHeader];
</script>

<div data-stub="tool-card-input-diff"></div>
