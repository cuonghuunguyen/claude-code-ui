<script lang="ts">
  import { DIFF_MODES, saveDiffMode, type DiffMode } from "@web/diff-mode.ts";
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
  import { defaultDiffMode } from "@/lib/runes/diff-mode.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import Section from "./settings-dialog-section.svelte";

  /** The mode a session's Changes panel opens in (per browser). */
  const diffMode = defaultDiffMode();
</script>

<Section id="changes" title={t("settings.changes.title")}>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span id="settings-changes-mode-label" class="block text-sm">{t("settings.changes.mode")}</span>
      <span id="settings-changes-mode-hint" class="block text-muted-foreground text-xs">{t("settings.changes.modeHint")}</span>
    </div>
    <Select value={diffMode.current} items={DIFF_MODES} onValueChange={(v) => v && saveDiffMode(v as DiffMode)}>
      <SelectTrigger aria-labelledby="settings-changes-mode-label" aria-describedby="settings-changes-mode-hint" data-testid="settings-diff-mode" class="w-40 max-md:data-[size=default]:h-11">
        <SelectValue>{#snippet children(v)}{DIFF_MODES.find((m) => m.value === v)?.label ?? v}{/snippet}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {#each DIFF_MODES as m (m.value)}
          <SelectItem value={m.value} label={m.label} data-testid="settings-diff-mode-{m.value}">
            {m.label}
          </SelectItem>
        {/each}
      </SelectContent>
    </Select>
  </div>
</Section>
