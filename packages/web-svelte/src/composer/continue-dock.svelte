<script lang="ts">
  // Scheduled continue after a usage limit (GH-164): composer dock above the prompt box, OpenCode followup-dock anatomy like the external-turn dock.
  import TimerIcon from "@lucide/svelte/icons/timer";
  import { clockText } from "@web/plan-meter-clock.ts";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    at: number;
    onCancel: () => void;
  }

  let { at, onCancel }: Props = $props();
</script>

<div role="status" data-testid="auto-continue" class="flex min-h-[42px] w-full items-center gap-2 rounded-xl border-[0.5px] bg-muted py-1 pr-1 pl-4 text-sm">
  <TimerIcon aria-hidden class="size-4 shrink-0 text-muted-foreground" />
  <span class="min-w-0 flex-1">{t("session.continueDock.text", { time: clockText(at) })}</span>
  <Button variant="ghost" size="sm" onclick={onCancel} aria-label={t("session.continueDock.cancelLabel")} data-testid="auto-continue-cancel" class="max-md:min-h-11 max-md:min-w-11">
    {t("session.continueDock.cancel")}
  </Button>
</div>
