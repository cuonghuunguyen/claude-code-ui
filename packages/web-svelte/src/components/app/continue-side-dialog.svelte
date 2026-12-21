<script lang="ts">
  // Continue on Side (GH-725, docs/spec.md "Continue on another Side"): the dialog is a wrapper, its body keeps the state of one run.
  import { Dialog } from "@/components/ui/dialog";
  import Body from "./continue-side-body.svelte";

  let { sessionId, onClose }: { sessionId: string | undefined; onClose: () => void } = $props();
</script>

<Dialog bind:open={() => sessionId !== undefined, (open) => !open && onClose()}>
  {#if sessionId}<Body {sessionId} {onClose} />{/if}
</Dialog>
