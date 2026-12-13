<script lang="ts">
  // The working row of App.tsx ThinkingRow (same markup), local so the starting tab does not wait for the transcript port.
  import Shimmer from "@/components/ai-elements/shimmer/shimmer.svelte";
  import { thinkingPhrase } from "@/components/app/slots-runes.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  let { class: className, turn }: { class?: string; turn?: string } = $props();
  const phrase = thinkingPhrase(() => turn);
</script>

<div data-testid="thinking" data-part="thinking" class={className}>
  <Shimmer as="span" class="font-medium text-sm" text={phrase.current ?? t("app.timeline.thinking")} />
</div>
