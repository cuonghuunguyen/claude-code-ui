<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "@web/lib/utils";
  import { useMessageBranch } from "./context";

  /** One snippet per branch (React: one child element per branch). Only the current branch is displayed. */
  type Props = Omit<HTMLAttributes<HTMLDivElement>, "children"> & { branches: Snippet[] };
  let { branches, ...rest }: Props = $props();
  const b = useMessageBranch();
  $effect(() => b.setTotal(branches.length));
</script>

{#each branches as branch, index (index)}
  <div class={cn("grid gap-2 overflow-hidden [&>div]:pb-0", index === b.currentBranch ? "block" : "hidden")} {...rest}>{@render branch()}</div>
{/each}
