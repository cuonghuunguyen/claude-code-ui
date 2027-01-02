# Claude Code Web UI

A browser UI that drives Claude Agent SDK sessions running in a local daemon. Full spec: `docs/spec.md`.

## Language

**Daemon**:
The local process that owns all sessions, runs the SDK, and serves browsers over WebSocket. Single source of truth.
_Avoid_: server, backend

**Hub**:
The Daemon the browser connects to. It routes each request to itself or to the Side that owns the session, terminal or path.
_Avoid_: main daemon, host daemon

**Desktop app**:
The Electron shell (`packages/desktop`) that shows the web app of the Daemon of this machine in its own window. It finds the Daemon through `daemon.json`; it is a browser on the Daemon machine, not a Side.
_Avoid_: Electron app, native client

**Routing class**:
How the Hub finds the destination of one client message type: `hub` (the Hub only), `session`, `sessionOrPath`, `path`, `terminal`, `named` (a Side by its `side` field), `task` (the daemon that owns a Scheduled task), `request` (the Side that raised the request) or `fanOut` (every ready Side, answers merged). Every message type has exactly one, declared in `packages/daemon/src/side-routes.ts`; a class reads only its own field.
_Avoid_: route type, target kind

**Side**:
A role: the Hub of a WSL distro, a Docker container or a machine reached over SSH (an **SSH Side**) while another Hub is attached to it and routes sessions, terminals and paths there. One Hub runs per machine; when none runs, the attaching Hub starts one. Never the side panel.
_Avoid_: remote, node, peer Hub, upstream, side panel (different thing)

**SSH host**:
A `Host` entry of the user's ssh config, listed as an SSH Side under its alias. Adding one adds a `Host` entry to the ssh config.
_Avoid_: server, remote, machine

**Grace period**:
How long a Hub that an attach started keeps running with no Hub attached, no browser connected, no turn running and no scheduled run active (30 min by default, per Side). A Hub the user started never ends by it. A Hub that reattaches within it finds turns and terminals as they were.
_Avoid_: timeout, keep-alive (the heartbeat that detects a dropped pipe)

**Conflict banner**:
The strip at the top of the Changes tab while the repository has an unfinished merge, rebase, cherry-pick, revert or am, or unmerged files alone. It lists the conflicted files and offers Resolve with Claude, Continue (Mark resolved) and Abort; the commit box is hidden meanwhile.
_Avoid_: merge bar, conflict panel

