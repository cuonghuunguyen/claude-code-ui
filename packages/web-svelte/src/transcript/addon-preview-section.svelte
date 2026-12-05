<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Key } from "@web/i18n.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  /** One section of the page. `name`, `field`: catalog keys (the title and the hint; named so a hard-coded-text scan knows they are not words). `workArea`: the grid is the `work-area` shell of App (a stand-in). */
  interface Props {
    id: string;
    name: Key;
    field?: Key;
    workArea?: boolean;
    children?: Snippet;
  }
  let { id, name, field, workArea, children }: Props = $props();
  const standin = $derived(workArea ? { "data-testid": "work-area", "data-part": "work-area", "data-preview-standin": "" } : {});
</script>

<section aria-labelledby={`preview-${id}`} class="flex min-w-0 flex-col gap-3" data-testid={`preview-${id}`}>
  <h2 id={`preview-${id}`} class="border-b pb-1 font-medium text-base">
    {t(name)}
  </h2>
  {#if field}<p class="text-muted-foreground text-xs">{t(field)}</p>{/if}
  <div class="grid min-w-0 gap-4 lg:grid-cols-2" {...standin}>
    {@render children?.()}
  </div>
</section>
