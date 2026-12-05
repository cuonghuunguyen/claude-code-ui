<script lang="ts">
  import type { Snippet } from "svelte";

  /** One titled block of rows inside a group's panel. */
  let { id, title, children }: { id: string; title: string; children?: Snippet } = $props();
</script>

<section aria-labelledby="settings-{id}" class="flex flex-col" data-testid="settings-{id}">
  <h3 id="settings-{id}" class="pb-1 font-medium text-[13px] text-muted-foreground">
    {title}
  </h3>
  {@render children?.()}
</section>
