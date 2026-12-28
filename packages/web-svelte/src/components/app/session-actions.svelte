<script lang="ts" module>
  export { ITEM, POPUP } from "@web/session-action.ts";
  export type { ActionTarget, SessionAction } from "@web/session-action.ts";
</script>

<script lang="ts">
  // Items of the session menu (React `Items`): Rename, Archive, Quick compact, ... Delete.
  import { cn } from "@web/lib/utils";
  import { ITEM, type ActionTarget, type SessionAction } from "@web/session-action.ts";
  import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu";
  import { MenuItem, MenuSeparator } from "@/components/ui/menu";
  import { t } from "@/lib/runes/i18n.svelte";
  import { AppContext } from "@/shell/app-context.ts";

  let { kind, target, onAction }: { kind: "menu" | "context"; target: ActionTarget; onAction: (a: SessionAction) => void } = $props();
  const Item = $derived(kind === "menu" ? MenuItem : ContextMenuItem);
  const Separator = $derived(kind === "menu" ? MenuSeparator : ContextMenuSeparator);
  const reasonId = $props.id();
  const compactOff = $derived(target.compactGate === "turn" || target.compactGate === "task");
  // Continue on Side (GH-725): offered when another Side is listed; the item reads the app's Sides itself (an Items without an app shows nothing).
  const app = AppContext.get();
  const continueShown = $derived((app?.conn.sides?.length ?? 0) > 1);
  const continueOff = $derived(!target.transcript || target.busy);
  const continueReason = $derived(target.busy ? t("app.continue.turnRunning") : !target.transcript ? t("app.continue.notAvailable") : undefined);
</script>

<Item class={ITEM} disabled={!target.transcript} onSelect={() => onAction("rename")} data-testid="action-rename">
  {t("sidebar.action.rename")}
</Item>
<Item class={ITEM} disabled={!target.transcript} onSelect={() => onAction(target.archived ? "unarchive" : "archive")} data-testid="action-archive">
  {t(target.archived ? "sidebar.action.unarchive" : "sidebar.action.archive")}
</Item>
{#if target.compactGate !== "unsupported"}
  <Item
    class={cn(ITEM, compactOff && "h-auto min-h-8 flex-col items-start justify-center py-1 max-md:min-h-11")}
    disabled={!target.transcript || compactOff}
    onSelect={() => onAction("quick-compact")}
    aria-describedby={compactOff ? reasonId : undefined}
    data-testid="action-quick-compact"
  >
    {t("app.session.quickCompact")}
    {#if compactOff}
      <span id={reasonId} class="text-muted-foreground text-xs" data-testid="quick-compact-reason">
        {t(target.compactGate === "task" ? "app.quickCompact.taskRunning" : "app.quickCompact.turnRunning")}
      </span>
    {/if}
  </Item>
{/if}
{#if continueShown}
  <Item
    class={cn(ITEM, continueOff && "h-auto min-h-8 flex-col items-start justify-center py-1 max-md:min-h-11")}
    disabled={continueOff}
    onSelect={() => onAction("continue-side")}
    aria-describedby={continueOff ? `${reasonId}-continue` : undefined}
    data-testid="action-continue-side"
  >
    {t("app.continue.menu")}
    {#if continueOff}
      <span id={`${reasonId}-continue`} class="text-muted-foreground text-xs" data-testid="continue-side-reason">{continueReason}</span>
    {/if}
  </Item>
{/if}
{#if target.copyId || target.tab || target.scheduled || target.schedulable}<Separator class="-mx-1 my-1 h-px bg-border" />{/if}
{#if target.copyId}
  <Item class={ITEM} onSelect={() => onAction("copy-id")} data-testid="action-copy-id">
    {t("sidebar.action.copySessionId")}
  </Item>
{/if}
{#if target.schedulable}
  <Item class={ITEM} onSelect={() => onAction("schedule-here")} data-testid="action-schedule-here">
    {t("schedule.marker.scheduleHere")}
  </Item>
{/if}
{#if target.scheduled}
  <Item class={ITEM} onSelect={() => onAction("open-schedule")} data-testid="action-open-schedule">
    {t("schedule.marker.open")}
  </Item>
{/if}
{#if target.tab}
  <Item class={ITEM} onSelect={() => onAction("close-tab")} data-testid="action-close-tab">
    {t("sidebar.action.closeTab")}
  </Item>
{/if}
{#if target.watched}
  <Separator class="-mx-1 my-1 h-px bg-border" />
  <Item class={ITEM} onSelect={() => onAction("unwatch")} data-testid="action-unwatch">
    {t("sidebar.action.unwatch")}
  </Item>
{/if}
{#if target.coordinator}
  <Separator class="-mx-1 my-1 h-px bg-border" />
  <Item class={ITEM} disabled={!target.coordinator.finished} onSelect={() => onAction("close-finished")} data-testid="action-close-finished">
    {t("sidebar.action.closeFinished", { count: target.coordinator.finished })}
  </Item>
  <Item class={cn(ITEM, "text-destructive")} disabled={!target.coordinator.closed} onSelect={() => onAction("remove-closed")} data-testid="action-remove-closed">
    {t("sidebar.action.removeClosed", { count: target.coordinator.closed })}
  </Item>
  {#if target.coordinator.cleanUp}
    <Item class={ITEM} onSelect={() => onAction("cleanup-workers")} data-testid="action-cleanup">
      {t("sidebar.action.cleanUpWorkers")}
    </Item>
  {/if}
{/if}
<Separator class="-mx-1 my-1 h-px bg-border" />
{#if target.worker}
  <Item class={ITEM} disabled={target.worker.closed} onSelect={() => onAction("close-worker")} data-testid="action-close-worker">
    {t(target.worker.closed ? "sidebar.action.closeWorkerClosed" : "sidebar.action.closeWorker")}
  </Item>
  <Item class={cn(ITEM, "text-destructive")} disabled={target.busy} onSelect={() => onAction("remove-worker")} data-testid="action-remove-worker">
    {t(target.busy ? "sidebar.action.removeWorkerFirst" : "sidebar.action.removeWorker")}
  </Item>
{:else}
  <Item class={cn(ITEM, "text-destructive")} disabled={target.busy} onSelect={() => onAction("delete")} data-testid="action-delete">
    {t(target.busy ? "sidebar.action.deleteFirst" : "sidebar.action.delete")}
  </Item>
{/if}
