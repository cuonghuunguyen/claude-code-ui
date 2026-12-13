<script lang="ts">
  import { LOCALES, setLocalePref } from "@web/i18n.ts";
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
  import { locale, t } from "@/lib/runes/i18n.svelte";

  /** UI language: System (the browser's) or a shipped catalog, each under its own name; kept per browser. */
  const loc = locale();
  const label = (v: string) => (v === "system" ? t("language.system") : (LOCALES[v]?.name ?? v));
  const items = $derived(["system", ...Object.keys(LOCALES)].map((value) => ({ value, label: label(value) })));
</script>

<div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
  <div class="min-w-0 flex-1">
    <span id="settings-language-label" class="block text-sm">{t("language.label")}</span>
    <span id="settings-language-hint" class="block text-muted-foreground text-xs">{t("language.hint")}</span>
  </div>
  <Select value={loc.pref} {items} onValueChange={(v) => v && setLocalePref(v)}>
    <SelectTrigger aria-labelledby="settings-language-label" aria-describedby="settings-language-hint" data-testid="settings-language" class="w-44 max-md:data-[size=default]:h-11">
      <SelectValue>{#snippet children(v)}{label(v ?? "")}{/snippet}</SelectValue>
    </SelectTrigger>
    <SelectContent>
      {#each items as it (it.value)}
        <SelectItem value={it.value} label={it.label} data-testid="settings-language-{it.value}" lang={it.value === "system" ? undefined : it.value}>
          {it.label}
        </SelectItem>
      {/each}
    </SelectContent>
  </Select>
</div>
