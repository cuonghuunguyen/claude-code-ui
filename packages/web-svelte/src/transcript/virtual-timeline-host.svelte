<script lang="ts">
  import VirtualTimeline from "./virtual-timeline.svelte";

  let { items, loadingOlder, reveal, onReachTop, onJump, withFooter = false, withSticky = false }: { items: string[]; loadingOlder?: boolean; reveal?: { key: string }; onReachTop?: (user?: boolean) => void; onJump?: () => void; withFooter?: boolean; withSticky?: boolean } = $props();
</script>

{#snippet row(item: string, index: number)}
  <p data-testid="row">{index}:{item}</p>
{/snippet}
{#snippet footer()}<p data-testid="footer">footer</p>{/snippet}

<VirtualTimeline {items} itemKey={(i) => i} renderItem={row} footer={withFooter ? footer : undefined} {reveal} {loadingOlder} {onReachTop} {onJump} sticky={withSticky ? (item) => (item.startsWith("u") ? { label: item, content: item } : undefined) : undefined} />
