<script lang="ts">
  import { Button } from "@/components/ui/button";
  import { t } from "@/lib/runes/i18n.svelte";

  let { onRestart }: { onRestart: () => void } = $props();
</script>

<section aria-labelledby="settings-guide" class="flex flex-col" data-testid="settings-guide">
  <h3 id="settings-guide" class="pb-1 font-medium text-[13px] text-muted-foreground">{t("guide.title")}</h3>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span id="settings-guide-tour-label" class="block text-sm">{t("guide.tour")}</span>
      <span id="settings-guide-tour-hint" class="block text-muted-foreground text-xs">{t("guide.tourHint")}</span>
    </div>
    <Button variant="outline" size="sm" class="max-md:h-11" onclick={onRestart} aria-describedby="settings-guide-tour-hint" data-testid="settings-guide-restart">{t("guide.restart")}</Button>
  </div>
</section>
