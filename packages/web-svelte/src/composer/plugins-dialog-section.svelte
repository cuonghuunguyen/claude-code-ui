<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, children }: { title: string; children?: Snippet } = $props();
</script>

<section class="flex flex-col gap-px">
  <h3 class="my-1.5 px-3 text-[13px] text-muted-foreground leading-4">{title}</h3>
  <ul class="flex flex-col gap-px">{@render children?.()}</ul>
</section>
