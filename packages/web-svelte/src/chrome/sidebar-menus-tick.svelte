<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";

  let { on }: { on: boolean } = $props();
</script>

<span class="grid size-4 shrink-0 place-items-center">{#if on}<CheckIcon class="size-4" aria-hidden="true" />{/if}</span>
