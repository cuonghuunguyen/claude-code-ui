<script lang="ts" generics="T">
  import type { Snippet } from "svelte";

  interface Props {
    items: T[];
    itemKey: (item: T) => string;
    renderItem: Snippet<[T, number]>;
    footer?: Snippet;
    reveal?: { key: string };
    sticky?: (item: T, index: number) => { label: string; content: Snippet } | undefined;
    onJump?: () => void;
    onReachTop?: (user?: boolean) => void;
    loadingOlder?: boolean;
  }

  let { items, itemKey, renderItem, footer, reveal, sticky, onJump, onReachTop, loadingOlder }: Props = $props();
  void [items, itemKey, renderItem, footer, reveal, sticky, onJump, onReachTop, loadingOlder];
</script>

<div data-stub="virtual-timeline"></div>
