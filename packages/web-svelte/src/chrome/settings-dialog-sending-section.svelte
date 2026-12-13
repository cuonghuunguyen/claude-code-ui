<script lang="ts">
  import { SEND_MODES, saveSendMode, type SendMode } from "@web/send-mode.ts";
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
  import { sendMode } from "@/lib/runes/send-mode.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import Section from "./settings-dialog-section.svelte";

  /** While Claude works, what Enter does: steer the turn or queue the message (per browser). */
  const mode = sendMode();
</script>

<Section id="sending" title={t("settings.sending.title")}>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span id="settings-send-mode-label" class="block text-sm">{t("settings.sending.label")}</span>
      <span id="settings-send-mode-hint" class="block text-muted-foreground text-xs">{t("settings.sending.hint")}</span>
    </div>
    <Select value={mode.current} items={SEND_MODES} onValueChange={(v) => v && saveSendMode(v as SendMode)}>
      <SelectTrigger aria-labelledby="settings-send-mode-label" aria-describedby="settings-send-mode-hint" data-testid="settings-send-mode" class="w-44 max-md:data-[size=default]:h-11">
        <SelectValue>{#snippet children(v)}{SEND_MODES.find((m) => m.value === v)?.label ?? v}{/snippet}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {#each SEND_MODES as m (m.value)}
          <SelectItem value={m.value} label={m.label} data-testid="settings-send-mode-{m.value}">
            {m.label}
          </SelectItem>
        {/each}
      </SelectContent>
    </Select>
  </div>
</Section>
