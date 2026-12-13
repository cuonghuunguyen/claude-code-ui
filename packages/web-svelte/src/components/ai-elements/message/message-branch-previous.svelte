<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import ChevronLeft from "@lucide/svelte/icons/chevron-left";
  import { t } from "@/lib/runes/i18n.svelte";
  import { Button } from "../../ui/button";
  import { useMessageBranch } from "./context";

  let { children, ...rest }: ComponentProps<typeof Button> = $props();
  const b = useMessageBranch();
</script>

<Button aria-label={t("session.ai.branchPrevious")} disabled={b.totalBranches <= 1} onclick={b.goToPrevious} size="icon-sm" type="button" variant="ghost" {...rest}>
  {#if children}{@render children()}{:else}<ChevronLeft size={14} />{/if}
</Button>
