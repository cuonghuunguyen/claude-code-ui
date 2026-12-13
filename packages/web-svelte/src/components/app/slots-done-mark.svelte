<script lang="ts">
  import type { Snippet } from "svelte";
  import { SlotsContext } from "@/lib/context";
  import SlotImage from "./slots-slot-image.svelte";

  /** The done mark of a finished tool call (`data-part="done-icon"`): the theme's `done-icon` image, else `children` (the built-in check). */
  let { children, size = "size-4" }: { children?: Snippet; size?: string } = $props();
  const slots = SlotsContext.get();
  const url = $derived(slots.current?.["done-icon"]);
</script>

<span data-part="done-icon" class="inline-flex shrink-0">
  {#if url}<SlotImage {url} class={size} />{:else}{@render children?.()}{/if}
</span>
