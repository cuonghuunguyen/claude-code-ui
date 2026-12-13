<script lang="ts">
  import { Shimmer } from "@/components/ai-elements/shimmer";
  import { thinkingPhrase } from "@/components/app/slots-runes.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    class?: string;
    turn?: string;
  }

  let { class: className, turn }: Props = $props();
  // The theme's phrase for this turn (slots), else the built-in label.
  const phrase = thinkingPhrase(() => turn);
</script>

<!-- The working row: shown while a turn runs, and at once for a just-sent prompt. -->
<div data-testid="thinking" data-part="thinking" class={className}>
  <Shimmer as="span" class="font-medium text-sm" text={phrase.current ?? t("app.timeline.thinking")} />
</div>
