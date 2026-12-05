<script lang="ts">
  // The Focus page (App.tsx 4592-4612): the waiting requests, the attention rows, Back marks and Discussions, in the work area while its tab is active.
  import { FOCUS_TAB } from "@web/tabs.ts";
  import FocusPage from "@/chrome/focus-page.svelte";
  import { useApp } from "./app-context.ts";

  const app = useApp();
  const request = (m: unknown) => app.conn.client!.request(m as never);
</script>

<!-- Before the side panel, so it keeps its place right of the work area on Focus. -->
{#if app.ws.activeId === FOCUS_TAB}
  <FocusPage
    list={app.asides.focusList}
    views={app.conn.views}
    worktrees={app.conn.worktrees}
    waiting={app.alerts.waiting}
    selected={app.alerts.focusSel}
    onSelect={(id) => (app.alerts.focusSel = id)}
    onRespond={(id, answer) => void app.send.respond(id, answer)}
    onAnswer={(id, answers) => void app.send.answer(id, answers)}
    onOpenSession={(id) => (app.asides.asides.some((a) => a.id === id) ? app.asides.showAside(id) : app.ws.open(id))}
    unread={app.tabs.unread}
    activity={(id) => Math.max(app.conn.follows.lastLive(id), app.conn.list.find((s) => s.id === id)?.lastActivity ?? 0)}
    onCancelContinue={(id) => void app.conn.client!.request({ type: "session.cancelContinue", sessionId: id }).catch((e) => (app.conn.error = (e as Error).message))}
    marks={app.asides.backMarks}
    onOpenBack={(sessionId, partId) => app.asides.openBackMark(sessionId, partId)}
    onBack={request}
    discussions={app.asides.discussions}
    onOpenDiscussion={(sessionId, partId) => app.asides.openDiscussionPanel(sessionId, partId)}
    onDiscussion={(m) => request(m).catch((e: Error) => app.ui.setToast(e.message))}
  />
{/if}
