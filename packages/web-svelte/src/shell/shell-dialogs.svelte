<script lang="ts">
  // The `dialogs` snippet (App.tsx 4213-4390), in the order of the React tree. S2: close group.
  import ConfirmDialog from "@/components/app/session-actions-confirm-dialog.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
  const last = $derived(app.tabs.lastClosingGroup);
  const dirty = $derived(app.tabs.dirtyFileCount(last.ids));
  // Cancel: back to the chip; closed: the tab that took over (it is in the Tab order), else New session.
  const finalFocus = () =>
    document.querySelector<HTMLElement>(`[data-group-chip="${CSS.escape(last.ids[0] ? app.tabs.groupOfTab(last.ids[0]) : "")}"]`) ??
    document.querySelector<HTMLElement>('[data-testid="tab-strip"] [role="tab"][tabindex="0"]') ??
    document.querySelector<HTMLElement>('[data-testid="tab-new"]');
</script>

<ConfirmDialog
  open={app.tabs.closingGroup !== undefined}
  title={t("app.main.closeGroupTitle", { count: last.ids.length, name: last.name })}
  description={`${t("app.main.closeGroupBody")}${dirty ? ` ${t("app.main.closeGroupDirty", { count: dirty })}` : ""}`}
  confirm={t("app.main.closeGroup")}
  onConfirm={() => {
    const g = app.tabs.closingGroup!;
    app.tabs.closingGroup = undefined;
    // The group question names the unsaved file tabs: no second question.
    app.tabs.closeGroup(g.ids, true);
  }}
  onCancel={() => (app.tabs.closingGroup = undefined)}
  {finalFocus}
  testId="close-group"
/>
