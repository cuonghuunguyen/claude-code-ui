# Svelte port stubs

Foundation stubs with final typed props. Owner area replaces the body; may add props, never remove/rename. `*.types.ts` = types copied from a `.tsx` (never import a `.tsx`). Contexts, constants, hooks and pure functions are not stubbed (importable `.ts` via `@web`, or `src/lib`).

| stub | React source | export | props | used by |
|---|---|---|---|---|
| transcript/tool-card.svelte | tool-card.tsx | ToolCard | call, result, awaiting, plan, run | shell (App) |
| transcript/tool-card-background-button.svelte | tool-card.tsx | BackgroundButton | pending, onClick | shell (App), transcript: run-card |
| transcript/tool-card-context-group.svelte | tool-card.tsx | ContextGroup | calls, result, awaiting | shell (App) |
| transcript/tool-card-subagent-group.svelte | tool-card.tsx | SubagentGroup | part, result, awaiting, onOpen, children | shell (App) |
| transcript/tool-card-tool-body.svelte | tool-card.tsx | ToolBody | call, result, plan, tail | shell (App), composer: shells-dialog |
| transcript/tool-card-input-diff.svelte | tool-card.tsx | InputDiff | tool, input, fallback, diffStyle, fileHeader | git: changes-panel, composer: permission, files: viewer-dialog |
| transcript/run-card.svelte | run-card.tsx | RunCard | id, label, summary, status, model, usage, elapsed, … (18) | shell (App) |
| transcript/run-card-fork-card.svelte | run-card.tsx | ForkCard | part, awaiting, run, text, onOpen | shell (App) |
| transcript/run-card-inline-step.svelte | run-card.tsx | InlineStep | children | transcript: run-card |
| transcript/run-card-inline-task-card.svelte | run-card.tsx | InlineTaskCard | call, result, awaiting, run | transcript: tool-card |
| transcript/todo-dock.svelte | todo-dock.tsx | TodoDock | items, className | shell (App) |
| transcript/todo-dock-mark.svelte | todo-dock.tsx | Mark | status | chrome: focus-page, transcript: tool-card |
| transcript/agents.svelte | agents.tsx | AgentsButton | view, current, onOpen, side | shell (App) |
| transcript/agents-not-promptable.svelte | agents.tsx | NotPromptable | view, run, onOpen, onStop, stopping, error | shell (App) |
| transcript/agents-agent-tree.svelte | agents.tsx | AgentTree | view, current, links, onOpen, onOpenSession, onClose | transcript: agents |
| transcript/agents-subagent-bar.svelte | agents.tsx | SubagentBar | view, run, onOpen | shell (App) |
| transcript/back-panel.svelte | back-panel.tsx | BackPanel | sessionId, mark, stale, gone, held, request, onNotice, … (8) | shell (App) |
| transcript/back-panel-back-button.svelte | back-panel.tsx | BackButton | partId, marked, onMark, onGo | shell (App) |
| transcript/back-panel-back-reminder-cards.svelte | back-panel.tsx | BackReminderCards | enabled, skip, title, marks, onOpen, request | shell (App) |
| transcript/back-panel-brief-row.svelte | back-panel.tsx | BriefRow | answer, children | shell (App) |
| transcript/back-panel-snooze.svelte | back-panel.tsx | Snooze | mark, busy, apply, className | chrome: focus-page |
| transcript/artifact-preview.svelte | artifact-preview.tsx | ArtifactPreview | partId, title, open, onOpenChange | transcript: tool-card |
| transcript/artifact-preview-artifact-link-menu.svelte | artifact-preview.tsx | ArtifactLinkMenu | url, partId, onPreview, className | files: file-links, transcript: tool-card |
| transcript/artifact-preview-file-page-frame.svelte | artifact-preview.tsx | FilePageFrame | path, cwd, client, title, dirty | files: files-panel |
| transcript/artifact-tab.svelte | artifact-tab.tsx | ArtifactTab | partId, title, load, connected, onTitle | shell (App) |
| transcript/aside-ask.svelte | aside-ask.tsx | AsideAsk | onAside, insert, onInserted | shell (App) |
| transcript/aside-overlay.svelte | aside-overlay.tsx | AsideOverlay | title, readOnly, minimized, rect, index, id, onRect, … (14) | shell (App) |
| transcript/discuss-button.svelte | discuss-button.tsx | DiscussButton | partId, points, onStart, onGo | shell (App) |
| transcript/discussion-lazy.svelte | discussion-panel.tsx | DiscussionPanel | discussion, request, onOpenPoint, onNotice | shell (App) |
| transcript/discussion-lazy-discussion-banners.svelte | discussion-panel.tsx | DiscussionBanners | discussions, queue, request, onNotice, onCancelQueued, onTakeBack | shell (App) |
| transcript/discussion-lazy-discussion-row.svelte | discussion-panel.tsx | DiscussionRow | text | shell (App) |
| transcript/discussion-lazy-outcome-row.svelte | discussion-panel.tsx | OutcomeRow | answer | shell (App) |
| transcript/discussion-lazy-draft-point-body.svelte | discussion-panel.tsx | DraftPointBody | onSend, initial, onText | shell (App) |
| transcript/discussion-lazy-point-footer.svelte | discussion-panel.tsx | PointFooter | discussion, point, request, stale, onClose | shell (App) |
| transcript/discussion-lazy-switch-discussion-dialog.svelte | discussion-panel.tsx | SwitchDiscussionDialog | onConfirm, onCancel | shell (App) |
| transcript/discussion-lazy-point-anchor.svelte | point-anchor.tsx | PointAnchor | ownerId, partId, title, discussions, request, onOpenPoint, onNotice, … (8) | shell (App) |
| transcript/discussion-lazy-discuss-selection.svelte | point-anchor.tsx | DiscussSelection | onDiscuss | shell (App) |
| transcript/images.svelte | images.tsx | ImageStrip | images, onRemove, partId | shell (App) |
| transcript/plan-pane.svelte | plan-pane.tsx | PlanPane | view, label, onGoToRequest, failed | shell (App) |
| transcript/quick-compact-card.svelte | quick-compact-card.tsx | QuickCompactCard | text, inPlace | shell (App) |
| transcript/quote-button.svelte | quote-button.tsx | QuoteButton | onQuote | shell (App) |
| transcript/quote-button-quote-action.svelte | quote-button.tsx | QuoteAction | text | shell (App) |
| transcript/raw-part.svelte | raw-part.tsx | RawPart | message | shell (App) |
| transcript/retry-row.svelte | retry-row.tsx | RetryRow | retry, className | shell (App) |
| transcript/session-skeleton.svelte | session-skeleton.tsx | SessionSkeleton | session, place | shell (App) |
| transcript/session-skeleton-skeleton-composer.svelte | session-skeleton.tsx | SkeletonComposer | - | shell (App) |
| transcript/session-skeleton-skeleton-header.svelte | session-skeleton.tsx | SkeletonHeader | cwd, place, engine | shell (App) |
| transcript/signal-fold.svelte | signal-fold.tsx | FoldRow | id, calls, children | shell (App) |
| transcript/user-markdown.svelte | user-markdown.tsx | UserMarkdown | text | shell (App) |
| transcript/virtual-timeline.svelte | virtual-timeline.tsx | VirtualTimeline | items, itemKey, renderItem, footer, reveal, sticky, onJump, … (9) | shell (App) |
| composer/toolbar.svelte | toolbar.tsx | PromptToolbar | models, modelFooter, caps, model, onModel, effort, onEffort, … (27) | shell (App) |
| composer/toolbar-mode-picker.svelte | toolbar.tsx | ModePicker | mode, modes, onMode, className, shortcut, cycles | shell (App) |
| composer/status-bar.svelte | status-bar.tsx | StatusBar | view, git, onShells, addonStatus, sessionId | shell (App) |
| composer/context-meter.svelte | context-meter.tsx | ContextMeter | usage, stats | composer: toolbar |
| composer/context-meter-context-bar.svelte | context-meter.tsx | ContextBar | usage | transcript: addon-preview |
| composer/markdown-toolbar.svelte | markdown-toolbar.tsx | MarkdownToolbar | input, disabled | shell (App) |
| composer/palette.svelte | palette.tsx | CommandPalette | items, start, files, messages, more, onClose | shell (App), transcript: addon-preview |
| composer/permission.svelte | permission.tsx | PermissionPanel | part, onRespond, mode, onStop, tier | shell (App), chrome: focus-page |
| composer/plan-meter.svelte | plan-meter.tsx | PlanMeter | usage, switcher, project | shell (App) |
| composer/plan-meter-plan-window-row.svelte | plan-meter.tsx | PlanWindowRow | w, now | transcript: addon-preview |
| composer/question.svelte | question.tsx | QuestionPanel | part, onAnswer, onDismiss, mode | shell (App), chrome: focus-page |
| composer/question-question-marker.svelte | question.tsx | QuestionMarker | part | shell (App) |
| composer/continue-dock.svelte | continue-dock.tsx | ContinueDock | at, onCancel | shell (App) |
| composer/keep-awake-button.svelte | keep-awake-button.tsx | KeepAwakeButton | status, error, onToggle, className, testId | shell (App) |
| composer/project-picker.svelte | project-picker.tsx | ProjectPicker | projects, value, onChange, onOpenProject, onNewProject, onCloneRepo, trigger | shell (App) |
| composer/queue-chips.svelte | queue-chips.tsx | QueueChips | items, held, bashWait, onSendNow, onEdit, onDelete, onEmpty | shell (App) |
| composer/quick-open.svelte | quick-open.tsx | QuickOpen | connected, onSearch, initialQuery, onOpen, onMention, onOpenTab, onClose | shell (App) |
| composer/shortcuts-dialog.svelte | shortcuts-dialog.tsx | ShortcutsDialog | open, onClose, edit | shell (App) |
| files/diffs-diff-skeleton.svelte | diffs.tsx | DiffSkeleton | rows, header, className | transcript: tool-card |
| files/image-diff.svelte | image-diff.tsx | ImageDiff | path, before, after, split | git: changes-panel |
| files/files-panel.svelte | files-panel.tsx | FilesPanel | client, status, cwd, side, sideLabel, onSend, onCopy, … (33) | transcript: addon-preview, files: file-dialog |
| git/changes-panel.svelte | changes-panel.tsx | ChangesPanel | client, view, cwd, onOpen, onCopy, hidden, onCount, … (19) | files: viewer-dialog |
| git/changes-panel-list-resizer.svelte | changes-panel.tsx | ListResizer | list, width, onResize, label, testId | files: files-panel, git: git-graph-panel |
| git/repo-selector.svelte | repo-selector.tsx | RepoSelector | list, truncated, selected, onSelect, submoduleLimit, className | git: changes-panel, git: git-graph-panel |
| git/repo-selector-repo-icon.svelte | repo-selector.tsx | RepoIcon | kind, className | git: changes-panel, files: file-tree |
| git/open-project.svelte | open-project.tsx | OpenProjectDialog | open, onOpenChange, list, onPick, recent, finalFocus, sides, … (18) | shell (App) |
| chrome/tabs-bar.svelte | tabs-bar.tsx | TabsBar | tabs, activeId, info, onSelect, onClose, onSwipeClose, onMove, … (30) | shell (App), transcript: addon-preview |
| chrome/tabs-bar-icon-button.svelte | tabs-bar.tsx | IconButton | label, title, onClick, children, className, testId, command, … (13) | shell (App), composer: keep-awake-button, chrome: sidebar, files: terminal-panel |
| chrome/tabs-bar-project-avatar.svelte | tabs-bar.tsx | ProjectAvatar | cwd, unread | shell (App), chrome: focus-page, chrome: notifications, composer: palette, composer: project-picker, transcript: session-skeleton, chrome: sidebar |
| chrome/dock-area.svelte | dock-area.tsx | DockHeader | area, panes, active, changes, side, onSelect, onMove, … (21) | shell (App) |
| chrome/dock-area-pane-slot.svelte | dock-area.tsx | PaneSlot | host | shell (App) |
| chrome/dock-area-drop-strip.svelte | dock-area.tsx | DropStrip | area, over, onOver, onLeave, onDrop, accepts, onDropTab | shell (App) |
| chrome/focus-page.svelte | focus-page.tsx | FocusPage | list, views, worktrees, waiting, selected, onSelect, onRespond, … (18) | shell (App), transcript: addon-preview |
| chrome/focus-page-focus-row.svelte | focus-page.tsx | FocusRow | count, active, onOpen | shell (App) |
| chrome/guide-tour.svelte | guide-tour.tsx | GuideTour | ids, start, host, narrow, onStep, onEnd, returnFocus, … (8) | shell (App) |
| chrome/label-dialog.svelte | label-dialog.tsx | LabelDialog | open, title, fallbackName, label, onSave, onClose, iconPx, … (9) | shell (App), chrome: project-settings-dialog, chrome: settings-dialog |
| chrome/notifications.svelte | notifications.tsx | NotificationStack | items, now, focusTick, hidden, onRespond, onOpenFocus, onOpenSession, … (10) | shell (App) |
| chrome/sidebar.svelte | sidebar.tsx | SessionList | list, projects, worktrees, origins, sideOrder, state, compactGate, … (31) | shell (App), transcript: addon-preview |
| chrome/stale-toast.svelte | stale-toast.tsx | StaleToast | note, onDismiss | shell (App) |
| chrome/update.svelte | update.tsx | UpdateToast | update, request | shell (App) |
| composer/new-session-tab.svelte | App.tsx | NewSession | active, projects, worktrees, cwd, onCwd, onNewWorktree, worktreeJob, … (29) | shell (App) |
| composer/starting-session.svelte | App.tsx | StartingSession | cwd, place, pending | shell (App) |
| composer/prompt-box.svelte | App.tsx | PromptBox | cwd, commands, models, modelFooter, model, onModel, effort, … (48) | shell (App) |
| transcript/session-pane.svelte | App.tsx | SessionPane | active, place, coordinator, scrollKey, run, onOpenRun, links, … (70) | transcript: addon-preview |
| transcript/timeline.svelte | App.tsx | Timeline | view, parentId, items | shell (App) |
| files/diffs.svelte | diffs.tsx | MultiFileDiff | oldFile, newFile, options | git: git-graph-panel, transcript: tool-card, files: viewer-dialog |
| files/diffs-pierre-file-diff.svelte | diffs.tsx | PierreFileDiff | fileDiff, options, lineAnnotations, renderAnnotation | git: changes-panel |
