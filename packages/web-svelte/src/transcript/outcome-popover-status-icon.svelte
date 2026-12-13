<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";
  import CircleDashedIcon from "@lucide/svelte/icons/circle-dashed";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import type { DiscussionPoint } from "@claude-ui/protocol";
  import Spin from "./outcome-popover-spin.svelte";

  /** Status icon of a Point: spinner, check, alert or the open ring; the text is beside it (never colour only). */
  let { status }: { status: DiscussionPoint["status"] } = $props();
</script>

{#if status === "summarizing"}
  <Spin />
{:else if status === "done"}
  <CheckIcon aria-hidden="true" class="size-4 shrink-0 text-success" />
{:else if status === "failed"}
  <TriangleAlertIcon aria-hidden="true" class="size-4 shrink-0 text-destructive" />
{:else}
  <CircleDashedIcon aria-hidden="true" class="size-4 shrink-0 text-muted-foreground" />
{/if}
