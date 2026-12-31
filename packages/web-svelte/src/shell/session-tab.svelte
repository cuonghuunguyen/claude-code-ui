<script lang="ts">
  // One session tab's pane (App.tsx `renderTab`, 2393-2490): the main area's tabs render it; `o` overrides props (an Aside's, a split's `active`).
  // The eight callbacks the pane reads once at mount are always passed (as React did), reading the latest state when called.
  import type { ComponentProps } from "svelte";
  import type { GitStatusResult, MediaResult, ArtifactPreviewResult, RewindPreview, SessionInfo, VoiceInstall } from "@claude-ui/protocol";
  import { capabilitiesOf, engineOf } from "@claude-ui/protocol";
  import { watchedRequests, watchedSessions } from "@web/assistant-requests.ts";
  import { askCommitBox } from "@web/commit-ask.ts";
  import { noteRefs } from "@web/git-refs.ts";
  import type { Pending } from "@web/optimistic.ts";
  import { count, offer, seen as recSeen } from "@web/recommendations.ts";
  import { sessionArtifacts } from "@web/artifacts.ts";
  import { sessionChanges } from "@web/changes.ts";
  import type { SessionView } from "@web/store.ts";
  import { displayTitle, worktreeName } from "@web/sessions.ts";
  import { t } from "@/lib/runes/i18n.svelte";
  import SessionPane from "@/transcript/session-pane.svelte";
  import { useApp } from "./app-context.ts";
  import { watch } from "./runes.svelte.ts";

  interface Props {
    id: string;
    s: SessionInfo;
    v: SessionView;
    pend: Pending[] | undefined;
    o?: Partial<ComponentProps<typeof SessionPane>>;
  }
  let { id, s, v, pend, o = {} }: Props = $props();
  const app = useApp();
  const request = <T = unknown>(m: Record<string, unknown>) => app.conn.client!.request<T>(m as never);
  const down = () => new Error(`the daemon is ${app.conn.status}`);
  // The model list is kept per folder (GH-1214): a pane that is not the shown session (split, docked, aside) loads its own folder's list.
  // Loaded again when its key changes (the folder's Side can arrive after the pane) or a provider change dropped it; a failed list waits for Retry.
  const item = $derived(app.conn.list.find((x) => x.id === id));
  const modelSrc = $derived(app.conn.sourceOf(engineOf(s), s.cwd));
  const needsList = $derived(app.conn.status === "connected" && app.conn.modelsOf(engineOf(s), s.cwd).length === 0 && !app.conn.catalogue.error(modelSrc));
  watch(
    () => [modelSrc, needsList],
    () => {
      if (needsList) app.conn.catalogue.load(modelSrc);
    },
  );
  const tipCommitInChanges = (command: string, view: SessionView) => {
    if (!/^\s*git\s+(commit|add)\b/.test(command)) return;
    offer("commitInChanges", { n: count("gitCommitBash"), dirty: app.panels.changeCount > 0 || sessionChanges(view).length > 0 }, () => (app.panels.reveal("changes"), askCommitBox("commit")));
  };
</script>

