<script lang="ts">
  import type { ImagePane } from "./image-diff.types.ts";

  interface Props {
    path: string;
    before?: ImagePane;
    after?: ImagePane;
    split: boolean;
  }

  let { path, before, after, split }: Props = $props();
  void [path, before, after, split];
</script>

<div data-stub="image-diff"></div>
