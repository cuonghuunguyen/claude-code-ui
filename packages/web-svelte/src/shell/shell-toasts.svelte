<script lang="ts">
  // The `toasts` snippet (App.tsx 5124-5162): the update and stale notices, the toast, the recommendation, key tips, Back reminder cards and the notification cards.
  import { displayTitle } from "@web/sessions.ts";
  import { FOCUS_TAB } from "@web/tabs.ts";
  import KeyTips from "@/components/app/key-tip.svelte";
  import Toast from "@/components/app/toast.svelte";
  import NotificationStack from "@/chrome/notifications.svelte";
  import StaleToast from "@/chrome/stale-toast.svelte";
  import UpdateToast from "@/chrome/update.svelte";
  import BackReminderCards from "@/transcript/back-panel-back-reminder-cards.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
  // A drawer, a dialog or the palette is open: the cards wait out of sight (key tips also wait for the tour).
  const covered = $derived(app.ui.drawer || !!app.cmds.settingsOpen || !!app.cmds.shortcutsOpen || !!app.cmds.palette || !!app.cmds.quickOpen || !!app.cmds.findOpen || !!app.actions.openingProject);
</script>

{#if app.conn.update}
  {#key app.conn.updateShown}
    <UpdateToast update={app.conn.update} request={(m) => app.conn.client!.request(m)} />
  {/key}
{/if}
{#if app.conn.stale && !app.conn.update}
  <StaleToast note={app.conn.stale} onDismiss={() => app.conn.dismissStale()} />
{/if}
{#if app.ui.toast}
  {#key app.ui.toast.key}
    <Toast message={app.ui.toast.message} action={app.ui.toast.action} onClose={() => app.ui.closeToast()} />
  {/key}
{/if}
{#if app.alerts.rec}
  {#key `rec-${app.alerts.rec.key}`}
    <Toast message={app.alerts.rec.message} action={app.alerts.rec.action} onClose={() => (app.alerts.rec = undefined)} />
  {/key}
{/if}
<KeyTips
  hidden={covered || !!app.guide.guideRun}
  onAssign={(id) => {
    app.cmds.shortcutsEdit = id;
    app.cmds.shortcutsOpen = true;
  }}
  onTurnedOff={() => app.ui.setToast(t("app.main.tipsOff"))}
/>
<BackReminderCards
  enabled={app.alerts.inApp}
  skip={(id) => !!app.conn.list.find((x) => x.id === id)?.archived}
  marks={app.asides.backMarks}
  title={(id) => displayTitle(app.conn.list.find((x) => x.id === id)?.title || "") || t("app.focusPage.untitled")}
  onOpen={(sessionId, partId) => app.asides.openBackMark(sessionId, partId)}
  request={(m) => app.conn.client!.request(m as never)}
/>
<NotificationStack
  items={app.alerts.cardItems}
  now={app.alerts.cardsNow}
  focusTick={app.alerts.cardFocus}
  hidden={covered}
  onRespond={(card, decision) => app.conn.client!.request({ type: "permission.respond", requestId: card.requestId!, decision })}
  onOpenFocus={(card) => app.alerts.openFocus(card.requestId)}
  onOpenSession={(card) => (app.ws.open(card.sessionId), app.ws.bumpScroll(card.sessionId))}
  onDismiss={(sessionId) => app.alerts.dismissCard(sessionId)}
  onOpenAll={() => app.ws.open(FOCUS_TAB)}
  restoreFocus={() => (app.ws.activeId === FOCUS_TAB ? document.querySelector<HTMLElement>("main")?.focus() : app.ws.focusShownPrompt())}
/>
