<script lang="ts">
  // One block of a markdown text (React Streamdown `Block`): parsed only when its own text or the plugins change, so a streaming delta re-renders the last block only.
  import type { PluggableList } from "unified";
  import HastNode from "./hast-node.svelte";
  import { BlockIncompleteContext } from "./context";
  import { toHast } from "./pipeline";

  let { content, remark, rehype, isIncomplete = false }: { content: string; remark: PluggableList; rehype: PluggableList; isIncomplete?: boolean } = $props();
  BlockIncompleteContext.set({
    get current() {
      return isIncomplete;
    },
  });
  const tree = $derived(toHast(content, remark, rehype));
</script>

<HastNode node={tree} />
