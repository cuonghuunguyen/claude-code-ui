<script lang="ts">
  import type { SessionState } from "@claude-ui/protocol";
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import LoaderMark from "@/components/app/slots-loader-mark.svelte";

  /** Only states that need attention get an indicator; idle, error and closed rows stay plain. */
  let { state }: { state: SessionState } = $props();
</script>

{#if state === "running"}
  <LoaderMark>
    <LoaderCircleIcon class="size-4 shrink-0 animate-spin text-faint motion-reduce:animate-none" aria-hidden="true" />
  </LoaderMark>
{:else if state === "needs_input"}
  <CircleAlertIcon class="size-4 shrink-0 text-warning" aria-hidden="true" />
{/if}
