<script lang="ts">
  // Test host: a SelectionMenu with two text-only actions (the icon snippet is empty).
  import SelectionMenu from "./selection-menu.svelte";

  let { anchor, source, onDismiss, onAdd, onQuote, onScroll, keepOnPointerDown }: {
    anchor: () => DOMRect | undefined;
    source: () => Element | null;
    onDismiss: () => void;
    onAdd: () => void;
    onQuote: () => void;
    onScroll?: "hide" | "follow";
    keepOnPointerDown?: (el: Element) => boolean;
  } = $props();
</script>

{#snippet none()}{/snippet}
<SelectionMenu
  {anchor}
  {source}
  {onDismiss}
  {onScroll}
  {keepOnPointerDown}
  actions={[
    { id: "add", label: "Add to chat", icon: none, onSelect: onAdd },
    { id: "quote", label: "Quote", icon: none, onSelect: onQuote },
  ]}
/>
