<!-- Derived from AI Elements (Apache-2.0, Copyright 2023 Vercel, Inc.), modified; see THIRD_PARTY_NOTICES.md. -->
<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import ShieldAlert from "@lucide/svelte/icons/shield-alert";
  import XCircle from "@lucide/svelte/icons/x-circle";
  import { t } from "@/lib/runes/i18n.svelte";
  import DoneMark from "@/components/app/slots-done-mark.svelte";
  import LoaderMark from "@/components/app/slots-loader-mark.svelte";
  import type { ToolState } from "./types";

  // Icon-only while in progress or done; outcomes that need attention also show their label.
  const labelled = new Set<ToolState>(["approval-requested", "output-denied", "output-error"]);
  let { state, label: given }: { state: ToolState; label?: string } = $props();
  const label = $derived(given ?? t(`session.ai.status.${state}` as never));
</script>

<span class="flex items-center gap-1 text-muted-foreground text-xs" title={label} data-state={state}>
  {#if state === "approval-requested"}
    <ShieldAlert class="size-4 text-warning" />
  {:else if state === "approval-responded"}
    <Check class="size-4 text-muted-foreground" />
  {:else if state === "input-available" || state === "input-streaming"}
    <LoaderMark><LoaderCircle class="size-4 animate-spin text-muted-foreground motion-reduce:animate-none" /></LoaderMark>
  {:else if state === "output-available"}
    <DoneMark><Check class="size-4 text-success" /></DoneMark>
  {:else if state === "output-denied"}
    <XCircle class="size-4 text-warning" />
  {:else if state === "output-error"}
    <XCircle class="size-4 text-destructive" />
  {/if}
  {#if labelled.has(state)}{label}{:else}<span class="sr-only">{label}</span>{/if}
</span>
