<script lang="ts">
  import type { TodoItem } from "@claude-ui/protocol";
  import Check from "@lucide/svelte/icons/check";
  import { cn } from "@web/lib/utils";

  interface Props {
    status: TodoItem["status"];
  }

  let { status }: Props = $props();
</script>

<span
  aria-hidden="true"
  class={cn(
    "mt-[3px] flex size-3.5 shrink-0 items-center justify-center rounded-sm border bg-card text-muted-foreground",
    status !== "pending" && "bg-secondary",
  )}
>
  {#if status === "completed"}<Check class="size-2.5" strokeWidth={3} />{/if}
  {#if status === "in_progress"}
    <span class="size-1.5 rounded-full bg-muted-foreground animate-[pulse-scale_1.2s_ease-in-out_infinite] motion-reduce:animate-none"></span>
  {/if}
</span>
