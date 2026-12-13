<script lang="ts">
  import type { Snippet } from "svelte";
  import { DialogTitle } from "@/components/ui/dialog";
  import DialogClose from "./viewer-dialog-dialog-close.svelte";

  let { text, children }: { text: string; children?: Snippet } = $props();
</script>

<div class="flex min-h-11 shrink-0 items-center gap-2 border-b py-1 pr-2 pl-4">
  <DialogTitle class="min-w-0 flex-1 truncate font-medium text-[15px] tracking-[-0.13px]">{text}</DialogTitle>
  {@render children?.()}
  <DialogClose />
</div>
