<script lang="ts">
  import type { SessionInfo } from "@claude-ui/protocol";
  import type { ComponentProps } from "svelte";
  import { shownState, type SessionView } from "@web/store.ts";
  import { projectName } from "@web/tabs.ts";
  import EngineTag from "@/components/app/engine-tag.svelte";
  import AssistantOriginBadge from "@/components/app/assistant-origin-badge.svelte";
  import ScheduledBadge from "@/components/app/scheduled-badge.svelte";
  import AssistantWatchedBadge from "@/components/app/assistant-watched-badge.svelte";
  import AssistantWatchedSessions from "@/components/app/assistant-watched-sessions.svelte";
  import SideBadge from "@/components/app/sides.svelte";
  import SessionSyncing from "./session-syncing.svelte";
  import ProjectAvatar from "../chrome/tabs-bar-project-avatar.svelte";

  interface Props {
    session: SessionInfo;
    view: SessionView;
    /** "<project> · <branch>" of a linked worktree session. */
    place?: string;
    /** A reconnect's catch-up is still on its way. */
    syncing?: boolean;
    /** The session was started or driven by an Assistant session. */
    fromAssistant?: boolean;
    /** A Scheduled task started the session: its chip, a link to the task with `onOpen`. */
    scheduled?: { onOpen?: () => void };
    /** Assistant session: its Watched sessions popover. */
    watching?: ComponentProps<typeof AssistantWatchedSessions>;
    /** An Assistant watches the session: the Watched chip. */
    watchedBy?: { assistantTitle: string; onOpenAssistant: () => void; onUnwatch: () => Promise<unknown> };
  }

  let { session, view, place, syncing = false, fromAssistant = false, scheduled, watching, watchedBy }: Props = $props();
  const state = $derived(shownState(view));
</script>

<!-- From sm up: where the session is (project, side, cwd). Below sm the tab switcher says it, so the reading space starts at the top (GH-165). -->
<header class="flex h-12 shrink-0 items-center gap-2 border-b px-4" data-testid="session-header" data-part="session-header">
  <ProjectAvatar cwd={session.cwd} />
  <span class="min-w-0 truncate font-medium" title={session.cwd} data-testid="session-project">
    {place ?? projectName(session.cwd)}
  </span>
  <SideBadge cwd={session.cwd} />
  <EngineTag engine={session.engine} />
  {#if fromAssistant}<AssistantOriginBadge variant="chip" />{/if}
  {#if scheduled}<ScheduledBadge variant="chip" onOpen={scheduled.onOpen} />{/if}
  {#if watching}<AssistantWatchedSessions {...watching} />{/if}
  {#if watchedBy}<AssistantWatchedBadge variant="chip" {...watchedBy} />{/if}
  <span class="min-w-0 truncate text-muted-foreground" title={session.cwd}>
    {session.cwd}
  </span>
  <SessionSyncing {syncing} class="ml-auto shrink-0" />
  <!-- Idle, running and needs input show in the tab and the send button. Only error and closed have no other place. -->
  {#if state === "error" || state === "closed"}
    <span class="rounded bg-muted px-2 py-0.5 text-xs" data-testid="session-state">
      {state}
    </span>
  {/if}
</header>
