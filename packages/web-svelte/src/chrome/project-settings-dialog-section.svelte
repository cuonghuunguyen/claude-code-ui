<script lang="ts">
  import type { Snippet } from "svelte";

  let { id, title, children }: { id: string; title: string; children?: Snippet } = $props();
</script>

<section aria-labelledby={`project-settings-${id}`} class="flex flex-col" data-testid={`project-settings-${id}`}>
  <h3 id={`project-settings-${id}`} class="pb-1 font-medium text-[13px] text-muted-foreground">{title}</h3>
  {@render children?.()}
</section>
