<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import { cn } from "@web/lib/utils";
  import { ButtonGroup } from "../../ui/button-group";
  import { useMessageBranch } from "./context";

  let { class: className, ...rest }: ComponentProps<typeof ButtonGroup> = $props();
  const b = useMessageBranch();
</script>

<!-- Not rendered while there is only one branch -->
{#if b.totalBranches > 1}
  <ButtonGroup class={cn("[&>*:not(:first-child)]:rounded-l-md [&>*:not(:last-child)]:rounded-r-md", className)} orientation="horizontal" {...rest} />
{/if}
