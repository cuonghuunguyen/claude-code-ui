<script lang="ts">
  // GH-1287: the turn stopped when the daemon quit: composer dock above the prompt box (ContinueDock anatomy).
  import CirclePauseIcon from "@lucide/svelte/icons/circle-pause";
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  interface Props {
    onResume: () => void;
    onDismiss: () => void;
  }

  let { onResume, onDismiss }: Props = $props();
</script>

<div role="status" data-testid="interrupted-dock" class="flex min-h-[42px] w-full items-center gap-2 rounded-xl border-[0.5px] bg-muted py-1 pr-1 pl-4 text-sm">
  <CirclePauseIcon aria-hidden class="size-4 shrink-0 text-warning" />
  <span class="min-w-0 flex-1">{t("session.interruptedDock.text")}</span>
  <Button variant="ghost" size="sm" onclick={onResume} data-testid="interrupted-resume" class="max-md:min-h-11 max-md:min-w-11">
    {t("session.interruptedDock.resume")}
  </Button>
  <Button variant="ghost" size="sm" onclick={onDismiss} data-testid="interrupted-dismiss" class="max-md:min-h-11 max-md:min-w-11">
    {t("session.interruptedDock.dismiss")}
  </Button>
</div>