**Claude account**:
The Claude credential the Daemon's CLI processes use: Default (the Daemon's environment), the CLI login, or a named token from `claude setup-token`. Local to the Hub; picked in Settings, in Project settings (a Project's own), or in the usage ring's popover (for the shown Session's Project when it overrides the account).
_Avoid_: profile, user

**Label**:
The name and icon a user chose for a Project or a Side, stored in the Daemon settings and shared by all browsers. It replaces the folder name or machine label in the UI only; the folder name still finds the project.
_Avoid_: alias, nickname

**Relay**:
A self-hosted server that forwards traffic between browsers and the Hubs of its users, one hostname per Hub. Session content crosses it end-to-end encrypted only.
_Avoid_: proxy, tunnel service, gateway

**Client command**:
A `claude-ui <command>` (status, open, sessions, projects, workers) that asks the running Daemon from a terminal and exits. It never starts a Daemon and never creates the token. It finds the Daemon through `daemon.json` in the config dir.
_Avoid_: CLI session, remote control

**Session**:
One Engine session in one working directory, identified by its session ID. The Engine's own store is its durable history. It may be driven by several runs over time (e.g. resumed after a daemon restart).
_Avoid_: chat, conversation, thread

**Engine**:
The agent runtime that runs a Session: Claude (Claude Agent SDK), OpenCode or Codex (experimental). Chosen per Session when it is created, fixed afterwards, and shown as a tag on the Session in the sidebar. The UI is the same for every Engine; a control the Engine cannot support is hidden or disabled for its Sessions. Coordinators and Workers each pick their own Engine.
_Avoid_: provider (OpenCode's word for a model vendor), backend, agent

**Support table**:
One per Engine adapter (ADR 0012): for every feature, `supported` or a gap with its reason. The Engine's capability flags derive from it, and the conformance suite proves each `supported` feature.

**Engine catalogue**:
The part of the Daemon that owns everything about one Engine's stored Sessions outside a live run: which Session IDs are the Engine's, listing, restoring, renaming, archiving, deleting, forking an Aside, slash commands, agents and models. One per Engine; the Daemon asks the catalogue that owns an ID and never tests for an Engine by name. The Engine (the live run) is reached through it.

**Area**:
A group of client message types whose handlers live in one daemon module (`packages/daemon/src/area-*.ts`) and reach the Daemon's state only through the Daemon context. Every dispatched type belongs to exactly one Area. _Avoid_: handler group, controller

**Codex login**:
The account of one `CODEX_HOME` on one machine. claude-ui starts the sign-in and shows the state; Codex keeps the credentials.
_Avoid_: Codex account switch, provider

**OpenCode server**:
The one `opencode serve` process a Daemon starts on the first OpenCode Session. It holds OpenCode Session history and provider credentials; the Daemon keeps neither.
_Avoid_: OpenCode daemon

**OpenCode adapter**:
The part of the OpenCode Engine that speaks to one major version of OpenCode (1 or 2). The Daemon picks it from the version of the installed `opencode` binary; the user sees one Engine. Both versions use `ses_` Session IDs, so the Daemon records the adapter of each Session it creates under version 2 (and of an older Session at its first version 2 turn); a Session with no record belongs to version 1 unless the installed version 2 has it. A Session recorded as version 2 does not open under a version 1 binary.
_Avoid_: OpenCode 2 Engine, backend

**Docked session**:
A session tab shown in the side or bottom panel instead of the tabs bar (wide screens). It keeps its place in the stored tab list but is never the current session.

**Workspace layout**:
The tabs of one Workspace in this browser window with their order, pins, split, Docked sessions, closed-tab stack and active tab, and the rules between them (`workspace-layout.ts`); each Workspace (All too) has its own, except the Docked map, which all share.
_Avoid_: layout alone (Layout = kind homes, `claude-ui.layout`)

**Interrupted turn**:
A turn that ended because its Daemon quit or was killed together with the CLI (not a held CLI). The Session shows it until the next turn or a dismiss, and offers Resume.
_Avoid_: crashed session, lost turn

**Idle close**:
The daemon ends the CLI process of an idle session no tab holds after a set time; the Session and its history stay and the next prompt resumes it.

**CLI holder**:
A detached process per config dir and build that spawns the Claude CLIs of the Daemon's Sessions and keeps their stdio, so a CLI and its Turn outlive a Daemon crash, kill or update restart.
_Avoid_: relay, launcher, keeper

**Reattach**:
A restarted Daemon connects a Session to the CLI the CLI holder kept for it: the cut Turn replays from the holder's turn window and runs on.
_Avoid_: resume (a resume starts a new CLI on the transcript)

**Hold**:
A subscribe of a Session that a tab, the URL hash or an Aside shows. The Daemon keeps the CLI of a held Session (see Idle close). The page records a Hold when it gives the command, not when the reply arrives.
_Avoid_: lock, pin (pin = a pinned tab)

**Background follow**:
A subscribe without Hold (`background`): the page keeps the view and the unread marker of a Session no tab shows, and the Session may be idle-closed. Closing a tab of a live Session leaves a Background follow.
_Avoid_: passive subscribe

**Project**:
A working directory the user added in claude-ui: opened with "Open project" (also by picking a recent project), the cwd of a session created in the web app, or a project reached by a link or notification click to one of its sessions (not by a reconnect or a page load). Cwds that only have terminal CLI transcripts are recent projects, not projects, until added. New sessions start in a project. Removing one hides it from the list; files and transcripts stay.
_Avoid_: workspace (= a named subset of Projects), folder (folder = any directory in the folder browser)

**Workspace**:
A named subset of the Projects with an optional emoji, kept in the Hub's settings; a Project can be in several. The one a browser window shows filters the sidebar and the projects of a new Session, and has its own Workspace layout. All (every Project) is built in. Sessions, Focus and notifications do not depend on it.
_Avoid_: space, project group, folder; Workspace layout (= tabs)

**Project settings**:
Values that apply to one Project only: its Label, commit message instruction, skill overrides and overrides of some global settings (Engine, new-Session model, effort and Permission mode, Claude account, inline task model, local history, Jira URL, email, ticket filter and branch template). An unset value inherits the global setting; overrides apply when a Session is created or a request is made. The Jira token is not an override: it is kept per Jira site (scheme, host, port) and shared by the global settings and every Project on that site. Keyed by Side and cwd. Its Worktrees use the Project's values; a Project on a Side keeps them on that Side (the Claude account stays on the Hub). Private to the machine and never committed; kept when the Project is removed. Browser view state (selected repository, selected terminal) is not Project settings.
_Avoid_: workspace settings, repo settings, local settings (Claude Code's settings.local.json is a different thing)

**Repository**:
The Projects whose main checkouts have the same `origin` (normalized: host and path, no scheme, user, port or `.git`), on any Side. The sidebar shows one group per Repository. A Project without `origin` is its own Repository. Not the git repository selector of the Graph tab, which picks among a Project's own and Nested repositories.
_Avoid_: repo group, remote

**Worktree**:
A linked git worktree of a project's repository, identified by its directory. The repository's own checkout is the main worktree. Its sessions show under the project without adding it.
_Avoid_: workspace, sandbox

**Nested repository**:
A git repository below a project's folder that is not the project's own repository: a submodule (listed in its parent's `.gitmodules` and checked out) or an independent repository with its own `.git`. Found as VS Code finds them (Settings › Files & Git › Git repositories); shown in the repository selector and the file tree marks. Not a Project, not a Worktree.
_Avoid_: subrepo, child repo, workspace repo

**Selected repository**:
The one repository of a project that the Changes and Git graph panes show, picked in the repository selector (a tree: own repository > submodules > nested repositories); remembered per project in the browser. Default: the project's own repository.
_Avoid_: active repository, current repo

**Branch source**:
Where a new worktree's branch comes from: a Ticket (new branch named from it), an existing Branch (local or remote, checked out as is) or a free Name (new branch). The three tabs of the Create worktree modal.
_Avoid_: worktree type, origin

**Ticket**:
A Jira work item a new worktree's branch is named from.
_Avoid_: issue, work item, story

**Created branch**:
A branch claude-ui created for a new worktree, marked `branch.<name>.claudeUiCreated = true` in git config (ADR 0005). Deleting the worktree deletes it; any other branch stays unless the user asks.
_Avoid_: owned branch, temp branch

**Turn**:
One user prompt and everything it causes, ending with a turn result or an interrupt. Waiting for a permission request is part of the running turn.
_Avoid_: exchange, round

**Page**:
Whole turns of a session's timeline, newest first. A session opens with its latest page; the client loads older ones on scroll up.

**Cursor**:
Where a page ends: the id of the oldest loaded turn start and its first seq. The next older page is requested with it.

**Event**:
One entry in a session's event log, carrying a `seq` and one part.
_Avoid_: message (on the wire)

**Seq**:
Per-session, monotonically increasing event number used for replay and de-duplication.

**View cache**:
The browser's IndexedDB copy of the last session list and of session views (parts, aux, info, title), drawn at page load before the socket opens and resumed against the Daemon after connect. A cache only, never a source of truth; dropped when the Daemon identity or token changes.
_Avoid_: offline mode, local history (that is the Daemon's file store)

**Part**:
One unit of the normalized message model (`assistant_text`, `tool_call`, `permission_request`, ...). The UI renders only parts.
_Avoid_: block, chunk

**Adapter**:
Shared-package code that converts raw SDK messages into parts.

**Permission request**:
A pending `canUseTool` decision waiting for a browser answer; settled by the first `permission.respond`.
_Avoid_: approval, prompt (prompt = user turn text)

**Question**:
A multiple-choice question Claude asks the user mid-turn (`AskUserQuestion`); pending until answered, like a permission request.
_Avoid_: prompt, dialog

**Needs input**:
Session condition where a permission request or question is pending. Triggers a push notification.

**Permission rule**:
A saved "don't ask again" decision (e.g. `Bash(npm run test *)`), suggested by the SDK and chosen by the user in a permission request. Same rules as Claude Code, shared with it.
_Avoid_: scope, allow-list entry

**Steering**:
Sending a user message while a turn runs; it is injected into the running turn instead of waiting for the turn to end.
_Avoid_: queueing (different behavior)

**Queued message**:
A message or bash mode command held by the daemon and sent (run) when the session is next idle.
_Avoid_: followup, pending prompt

**Checkpoint**:
The file state saved before a user prompt's turn edits files; one per user prompt. Covers Edit/Write changes only, not Bash.

**Rewind**:
Returning a session to a checkpoint: code only, conversation only, or both. Same modes as Claude Code's `/rewind`.
_Avoid_: undo, revert

**Daemon MCP server**:
The `claude-ui` MCP server the daemon gives each session (an SDK server for Claude, a `/opencode-mcp` route for OpenCode). Codex gets the same tools without MCP. Tool groups register into it; the first is the agent's access to the open terminals.
_Avoid_: built-in MCP, internal tools

**Tool card**:
The UI rendering of a `tool_call` merged with its `tool_result`, grouped by `toolUseId`.

**Quote**:
A `> `-prefixed passage of an earlier message, inserted into the prompt as markdown blockquote text.
_Avoid_: reply, thread

**Guided tour**:
The first-use walkthrough: a dimmed page, a spotlight on one real control and a popover with Back, Next and Skip, in two chapters (Basics, Your session). Per browser; restarted from Settings › Help & diagnostics › Guide or the palette ("Show guide").
_Avoid_: onboarding, walkthrough, wizard

**Subagent run**:
One Agent/Task call: a child agent with its own timeline, inside one turn of the parent session. Stored in the parent's transcript, not as a separate session. A background Subagent run returns to the parent at once and ends later: its card runs until it ends, also after the parent's turn ended, and its end starts a new turn of the parent.
_Avoid_: child session, subtask

**External turn**:
A transcript entry on a session's main chain that the daemon's own `query()` did not produce in this daemon run, e.g. a terminal CLI turn. Identified by message UUID; synced into the event log as normal events.
_Avoid_: CLI turn, foreign message

**Permission mode**:
The session setting that decides what happens before a tool runs: ask (default), accept edits, plan, auto (a classifier decides), don't ask (deny anything not pre-approved by a permission rule), bypass (allow everything). Same modes as Claude Code. OpenCode sessions also have Use OpenCode config (`config`): claude-ui adds no rules, OpenCode's own permission config and the agent decide; it is the default for new OpenCode sessions.
_Avoid_: approval mode, auto-approve

**Agent** (OpenCode only):
The primary agent a session's prompts run as (build, plan, or a custom one from the OpenCode config). Chosen separately from the Permission mode; for OpenCode, plan is the `plan` agent, not a Permission mode. Claude's subagents are a different thing. An OpenCode subagent (mode subagent or all) is mentioned in a prompt with `@name`; the mention does not change the Agent.
_Avoid_: persona, mode (for the agent)

**Coordinator**:
A session that started a worker; a worker that starts a worker is also a coordinator. While orchestration is on in Settings, every session gets the daemon's `worker_*` tools to start and drive worker sessions. **Root coordinator**: a coordinator that is not a worker.
_Avoid_: orchestrator, manager, parent session

**Worker**:
A session a coordinator started with `worker_start`, linked to it by name in `sessions.json`. A normal session in every other way. May start workers of its own (**Worker tree**).
_Avoid_: child session, subagent (different thing: a subagent run lives inside one session)

**Agent type**:
A named role (system prompt, model, tool limits) a session runs as: a project, user or plugin agent; plugin agents are `plugin:agent`. `worker_start {agent}` starts a worker as one.
_Avoid_: persona, role session. Not a Subagent run.

**Worker tree**:
A root coordinator, its workers, their workers, linked by `coordinatorId`; depth = hops to the root coordinator. Limited to two levels deep and 4 live workers per coordinator (constants), and by the setting Maximum workers per tree (the live workers of the whole tree).
_Avoid_: hierarchy, manager chain

**Peer link**:
A connection between two or more Workers of one Worker tree that lets them send each other Peer messages. A Coordinator above all of them makes it, with a topic, and ends it. It also covers the Workers below them: all covered Workers can message each other. Each is a **Peer** of the others.
_Avoid_: link alone (a **Chat link**, or the relation of a Worker to its Coordinator), linked worker, channel, team

**Peer message**:
A text one Worker sends to a Peer. It comes from a Worker, never from the user, and gives no permission. It steers the Peer's running turn or is a Wake.
_Avoid_: notice (tells a Coordinator about worker events), prompt, chat

**Wake**:
A new turn of a Worker that a Peer message starts, also when its process still runs. Limited per Peer link. The Worker keeps its role and rights.
_Avoid_: resume (any restart of a Session), restart

**Aside**:
A Session forked from an owner session with `/btw` (or palette Ask aside), shown in a Popup window (wide screens) or the **Aside overlay** over the owner. Read-only by default (no Edit, Write, NotebookEdit until the user changes its permission mode) and without the orchestration tools. Linked to its owner by `ownerId` in `sessions.json`; never listed; thrown away when its Aside overlay or Popup window closes, unless kept with Keep as session (then an ordinary Session). Forked at the owner's last complete main-thread message, so it works while the owner's turn runs.
_Avoid_: side question (Claude Code's tool-less `/btw`), side chat, branch, fork session. Not a Subagent run, not a Worker.

**Assistant**:
A built-in agent session that operates claude-ui for the user: it reads and changes settings, projects, mods and sessions, watches sessions, manages Scheduled tasks, explains the app and drafts bug reports. Its cwd is `<config dir>/assistant/` (never a **Project**); it gets its own `assistant` MCP server instead of the `worker_*` tools, and the user settings scope only (on OpenCode: OpenCode's global config). It runs on Claude or OpenCode, and its access to a **Project** is granted per engine and provider. A session it starts or drives stays a normal session (no worker link).
_Avoid_: super session, orchestrator, manager, PM session. "Coordinator" stays the `worker_*` term.

**Discussion**:
A mode on one assistant reply: the user talks about parts of it in **Points** and the decisions go back to the reply's Session as one **Announce turn**. One per Session that is not yet sent. Stored in Hub settings (`discussion.byOwner`).
_Avoid_: thread, side chat, review.

**Point**:
One part of a Discussion: an optional excerpt of the reply (absent = the whole reply) and its own Aside Session (`pointOf` link). Created at its first message. Has an **Outcome**.
_Avoid_: comment, annotation.

**Outcome turn**:
The tagged turn sent to a Point's Session when the user is done with it; the last assistant text becomes the Point's editable **Outcome** (at most 3 short lines).

**Announce turn**:
The one tagged turn sent to the owner Session when a Discussion ends (or later as an update turn): the Outcome of each included Point, plus the user's message when a normal message ended the Discussion. It goes through the prompt queue.

**Escalation**:
A worker's pending question or permission request goes straight to the user: the daemon marks it `escalated` when it arrives, and the coordinator gets no event and has no tool to answer it (`worker_list` shows it as `waitingForUser`). Only the user answers it. The coordinator can still stop or close the worker, which cancels it.

**Focus**:
The app-level page (sidebar row, pinned tab, `#focus`) that lists every pending permission request and question, and every session that needs a look (error, usage limit, quiet, finished unread), across all projects; answers requests in place.
_Avoid_: inbox, queue page

**Side panel**:
The dock area on the right or left of the session view; its tabs are panes (Changes, Files, Git graph, Plan, Artifacts, Terminal).
_Avoid_: sidebar (the project and session list), side (a Side is a Daemon)

**Pane**:
Something of one session that the user can show and place: a kind, an owner session. Plan, Artifacts, Files, Git graph and Terminal can also be main-area tabs (`plan:<session>`, `artifacts:<session>`, `files:<session>`, `graph:<session>`, `terminal:<session>`). An addon pane is a view an Addon declares; its identity is the addon, the view and the owner session.
_Avoid_: view, panel (a panel is a dock area), widget, document

**Owner session**:
The session a pane belongs to; a session pane owns itself. It is fixed. Closing the owner's tab does not close its other panes.

**Kind home**:
Where a pane kind shows in this browser: side panel, bottom panel, main area or Popup window (`claude-ui.layout`). Files, Git graph, Plan, Artifacts and Terminal can be main; Changes never.

**Popup window**:
A separate browser window without a tabs bar that shows one pane, a session or an Item. A session window also has the side and bottom panel, with a layout of its own. Its owner is fixed; it does not follow the current session. Its own page with its own Hub connection: it keeps working when the main window reloads or closes. Opened with the top-right ↗ button, the tab context menu, a tab dragged out of the window, or a kind home set to Popup window.
_Avoid_: popup alone for in-page things, floating pane, pop-out window, PiP

**Assistant bubble**:
The round button in the bottom-right corner that opens the latest Assistant session in an overlay over the current page.
_Avoid_: chat widget, FAB

**Aside overlay**:
The in-page floating box that shows an Aside over its owner session (narrow screens, a blocked Popup window, or after ↙ Return); its ↗ button moves the Aside to a Popup window.
_Avoid_: Aside popup

**Viewer dialog**:
The modal that shows a diff, a plan or the Changes view over the page.
_Avoid_: popup viewer

**Artifacts pane**:
The pane that lists the artifacts one session published (one row per artifact, newest first) and previews the selected one. An artifact tab (`artifact:<session>:<part>`) is one item of it opened on its own.
_Avoid_: artifact browser, gallery

**Pane identity**:
What "already open" compares: the owner's folder for Files, Git graph and Terminal (one tab per project folder), the owner session for Plan and for addon panes.
_Avoid_: instance

**Main area**:
The tab strip and the area under it (one tab, or two splits).

**Current session**:
The owner of the active main tab. The dock areas, Changes, Files, Terminal and the commands follow it; the New session tab and Focus keep the rule they had.

**Item**:
A single file or artifact shown as its own tab ("Open in tab"): a file tab `file:<session>:<path>` exists; artifacts follow. An item has no kind home in a dock and is never in Files.

**Files tab**:
The pane with the file tree and the editor tabs (side panel by default, or a main-area tab "Files · <project>").
_Avoid_: explorer

**Changes tab**:
The side-panel pane that reviews file changes as diffs, in one of three modes: Session (files the session's Edit/Write calls changed), Uncommitted (working tree against HEAD) or Branch (working tree against a branch).
_Avoid_: review panel

**Rollback**:
Discarding the uncommitted changes of a file or a hunk, back to HEAD; an added file is deleted. IntelliJ's term.
_Avoid_: revert (a commit that undoes another commit), discard, reset

**Smart checkout**:
Checkout of a branch when local changes conflict with it: stash the tracked changes, check out, re-apply them (staged state is not kept). IntelliJ's term.

**Local history**:
Snapshots of a file's content kept by claude-ui outside git (ADR 0010): on a Files-tab save, on an agent Edit/Write, and before a claude-ui git write that loses content. Restorable from the Timeline. VS Code's term.

**Timeline**:
The section under the file tree listing the selected file's Local history entries and git commits, newest first.
_Avoid_: file history (only its git half)

**File dialog**:
The large modal that shows the Files tab (tree, tabs, editor) over the same editor state. Expand (⤢) opens it; Read cards and file references in the timeline open it at a line. Not the Viewer dialog (the modal for a diff, a plan or the Changes view).
_Avoid_: popup viewer, file popup, pop out (↗ opens a Popup window)

**Split view**:
The session area showing a session and one more pane (another session, or one of its panes) at once, side by side or stacked; each region is a **split**. One split is active and shows the active tab (the current session for the side panel, terminal and commands). Not a tab group (the project chip). A split always holds a session; Git graph is never in one.
_Avoid_: group, editor group

**In-app notification**:
A notice card in the open page about another session that needs input or finished; one per session, acted on in place (Allow once or Deny for a low-tier read) or in Focus. Per browser, on by default (Settings › General › Notifications).
_Avoid_: toast (the component), alert, banner

**Signal only**:
A browser-wide timeline setting (Settings > General > Timeline, palette, Ctrl+Alt+S; one value for every session) that folds each run of tool cards into one line ("4 tool calls · Read 3 · Grep 1"); prompts, text, errors and pending requests stay expanded.
_Avoid_: compact mode

**Handoff**:
The text the agent writes when the user continues a Session on another Side: fixed Markdown sections (Goal, Done, Left, Decisions, Open questions, Files and commands, How to verify); the user edits it, then it is the first message of the new Session and `handoff.md` in its uploads. The turn that writes it is folded in the source Session, which keeps a link to the new one.
_Avoid_: summary, brief (that is a Back mark's)

**Quick compact**:
Shrinking a Session in place (Claude Code, OpenCode 1; the Session keeps its id) or into a new Session (OpenCode 2) whose first message is a digest the Daemon builds from the transcript with code: user and assistant text and tool inputs kept, tool outputs in files, the recent tail verbatim; a small model condenses only the oldest part, and only over the cap (30 % of the model's context window). A new source Session stays untouched. Not the Engine's own `/compact` (a model rewrite), not **Signal only** (a display setting).
_Avoid_: compact mode, fast compact, digest session

**Cold cache**:
A Session whose last turn ended longer ago than its account's prompt-cache lifetime (1 hour on a subscription, 5 minutes with an API key): the next prompt rewrites the whole context into the cache. With a large context (over 70 %) the app offers a **Quick compact** in place first (setting Quick compact on a cold cache: Ask, Always, Never).
_Avoid_: stale session, expired session

**Permission tier**:
`low` or `high`, assigned by the daemon to a permission request (`risk-tier.ts`): for the Focus page (Always allow) and the notification card (inline Allow once and Deny), also for a worker's request (the tier at arrival, taken back if a later read says otherwise). It is no coordinator boundary: no coordinator answers a request. Unknown = `high`. Low covers reads in the worker folder and its repository's agent docs and main checkout, and, in a **plain repository** (nothing a worker can write decides what git runs: no hooks or programs in the cwd, no includes into it, no submodules or nested repositories), file edits in the worker folder and read-only git there.
_Avoid_: risk level, trust level

**Config scope**:
Where an MCP server (or plugin setting) is saved: local = this project, private to you (`~/.claude.json` project entry); user = all your projects; project = shared in the repo (`.mcp.json`). Claude Code's own term.
_Avoid_: permission rule scope (different thing)

**Config query**:
A query with no prompt, started in a project cwd for a config dialog when the session has no live query; held open while the dialog uses it, closed 30 s after its last request.
_Avoid_: throwaway (that one closes after one answer)

**App command**:
A slash command claude-ui runs itself (opens a picker, a dialog or a panel, or changes a setting of the Session) instead of sending it to the Engine. It wins over an Engine command, custom command or skill of the same name. The `/` list shows it under the name the Engine uses.
_Avoid_: dialog command, local command, client command (different thing)

**Skill state**:
How much of a skill Claude sees: On (listed with its description, and yours to invoke), Name only (listed by name), User only (yours to invoke, Claude does not see it), Off (hidden from both). Claude Code's `skillOverrides` values `on`, `name-only`, `user-invocable-only`, `off`; set in the "Slash commands" dialog.

**Plugin**:
A Claude Code plugin, `name@marketplace`: commands, skills, agents, hooks and MCP servers in one package; installed from a marketplace and enabled per config scope (`enabledPlugins` in the user, project or local settings file).
_Avoid_: extension, addon (different thing)

**Addon**:
A claude-ui customization that runs in the browser: a theme, panes, a band above the prompt, slash commands or renderers for messages. Installed by the owner from a git repository or a local folder, on the Hub only, and active in every browser that connects. It acts only through the capabilities it declares, and never submits a prompt by itself. Capabilities: `session.read`, `prompt.insert`, `ui.status`, `ui.toast`, `log`, `ui.pane`, `ui.band`, `ui.command`, `render.fence:<lang>`, `render.tool:<name>`, `net:<origin>`.
_Avoid_: plugin, extension, mod, UI mod

**Claude Code mod**:
A Claude Code plugin with a hooks module that hooks engine events and draws on Claude Code's own surfaces. Its engine hooks run in claude-ui sessions; its drawings do not.
_Avoid_: mod (alone), addon

**Marketplace**:
A plugin catalog known to the Claude Code CLI (a GitHub repo, git or URL source, a local directory or file, an npm package).
_Avoid_: plugin store, registry

**Back mark**:
A user mark on one assistant reply, "I'll be back": it holds a brief, an optional note and an optional reminder, and stays until the user clicks Done (or the session is deleted). Kept in the Hub's settings, shown in the reply's panel and in Focus ("Come back to").
_Avoid_: bookmark, pin, reminder (a mark's optional part)

**Brief turn**:
The turn claude-ui sends to a marked session when the mark is made (or refreshed or retried), asking the session itself for a brief (About / Focus now / Next). A normal turn in the transcript, recognised by its tag line; the timeline shows it as one collapsed row.
_Avoid_: summary turn, recap

**Scheduled task**:
A saved prompt, folder and schedule (cron, one time, or manual) with which the daemon starts a new session, or a turn in an existing one, at its due times, with no browser open. With the **Assistant**'s folder it starts a new Assistant session, for work over several Projects. Created by the user, or by an agent with the user's approval. It belongs to the Daemon of the machine its folder is on: a task for a project of a Side is kept and run there, not by the Hub (ADR 0022).
_Avoid_: cron job, routine, automation

**Scheduled run**:
One due time of a Scheduled task, or one Run now, and its outcome.
_Avoid_: execution, job

**Channel**:
A connection between a chat platform or webhook and sessions of any Engine, run by the Daemon of the Hub (ADR 0023). Off until the user turns it on.
_Avoid_: integration, bot, connector, output channel

**Channel server**:
The child process of a Channel. It holds the platform connection, reports messages with their sender and draws the Daemon's events with what the platform can show.
_Avoid_: channel plugin, adapter (that is an Engine's)

**Chat link**:
The pair of one chat of a Channel and the one session its messages go to. The user makes the first link of a chat in claude-ui.
_Avoid_: binding, pairing, subscription

**Check command**:
The shell command of a Scheduled task that decides before a run whether there is work: exit code 0 starts the session.
_Avoid_: precondition, guard

**Inline task**:
A mid-size task run as one `inline_task` call by a small model with minimized context (no CLAUDE.md, memory or skills; only the prompt, files and granted tools). Only its result enters the parent context. Not a session: no entry in the session list, no transcript of its own. Started with `run_in_background`, it is a background inline task: the call returns at once, the run goes on, owned by the daemon session of the parent, and its result returns later as a notice. The agent reads its progress with `inline_task_output` and stops it with `inline_task_stop`.
_Avoid_: mini agent, sub-session, background agent (for a background inline task). Not a Fork run.

**Fork run**:
A Subagent run started with `subagent_type: "fork"` (Claude Code, background) or the daemon `fork` tool (OpenCode 1 and 2, Codex; foreground): it inherits the parent conversation, runs on the parent's model in its own context and only its result returns to the parent. Shown as a run card labelled Fork. OpenCode's own `task` subagents always start fresh.
_Avoid_: fork session (that is `forkSession`: Aside, the git graph), forked session. Not an Aside, not an Inline task.
