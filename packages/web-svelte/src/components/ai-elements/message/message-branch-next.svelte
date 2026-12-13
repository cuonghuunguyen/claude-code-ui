<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import { t } from "@/lib/runes/i18n.svelte";
  import { Button } from "../../ui/button";
  import { useMessageBranch } from "./context";

  let { children, ...rest }: ComponentProps<typeof Button> = $props();
  const b = useMessageBranch();
</script>

<Button aria-label={t("session.ai.branchNext")} disabled={b.totalBranches <= 1} onclick={b.goToNext} size="icon-sm" type="button" variant="ghost" {...rest}>
  {#if children}{@render children()}{:else}<ChevronRight size={14} />{/if}
</Button>
