<script lang="ts">
  import type { BackMark } from "@claude-ui/protocol";
  import { formatInterval, intervalWords } from "@web/back-marks.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";
  import { BTN } from "./panel-shared.ts";

  interface Props {
    mark: BackMark;
    busy?: boolean;
    apply: (ms: number) => void;
    class?: string;
  }

  /** "Snooze 2h" (name "Snooze 2 hours"): the stored interval again. */
  let { mark, busy, apply, class: className = "" }: Props = $props();
</script>

{#if mark.remindMs}
  <Button variant="secondary" size="sm" class="{BTN} {className}" aria-label={t("app.back.snoozeLabel", { intervalLong: intervalWords(mark.remindMs) })} disabled={busy} onclick={() => apply(mark.remindMs!)}>
    {t("app.back.snooze", { interval: formatInterval(mark.remindMs) })}
  </Button>
{/if}
