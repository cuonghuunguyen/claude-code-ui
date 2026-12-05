<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { SlotsContext } from "@/lib/context";

  /** The loading mark (`data-part="loader"`): the theme's `loader` image, else `children` (the built-in spinner). `size`: classes of the image box. */
  let { size = "size-4", children }: { size?: string; children?: Snippet } = $props();
  const slots = SlotsContext.get();
  const url = $derived(slots.current?.loader);
</script>

<span data-part="loader" class="inline-flex shrink-0">
  {#if url}<img src={url} alt="" aria-hidden="true" draggable="false" class="object-contain {size}" />{:else}{@render children?.()}{/if}
</span>
