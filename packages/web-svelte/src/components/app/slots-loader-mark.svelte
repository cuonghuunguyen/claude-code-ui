<script lang="ts">
  import type { Snippet } from "svelte";
  import { SlotsContext } from "@/lib/context";
  import SlotImage from "./slots-slot-image.svelte";

  /** The loading mark (`data-part="loader"`): the theme's `loader` image, else `children` (the built-in spinner). `size`: classes of the image box. */
  let { children, size = "size-4" }: { children?: Snippet; size?: string } = $props();
  const slots = SlotsContext.get();
  const url = $derived(slots.current?.loader);
</script>

<span data-part="loader" class="inline-flex shrink-0">
  {#if url}<SlotImage {url} class={size} />{:else}{@render children?.()}{/if}
</span>
