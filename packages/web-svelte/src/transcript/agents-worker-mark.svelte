<script lang="ts">
  import type { SessionState } from "@claude-ui/protocol";
  import Circle from "@lucide/svelte/icons/circle";
  import CircleAlert from "@lucide/svelte/icons/circle-alert";
  import CircleX from "@lucide/svelte/icons/circle-x";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";

  interface Props {
    state: SessionState;
  }

  let { state }: Props = $props();
  const cls = "size-4 shrink-0";
</script>

{#if state === "running"}
  <LoaderCircle aria-hidden="true" class={`${cls} animate-spin text-muted-foreground motion-reduce:animate-none`} />
{:else if state === "needs_input"}
  <CircleAlert aria-hidden="true" class={`${cls} text-warning`} />
{:else if state === "error"}
  <CircleX aria-hidden="true" class={`${cls} text-destructive`} />
{:else}
  <Circle aria-hidden="true" class={`${cls} text-muted-foreground`} />
{/if}
