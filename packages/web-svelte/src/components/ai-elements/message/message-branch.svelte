<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "@web/lib/utils";
  import { MessageBranchContext } from "./context";

  type Props = HTMLAttributes<HTMLDivElement> & { defaultBranch?: number; onBranchChange?: (branchIndex: number) => void; children?: Snippet };
  let { defaultBranch = 0, onBranchChange, class: className, children, ...rest }: Props = $props();
  let currentBranch = $state(untrack(() => defaultBranch));
  let totalBranches = $state(0);

  function change(next: number) {
    currentBranch = next;
    onBranchChange?.(next);
  }
  MessageBranchContext.set({
    get currentBranch() {
      return currentBranch;
    },
    get totalBranches() {
      return totalBranches;
    },
    goToPrevious: () => change(currentBranch > 0 ? currentBranch - 1 : totalBranches - 1),
    goToNext: () => change(currentBranch < totalBranches - 1 ? currentBranch + 1 : 0),
    setTotal: (n) => (totalBranches = n),
  });
</script>

<div class={cn("grid w-full gap-2 [&>div]:pb-0", className)} {...rest}>{@render children?.()}</div>
