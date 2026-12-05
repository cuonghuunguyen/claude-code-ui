<script lang="ts">
  import { loadSidebarView, saveSidebarView, VIEW_EVENT } from "@web/sessions.ts";
  import Switch from "@/components/app/switch.svelte";
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
  import { t } from "@/lib/runes/i18n.svelte";
  import Section from "./settings-dialog-section.svelte";

  /** The sidebar's own per-browser view (its options menu writes the same object). */
  let view = $state(loadSidebarView());
  $effect(() => {
    const sync = () => (view = loadSidebarView());
    window.addEventListener(VIEW_EVENT, sync);
    return () => window.removeEventListener(VIEW_EVENT, sync);
  });
  const layoutItems = $derived([
    { value: "default", label: t("settings.sidebar.worktree") },
    { value: "classic", label: t("settings.sidebar.project") },
  ]);
</script>

<Section id="sidebar" title={t("settings.sidebar.title")}>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span id="settings-sidebar-needs-attention-label" class="block text-sm">{t("settings.sidebar.needsAttention")}</span>
      <span id="settings-sidebar-needs-attention-hint" class="block text-muted-foreground text-xs">{t("settings.sidebar.needsAttentionHint")}</span>
    </div>
    <Switch on={view.needsAttention} label={t("settings.sidebar.needsAttention")} held={false} onToggle={(on) => saveSidebarView({ ...loadSidebarView(), needsAttention: on })} title={t("settings.sidebar.needsAttention")} describedBy="settings-sidebar-needs-attention-hint" testId="settings-sidebar-needs-attention" />
  </div>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span id="settings-sidebar-merge-label" class="block text-sm">{t("settings.sidebar.merge")}</span>
      <span id="settings-sidebar-merge-hint" class="block text-muted-foreground text-xs">{t("settings.sidebar.mergeHint")}</span>
    </div>
    <Switch on={view.merge} label={t("settings.sidebar.merge")} held={false} onToggle={(merge) => saveSidebarView({ ...loadSidebarView(), merge })} title={t("settings.sidebar.merge")} describedBy="settings-sidebar-merge-hint" testId="settings-sidebar-merge" />
  </div>
  <div class="flex items-center gap-3 border-t py-2 max-md:min-h-11">
    <div class="min-w-0 flex-1">
      <span id="settings-sidebar-layout-label" class="block text-sm">{t("settings.sidebar.groupBy")}</span>
      <span id="settings-sidebar-layout-hint" class="block text-muted-foreground text-xs">{t("settings.sidebar.groupByHint")}</span>
    </div>
    <Select value={view.layout} items={layoutItems} onValueChange={(v) => v && saveSidebarView({ ...loadSidebarView(), layout: v as "default" | "classic" })}>
      <SelectTrigger aria-labelledby="settings-sidebar-layout-label" aria-describedby="settings-sidebar-layout-hint" data-testid="settings-sidebar-layout" class="w-40 max-md:data-[size=default]:h-11">
        <SelectValue>{#snippet children(v)}{v === "classic" ? t("settings.sidebar.project") : t("settings.sidebar.worktree")}{/snippet}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="default" label={t("settings.sidebar.worktree")} data-testid="settings-sidebar-layout-default">{t("settings.sidebar.worktree")}</SelectItem>
        <SelectItem value="classic" label={t("settings.sidebar.project")} data-testid="settings-sidebar-layout-classic">{t("settings.sidebar.project")}</SelectItem>
      </SelectContent>
    </Select>
  </div>
</Section>
