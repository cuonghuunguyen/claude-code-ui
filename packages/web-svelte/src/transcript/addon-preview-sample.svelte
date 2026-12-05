<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Key } from "@web/i18n.ts";
  import { t } from "@/lib/runes/i18n.svelte";

  /** One sample: a heading, the attributes it shows (`state`: identifiers, not words), the content. */
  interface Props {
    name: Key;
    state?: string;
    wide?: boolean;
    children?: Snippet;
  }
  let { name, state, wide, children }: Props = $props();
</script>

<div class={`flex min-w-0 flex-col gap-1.5 ${wide ? "lg:col-span-2" : ""}`}>
  <h3 class="font-medium text-[13px]">
    {t(name)}
    {#if state}<code class="ml-2 font-normal text-muted-foreground text-xs [overflow-wrap:anywhere]">{state}</code>{/if}
  </h3>
  {@render children?.()}
</div>
