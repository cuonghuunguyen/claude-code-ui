<script lang="ts">
  import TagIcon from "@lucide/svelte/icons/tag";
  import { cn } from "@web/lib/utils";
  import { chipsOf, HEAD, REF_HEAD, short } from "@web/git-graph-panel-model.ts";
  import Chip from "./git-graph-panel-chip.svelte";

  let { refs }: { refs: string[] } = $props();
  // refs[0] === "HEAD": attached, the branch after it is HEAD's; HEAD later in the list: detached.
  const m = $derived(chipsOf(refs));
</script>

{#if m.headChip}<Chip class={cn(REF_HEAD, "font-semibold")}>{HEAD}</Chip>{/if}
{#each m.chips as c (c.ref)}
  <Chip dataRef={c.ref} title={short(c.ref)} class={cn(c.cls, c.bold && "font-semibold")}>
    {#if c.tag}<TagIcon class="size-3" aria-hidden="true" />{/if}
    <span class="truncate">{short(c.ref)}</span>
  </Chip>
{/each}