<SessionPane
  scrollKey={app.ws.scrollKeys[id] ?? 0}
  insert={id === app.ws.activeId ? app.send.insert : undefined}
  onInserted={() => (app.send.insert = undefined)}
  rewindTo={id === app.ws.activeId ? app.send.rewindTo : undefined}
  revealHit={id === app.send.revealHit?.sessionId ? app.send.revealHit : undefined}
  onRevealShown={() => (app.send.revealHit = undefined)}
  revealRun={id === app.send.revealRun?.sessionId ? app.send.revealRun!.callId : undefined}
  onRunRevealed={() => (app.send.revealRun = undefined)}
  revealBack={id === app.asides.revealBack?.sessionId ? app.asides.revealBack.partId : undefined}
  onBackRevealed={() => (app.asides.revealBack = undefined)}
  onBack={(m) => request(m as never)}
  onDiscussion={capabilitiesOf(s).fork && !o.aside ? (m) => request(m) : undefined}
  onDiscussStart={(d) => app.asides.startPointDraft(s.id, d)}
  onOpenPoint={(p) => app.asides.openPoint(s.id, p)}
  onNotice={(m) => app.ui.setToast(m)}
  run={id === app.ws.activeId ? app.ws.run : app.split.splitShown ? app.ws.split?.runs?.[id] : undefined}
  onOpenRun={(r) => app.ws.openRun(s.id, r)}
  links={app.conn.linksOf(id)}
  onOpenSession={(sid) => app.ws.open(sid)}
  onLoadOlder={(opts) => app.conn.follows.loadOlder(s.id, opts)}
  loadingOlder={!!app.conn.olderLoading[s.id]}
  syncing={!!app.conn.syncing[s.id]}
  onStopRun={(subagentId) => request({ type: "session.stopSubagent", sessionId: s.id, subagentId })}
  onBackgroundShell={(toolUseId) => request({ type: "session.backgroundShell", sessionId: s.id, toolUseId })}
  onAssistantAccess={(requestId, approve, items) => request({ type: "assistant.access", sessionId: s.id, requestId, approve, ...(items && { items }) })}
  canMoveInline={engineOf(s) === "claude"}
  onAllowDenied={capabilitiesOf(s).deniedRetry ? (toolUseId) => request({ type: "session.allowDenied", sessionId: s.id, toolUseId }) : undefined}
  onLocalSettingsFile={() => request({ type: "session.localSettingsFile", sessionId: s.id }).then((r) => (r as { file: string }).file)}
  onAlwaysAllowDenied={capabilitiesOf(s).deniedRetry ? (toolUseId, scope) => request({ type: "session.alwaysAllowDenied", sessionId: s.id, toolUseId, scope }) : undefined}
  onRewindShown={() => (app.send.rewindTo = undefined)}
  session={s}
  coordinator={app.ws.isCoordinator(id) || !!app.conn.list.find((x) => x.id === id)?.assistant}
  assistantOrigin={app.conn.list.find((x) => x.id === id)?.origin === "assistant"}
  scheduled={item?.scheduledTaskId ? { onOpen: app.popup ? undefined : () => app.scheduled.show(item.scheduledTaskId!) } : undefined}
  watched={item?.assistant ? { waiting: watchedRequests(app.conn.list, app.alerts.waiting, id), list: app.conn.list, onOpenSession: (sid) => app.ws.open(sid), sessions: watchedSessions(app.conn.list, id, app.actions.rowStateOf), stateOf: app.actions.rowStateOf, onUnwatch: (ids) => app.actions.unwatch(id, ids) } : undefined}
  watchedBy={item?.watchedBy ? { assistantTitle: displayTitle(app.conn.list.find((x) => x.id === item.watchedBy)?.title ?? "") || t("assistant.name"), onOpenAssistant: () => app.ws.open(item.watchedBy!), onUnwatch: () => app.actions.unwatch(item.watchedBy!, [id]) } : undefined}
  place={worktreeName(s.cwd, app.conn.worktrees)}
  view={v}
  pending={pend}
  models={app.conn.modelsOf(engineOf(s), s.cwd)}
  {...app.conn.modelFooterProps(engineOf(s), s.cwd)}
  onModel={(model) => app.send.configure({ type: "session.setModel", sessionId: s.id, model })}
  onMode={(mode) => app.send.configure({ type: "session.setPermissionMode", sessionId: s.id, mode })}
  onAgent={(agent) => app.send.configure({ type: "session.setAgent", sessionId: s.id, agent })}
  onRetryAgents={() => void request({ type: "session.agents", cwd: s.cwd, engine: engineOf(s), sessionId: s.id }).catch(() => {})}
  onEffort={(effort) => app.send.configure({ type: "session.setEffort", sessionId: s.id, effort })}
  onVoice={(lang) => app.conn.client!.request<VoiceInstall>({ type: "voice.install", lang })}
  onUpload={app.send.upload(() => ({ sessionId: s.id }), s.cwd)}
  onPrompt={app.send.promptOf(s, v, pend)}
  onColdSetting={(mode) => void request({ type: "settings.set", patch: { sessions: { coldCacheCompact: mode } } }).catch((e) => (app.conn.error = (e as Error).message))}
  onBash={(command) => (app.conn.connected ? (tipCommitInChanges(command, v), request({ type: "session.bash", sessionId: s.id, command })) : Promise.reject(down()))}
  onQueue={(text, images) => app.send.queueRequest({ type: "session.enqueue", sessionId: s.id, text, images }).then((r) => (app.alerts.prompted(s, text, images), r))}
  onDequeue={(itemId) => app.send.queueRequest<{ text: string; images: string[]; bash?: boolean }>({ type: "session.dequeue", sessionId: s.id, itemId })}
  onSendQueued={(itemId) => app.send.queueRequest({ type: "session.sendQueued", sessionId: s.id, itemId })}
  interrupted={app.conn.list.find((x) => x.id === s.id)?.interrupted}
  onResume={() => void app.send.sendPrompt(s.id, "continue", []).catch((e) => (app.conn.error = (e as Error).message))}
  onClearInterrupted={() => request({ type: "session.clearInterrupted", sessionId: s.id }).catch((e) => (app.conn.error = (e as Error).message))}
  onCancelContinue={() => request({ type: "session.cancelContinue", sessionId: s.id }).catch((e) => (app.conn.error = (e as Error).message))}
  onInterrupt={() => request({ type: "session.interrupt", sessionId: s.id }).catch((e) => (app.conn.error = (e as Error).message))}
  onRewindPreview={(userMessageId) => request<RewindPreview>({ type: "session.rewindPreview", sessionId: s.id, userMessageId })}
  onRewind={(userMessageId, mode, lastTurn) => request({ type: "session.rewind", sessionId: s.id, userMessageId, mode, ...(lastTurn && { lastTurn }) })}
  onMedia={(partId, index) => request<MediaResult>({ type: "session.media", sessionId: s.id, partId, index }).then((r) => r.dataUrl)}
  onFileImage={(path, cwd) => app.conn.fileImage(path, cwd, s.id)}
  onArtifactPreview={(partId) => request<ArtifactPreviewResult>({ type: "artifact.preview", sessionId: s.id, partId })}
  onArtifactTab={(partId) => (app.paneTab.openArtifactTab(s.id, partId), offer("artifactsPane", { artifacts: sessionArtifacts(app.conn.follows.views()[s.id] ?? v).length, paneSeen: recSeen("artifactsPane") > 0 }, () => app.panels.showArtifacts(s.id)))}
  onRespond={(requestId, answer) => app.send.respond(requestId, answer)}
  onSearch={app.send.search(s.cwd)}
  onDialog={(d, arg) => app.cmds.openDialog(d, arg, s.id)}
  onAside={capabilitiesOf(s).fork ? (q) => app.asides.openAside(s.id, q) : undefined}
  onQuickCompact={() => app.asides.requestQuickCompact(s.id)}
  quickCompacting={app.asides.compactingIds.has(s.id) || !!v.compacting}
  onShells={() => app.cmds.openShells(s.id)}
  signalOnly={app.send.signalOnly}
  onAnswer={(requestId, answers, choices) => app.send.answer(requestId, answers, choices)}
  connected={app.conn.connected}
  off={app.conn.engineOff(id) ? t("app.prompt.blockedOff") : undefined}
  onGitStatus={() => (app.conn.connected ? request<GitStatusResult>({ type: "git.status", cwd: s.cwd }).then((r) => (noteRefs(s.cwd, r.status?.refs), r.status)) : Promise.reject(down()))}
  {...o}
/>
