<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import { cn } from "@web/lib/utils";
  import { SelectTrigger } from "../../ui/select";

  let { class: className, ...rest }: ComponentProps<typeof SelectTrigger> = $props();
</script>

<SelectTrigger class={cn("h-7 border-none bg-transparent px-2 text-xs shadow-none", className)} size="sm" {...rest} />
