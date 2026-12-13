<script lang="ts">
  import { USAGE_RINGS, saveUsageRing, type UsageRing } from "@web/usage-ring.ts";
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
  import { usageRing } from "@/lib/runes/usage-ring.svelte";
  import { t } from "@/lib/runes/i18n.svelte";

  /** The titlebar usage ring's window (per browser); a row of Sessions › Usage. */
  const ring = usageRing();
</script>

<div class="flex items-center gap-3 border-t py-2 max-md:min-h-11" data-testid="settings-usage-ring-row">
  <div class="min-w-0 flex-1">
    <span id="settings-usage-ring-label" class="block text-sm">{t("settings.usageRing.label")}</span>
    <span id="settings-usage-ring-hint" class="block text-muted-foreground text-xs">{t("settings.usageRing.hint")}</span>
  </div>
  <Select value={ring.current} items={USAGE_RINGS} onValueChange={(v) => v && saveUsageRing(v as UsageRing)}>
    <SelectTrigger aria-labelledby="settings-usage-ring-label" aria-describedby="settings-usage-ring-hint" data-testid="settings-usage-ring" class="w-40 max-md:data-[size=default]:h-11">
      <SelectValue>{#snippet children(v)}{USAGE_RINGS.find((r) => r.value === v)?.label ?? v}{/snippet}</SelectValue>
    </SelectTrigger>
    <SelectContent>
      {#each USAGE_RINGS as r (r.value)}
        <SelectItem value={r.value} label={r.label} data-testid="settings-usage-ring-{r.value}">
          {r.label}
        </SelectItem>
      {/each}
    </SelectContent>
  </Select>
</div>
