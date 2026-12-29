# Changelog

All notable changes to `claude-code-ui` (npm). Versions follow [Semantic Versioning](https://semver.org/).

## 1.12.0 - 2026-12-29

### Added

- **Scheduled tasks**: start a session at a set time, with no browser open. The new **Scheduled** page in the sidebar has the task list, a form (once, hourly, daily, weekdays, weekly or cron; main checkout or a new worktree per run) and the run history. A task can also continue an existing session. A permission request that nobody answers within 30 minutes is denied, a run with nothing to report stays quiet, and 3 failed runs in a row pause the task. Tasks run only while claude-ui runs, and not yet for projects on a Side ([#1448](https://github.com/cuonghuunguyen/claude-code-ui/issues/1448), [#1449](https://github.com/cuonghuunguyen/claude-code-ui/issues/1449), [#1450](https://github.com/cuonghuunguyen/claude-code-ui/issues/1450), [#1452](https://github.com/cuonghuunguyen/claude-code-ui/issues/1452)).
- Ask for a scheduled task in any session, or in the Assistant: "every weekday at 9, triage new issues". Each change shows a permission card, in every permission mode ([#1451](https://github.com/cuonghuunguyen/claude-code-ui/issues/1451), [#1465](https://github.com/cuonghuunguyen/claude-code-ui/issues/1465)).
- **Workspaces**: named groups of projects. A workspace filters the sidebar and has its own tabs, pins and split. Switch at the top of the sidebar or with **Switch workspace…** in the command palette ([#157](https://github.com/cuonghuunguyen/claude-code-ui/issues/157)).
- **Codex (experimental)**: a third engine next to Claude and OpenCode, off by default. Turn it on in Settings › Engines › Codex and sign in with the browser, a code or an API key. It has chat with approvals, model and effort, Rewind, Fork, Asides, subagents, inline tasks, workers, the plan meter, commit messages, and the MCP, Skills and Plugins dialogs. It needs the `codex` CLI. Not checked with every kind of account ([#1360](https://github.com/cuonghuunguyen/claude-code-ui/issues/1360), [#1361](https://github.com/cuonghuunguyen/claude-code-ui/issues/1361), [#1362](https://github.com/cuonghuunguyen/claude-code-ui/issues/1362), [#1363](https://github.com/cuonghuunguyen/claude-code-ui/issues/1363), [#1364](https://github.com/cuonghuunguyen/claude-code-ui/issues/1364), [#1365](https://github.com/cuonghuunguyen/claude-code-ui/issues/1365)).
- **Continue on Side…** in the session menu moves a session to another Side: the agent writes a handoff that you edit, your changes are committed and pushed only after you click **Commit and push**, and a new session starts there ([#725](https://github.com/cuonghuunguyen/claude-code-ui/issues/725)).
- A coordinator can start and drive workers on a Side (WSL, Docker, SSH) ([#575](https://github.com/cuonghuunguyen/claude-code-ui/issues/575)).
- Slash commands that the app has its own UI for open it on every engine: `/model`, `/effort`, `/permissions`, `/plan`, `/usage`, `/context`, `/rename`, `/export`, `/copy`, `/diff`, `/status`, `/theme`, `/rewind`, `/fork` and more. `/model <name>`, `/effort high` and `/rename <title>` apply the value. `/memory` lists the instruction files in effect. A CLI command that cannot work here (`/vim`, `/hooks`) is not sent and says why ([#1471](https://github.com/cuonghuunguyen/claude-code-ui/issues/1471)).
- Settings › Engines › Claude shows and changes the settings of Claude Code itself (`/config`) ([#1471](https://github.com/cuonghuunguyen/claude-code-ui/issues/1471)).
- Command palette: New scheduled task, Rename session, Quick compact, Export transcript, Open session in popup window, Show or hide thinking and timestamps, Instruction files, Status, Usage, and Fork session for Claude. 15 more commands can be bound to a key ([#1476](https://github.com/cuonghuunguyen/claude-code-ui/issues/1476)).
- Recommendations for scheduled tasks, workspaces, Discuss, popup windows, OpenCode Auto mode and the `@` search filters ([#1477](https://github.com/cuonghuunguyen/claude-code-ui/issues/1477)).
- The Assistant lists, searches and reads sessions, usage and git of projects on Sides ([#1350](https://github.com/cuonghuunguyen/claude-code-ui/issues/1350), [#1352](https://github.com/cuonghuunguyen/claude-code-ui/issues/1352)).
- Claude Opus 5.6 in the model picker (Claude Agent SDK 0.3.358).

### Changed

- **Desktop app**: built with Electron instead of Tauri. The builds up to 1.11.1 cannot update to it: uninstall the old app and install the new one once.
- MCP sign-in from a browser on another machine finishes by itself when claude-ui is opened over HTTPS: no address to paste. Pasting still works ([#1440](https://github.com/cuonghuunguyen/claude-code-ui/issues/1440)).
- MCP, skill and plugin switches change at the click; the save runs in the background, and a failed one moves the switch back and says why ([#54](https://github.com/cuonghuunguyen/claude-code-ui/issues/54)).
- The first message of a new session needs one round trip instead of two to four ([#813](https://github.com/cuonghuunguyen/claude-code-ui/issues/813)).
- Streaming stays as fast in a long session as in a short one ([#1169](https://github.com/cuonghuunguyen/claude-code-ui/issues/1169), [#1170](https://github.com/cuonghuunguyen/claude-code-ui/issues/1170)).
- The first page load has only the English texts; another language loads when it is in use ([#1326](https://github.com/cuonghuunguyen/claude-code-ui/issues/1326)).
- The user docs cover the features since 1.8.0, and the Vietnamese pages match the English ones ([#1476](https://github.com/cuonghuunguyen/claude-code-ui/issues/1476)).

### Fixed

- Desktop app: an update on Windows failed while a session was open, and an update could end in "web app not built".
- OpenCode 2: a session with 100 or more messages opens again ([#1434](https://github.com/cuonghuunguyen/claude-code-ui/issues/1434)).
- OpenCode 2: the new session of a Quick compact shows the digest at once; before, the conversation looked lost ([#1435](https://github.com/cuonghuunguyen/claude-code-ui/issues/1435)).
- OpenCode 2: models of a provider in its config are always listed, also when it was added while the app runs ([#1436](https://github.com/cuonghuunguyen/claude-code-ui/issues/1436)).
- `/compact`, `/clear` and other commands that cost no context no longer run a Quick compact first on a cold session ([#1345](https://github.com/cuonghuunguyen/claude-code-ui/issues/1345)).
- A Docker Side reconnects after its container starts again, and open sessions of a Side show current content after a reconnect ([#331](https://github.com/cuonghuunguyen/claude-code-ui/issues/331), [#1340](https://github.com/cuonghuunguyen/claude-code-ui/issues/1340), [#1342](https://github.com/cuonghuunguyen/claude-code-ui/issues/1342)).
- Plugins Restart and closing an idle worker no longer stop a running background subagent without a word: they are refused with the reason ([#146](https://github.com/cuonghuunguyen/claude-code-ui/issues/146)).
- A message sent again after a dropped link while the session compacts is sent once ([#1303](https://github.com/cuonghuunguyen/claude-code-ui/issues/1303)).
- WSL: a session file left by a dead CLI no longer holds the prompt box after a reboot ([#117](https://github.com/cuonghuunguyen/claude-code-ui/issues/117)).

### Security

- OpenCode Auto mode: with OpenCode's `share: "auto"` (1.18.0 to 1.19.0) the app's hidden sessions, prompt included, were uploaded to OpenCode's share service. They no longer are ([#1244](https://github.com/cuonghuunguyen/claude-code-ui/issues/1244)).
- OpenCode Auto mode skips an instruction file that was swapped for a link out of the project ([#1246](https://github.com/cuonghuunguyen/claude-code-ui/issues/1246)).
- A password with a raw `/` in a URL is no longer shown in the MCP and Plugins dialogs and in error texts ([#312](https://github.com/cuonghuunguyen/claude-code-ui/issues/312)).
- Updated `parse5`, `es-toolkit` and `hono` to versions without their known vulnerabilities.

## 1.11.1 - 2026-12-21

### Fixed

- **Desktop app (macOS)**: the daemon no longer stops with exit code 1 after the first start of a downloaded DMG. Gatekeeper blocked node-pty's `pty.node` ("Apple could not verify pty.node"); the app now removes the download's quarantine flag from its own files on every start. Started from the DMG or Downloads, it asks to be moved to Applications.

## 1.11.0 - 2026-12-21

### Added

- **Assistant**: a built-in session that operates claude-ui for you. A pinned **Assistant** group in the sidebar (**+** starts a conversation), a round bubble at the bottom right (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>A</kbd>, setting **Assistant bubble**) that opens it over any page (**New conversation** and `/clear` stay inside it), and an engine and model picker (Claude or OpenCode). It lists projects and sessions, reads transcripts, git status and usage, starts, steers and manages sessions, watches them and is woken when one finishes, asks or fails, changes settings, projects, worktrees, Sides, mods, MCP servers and skills, reads the built-in docs, opens a Settings page or a session for you, checks your setup, reads the daemon log and drafts a redacted GitHub issue link. It has no access to a project until you approve it (Project settings **Assistant access**, or an Approve / Deny card; per provider on OpenCode). Sessions it drives show a **from Assistant** caption, a bot badge and an **Assistant** chip; requests of watched sessions are answered in its chat; **Watching N** lists and stops its watches. It works on many sessions or projects in one call, with one card where you untick rows, and on the projects and sessions of a Side ([#726](https://github.com/cuonghuunguyen/claude-code-ui/issues/726), [#1285](https://github.com/cuonghuunguyen/claude-code-ui/issues/1285), [#1286](https://github.com/cuonghuunguyen/claude-code-ui/issues/1286), [#1288](https://github.com/cuonghuunguyen/claude-code-ui/issues/1288), [#1289](https://github.com/cuonghuunguyen/claude-code-ui/issues/1289), [#1307](https://github.com/cuonghuunguyen/claude-code-ui/issues/1307), [#1308](https://github.com/cuonghuunguyen/claude-code-ui/issues/1308), [#1335](https://github.com/cuonghuunguyen/claude-code-ui/issues/1335)).
- **Desktop app (experimental)**: a Tauri app that opens the UI in its own window and runs its own daemon, with Node.js bundled, when none runs. Tray, `claude-ui://` links, self-update. Installers for Linux (AppImage, `.deb`), macOS (Apple silicon, Intel) and Windows (MSI, setup) on the release `desktop-v1.10.0`. The builds are unsigned and not tested by hand on every system ([#1297](https://github.com/cuonghuunguyen/claude-code-ui/issues/1297), [#1298](https://github.com/cuonghuunguyen/claude-code-ui/issues/1298), [#1299](https://github.com/cuonghuunguyen/claude-code-ui/issues/1299), [#1300](https://github.com/cuonghuunguyen/claude-code-ui/issues/1300), [#1301](https://github.com/cuonghuunguyen/claude-code-ui/issues/1301)).
- Thinking shows as a collapsed **Thinking** row with a preview and its duration, for Claude and OpenCode. Setting **Show thinking** (Settings › General › Timeline) ([#1311](https://github.com/cuonghuunguyen/claude-code-ui/issues/1311)).
- OpenCode sessions open the model, variant and agent pickers, settings and panels from slash commands: `/models`, `/variants` (`/effort`), `/agents`, `/sessions`, `/connect`, `/rename`, `/timeline`, `/thinking`, `/themes`, `/help`, `/diff`, `/open`, `/terminal`, `/mcps`, `/summarize`, `/copy`, `/export`, `/status`, `/fork`, `/share`, `/unshare` and `/timestamps`. A command that is not available is greyed out with the reason ([#1310](https://github.com/cuonghuunguyen/claude-code-ui/issues/1310)).
- OpenCode 2 model picker lists the models of providers a project defines in its `opencode.json` ([#1309](https://github.com/cuonghuunguyen/claude-code-ui/issues/1309)).
- `claude-ui launcher install|uninstall|status [--json]` manages the launcher shortcut from the command line, without a running daemon ([#1152](https://github.com/cuonghuunguyen/claude-code-ui/issues/1152)).
- An agent can open a terminal in the Terminal panel (`terminal_open`) and close the ones it opened (`terminal_close`) ([#1328](https://github.com/cuonghuunguyen/claude-code-ui/issues/1328)).
- A Claude turn that a quit of claude-ui ended shows as **Interrupted** after the next start: sidebar marker, a dock above the prompt box with **Resume** and **Dismiss**, and a toast listing every interrupted session ([#1287](https://github.com/cuonghuunguyen/claude-code-ui/issues/1287)).
- A session in a Popup window shows the side and bottom panels (Changes, Files, Git graph, Plan, Terminal, Artifacts) for that session ([#1265](https://github.com/cuonghuunguyen/claude-code-ui/issues/1265)).

### Changed

- An Aside opens in a Popup window by default on a screen of 768 px or wider; the floating box stays for a phone, a blocked popup and a popup window ([#1264](https://github.com/cuonghuunguyen/claude-code-ui/issues/1264)).
- Show thinking is off by default: the timeline hides thinking rows until you turn the setting on.
- The Files, Graph and Terminal actions of the New session tab act for its picked project ([#1278](https://github.com/cuonghuunguyen/claude-code-ui/issues/1278)).
- Sidebar session rows mount their menus on first open: about half the DOM nodes per row, a lighter page with many sessions ([#1156](https://github.com/cuonghuunguyen/claude-code-ui/issues/1156)).
- The first page load is lighter again: the guide tour, the Mermaid block and the zip library load on first use ([#1324](https://github.com/cuonghuunguyen/claude-code-ui/issues/1324)).

### Fixed

- An OpenCode Fork or subagent reply streams inside its card instead of below it ([#1261](https://github.com/cuonghuunguyen/claude-code-ui/issues/1261)).
- The "Not compacted" reasons of Quick compact are translated, and a resend after a dropped link is not sent twice ([#1188](https://github.com/cuonghuunguyen/claude-code-ui/issues/1188)).
- A click on a breadcrumb folder reveals and focuses it also when the Files tree shows late ([#1155](https://github.com/cuonghuunguyen/claude-code-ui/issues/1155)).
- The create-worktree dialog puts the caret in its input on open ([#1154](https://github.com/cuonghuunguyen/claude-code-ui/issues/1154)).

## 1.10.0 - 2026-12-17

### Added

- Popup window: **↗** on a pane header, dock tab, main tab or Aside, **Open in popup window** in the tab menu, or dragging a tab out of the window opens it in its own browser window without a tab strip. It survives a reload or close of the main window; **↙** returns the pane, **X** closes it. Size is remembered per kind; **Popup window** is a home for a kind in the area menu and the palette ([#1243](https://github.com/cuonghuunguyen/claude-code-ui/issues/1243)).
- OpenCode sessions get Auto mode: a classifier model decides each permission ask (setting **Auto mode classifier model**; empty = the session's model). A block names one of ten policy categories, shows no card and the turn goes on; unsure or a failed call shows the normal card. After 3 blocks in a row or 20 in total the session switches to Edit. The classifier reads the project's `AGENTS.md` and `CLAUDE.md` as context ([#1195](https://github.com/cuonghuunguyen/claude-code-ui/issues/1195), [#1208](https://github.com/cuonghuunguyen/claude-code-ui/issues/1208), [#1213](https://github.com/cuonghuunguyen/claude-code-ui/issues/1213)).
- OpenCode auto mode options in Settings › Engines › OpenCode auto mode: allow, block and environment rules, **Replace the default rules**, **Never decide** and **Decide only** permission names, and **When the classifier is unsure** (**Ask** or **Block**) ([#1234](https://github.com/cuonghuunguyen/claude-code-ui/issues/1234)).
- OpenCode auto mode decision log with your answers as labels (setting on by default, size limit in MB), and the commands `/auto-mode-eval` (replay logged cases with the current rules) and `/auto-mode-improve` (suggest rule changes from your overrides) ([#1205](https://github.com/cuonghuunguyen/claude-code-ui/issues/1205)).
- **Run in background** works on a running model Bash call of an OpenCode session (OpenCode 2; OpenCode 1 with bash or zsh, not on Windows) ([#1242](https://github.com/cuonghuunguyen/claude-code-ui/issues/1242)).
- A running Claude turn continues after the daemon crashes, is killed or restarts: the new daemon reattaches to the same Claude CLI and a pending permission request is asked again. **Update and restart** no longer waits for such turns ([#1217](https://github.com/cuonghuunguyen/claude-code-ui/issues/1217)).
- **Discuss** and "I'll be back" work on the sessions of a Side ([#1222](https://github.com/cuonghuunguyen/claude-code-ui/issues/1222)).

### Changed

- Claude sessions run on Claude Agent SDK 0.3.347 ([#1257](https://github.com/cuonghuunguyen/claude-code-ui/issues/1257)).
- On reconnect the current state shows first and missed events apply at once instead of trickling in; a **Syncing…** indicator shows while a longer catch-up runs ([#1192](https://github.com/cuonghuunguyen/claude-code-ui/issues/1192)).
- Pane resize handles show nothing at rest and a thin line on hover, drag and keyboard focus ([#1221](https://github.com/cuonghuunguyen/claude-code-ui/issues/1221)).
- Mermaid diagrams: a trackpad or wheel scrolls the page over an inline diagram, a pinch zooms smoothly about the pointer, and in fullscreen two fingers pan and the mouse wheel zooms ([#1249](https://github.com/cuonghuunguyen/claude-code-ui/issues/1249)).

### Fixed

- OpenCode model lists reload after OpenCode's server ends or restarts on its own ([#1196](https://github.com/cuonghuunguyen/claude-code-ui/issues/1196)).
- OpenCode **Default** model shows the configured model when several providers are connected, and the model OpenCode itself picks when none is configured ([#1212](https://github.com/cuonghuunguyen/claude-code-ui/issues/1212), [#1220](https://github.com/cuonghuunguyen/claude-code-ui/issues/1220)).
- The OpenCode model picker no longer keeps the previous project's **Default** row after a project switch, and the new-session tab keeps the picked folder's own model list ([#1214](https://github.com/cuonghuunguyen/claude-code-ui/issues/1214), [#1218](https://github.com/cuonghuunguyen/claude-code-ui/issues/1218)).
- **Load anyway** on a large Changes diff no longer blocks the page; only the lines near the view are drawn and the last line is reachable ([#1160](https://github.com/cuonghuunguyen/claude-code-ui/issues/1160)).
- A Side opened directly keeps its own app name and machine label after settings sync ([#1248](https://github.com/cuonghuunguyen/claude-code-ui/issues/1248)).
- A pane link opened in a new tab no longer shows a "reading request" error; a session subscribe before the first connection no longer throws.
- A task a resumed Claude CLI closes no longer keeps the session working ([#1257](https://github.com/cuonghuunguyen/claude-code-ui/issues/1257)).

## 1.9.0 - 2026-12-09

### Added

- Quick compact on a cold cache: a prompt to an idle session whose prompt cache has likely expired (1 hour on a subscription, 5 minutes with an API key), with context over 70 %, can compact in place first. Setting **Quick compact on a cold cache**; on **Ask**, a choice "Cache expired. Quick compact first?" with **Compact and send** and **Send** shows above the prompt box. The prompt is always sent, also when the compact is refused or fails. Claude Code, and OpenCode 1 with an Anthropic model ([#1178](https://github.com/cuonghuunguyen/claude-code-ui/issues/1178)).
- Files: **Download** in the file tree menu saves a folder of an SSH or container Side as `<folder>.zip` (limit 512 MiB, 10,000 entries) ([#1180](https://github.com/cuonghuunguyen/claude-code-ui/issues/1180)).
- Mermaid diagrams on a touch screen: one finger scrolls the page, two fingers move and zoom the diagram; in fullscreen one finger moves it, two fingers zoom, a double tap zooms to 2x and back ([#1164](https://github.com/cuonghuunguyen/claude-code-ui/issues/1164)).

### Changed

- The web UI is a Svelte 5 app; the React app is removed. Same screens and features, fewer long tasks while streaming and a faster cached reload ([#1153](https://github.com/cuonghuunguyen/claude-code-ui/issues/1153)).
- Graph commit files, the Timeline compare viewer and Edit / Write tool cards show a **Large diff** notice with **Load anyway** for a diff over 1,000 changed lines, as the Changes tab does ([#1158](https://github.com/cuonghuunguyen/claude-code-ui/issues/1158)).
- The **Run session in** picker of a new session reads **Create worktree** ([#1173](https://github.com/cuonghuunguyen/claude-code-ui/issues/1173)).
- Tab menus (group chip menu, phone tab select) show the status icon without the word running ([#1181](https://github.com/cuonghuunguyen/claude-code-ui/issues/1181)).
- Endless animations run at 25 fps; the sidebar search keeps keys responsive.

### Fixed

- The Changes tab stays responsive with thousands of changed files and large rewritten files; a diff over 1,000 changed lines shows **Large diff** ([#1157](https://github.com/cuonghuunguyen/claude-code-ui/issues/1157)).
- Long sessions stay fast while a reply streams: the Changes list is no longer rebuilt from the whole session on every update ([#1159](https://github.com/cuonghuunguyen/claude-code-ui/issues/1159)).
- With several session tabs, Esc stops only the shown tab's turn; a hover card closes when its tab is hidden ([#1163](https://github.com/cuonghuunguyen/claude-code-ui/issues/1163)).
- A focused text field leaving the timeline no longer throws a page error ([#1162](https://github.com/cuonghuunguyen/claude-code-ui/issues/1162)).
- The group chip menu shows the full host badge of a Side instead of clipping it ([#1179](https://github.com/cuonghuunguyen/claude-code-ui/issues/1179)).
- Markdown images with an absolute path outside the project load, from the session's uploads folder or Claude's scratchpad.
- A custom app icon shows in the browser tab.
- A file visualization no longer reloads on every session event.

### Security

- Dependencies updated to patched versions: cross-spawn, undici, ws, @modelcontextprotocol/sdk, dompurify, zod, body-parser, hono, @hono/node-server, qs, ip-address, systeminformation, vite (8.3.8), esbuild, minimatch.

## 1.8.0 - 2026-12-03

### Added

- Discussion mode: **Discuss** on a reply (chip) or on a selected text opens a Point, a side Aside that quotes it. **Done** writes an editable outcome. **End discussion** sends the outcomes of all Points to the agent as one turn (queued while the agent is busy; a normal message in the main chat also ends it); **Cancel discussion** removes all Points. **Edit outcome** after the send, then **Send update**, changes an outcome later. Open Discussions are listed in the reply panel and on the **Focus** page ([#1117](https://github.com/cuonghuunguyen/claude-code-ui/issues/1117), [#1138](https://github.com/cuonghuunguyen/claude-code-ui/issues/1138)).
- Inline tasks run in the background: a `run_in_background` task returns at once and its result arrives as a notice; the agent reads progress and stops a run with `inline_task_output` and `inline_task_stop`. Background tasks are listed under **Inline tasks** in the status bar list. Works on Claude, OpenCode 1 and OpenCode 2. On Claude, a running foreground task moves to the background with **Run in background** or Ctrl+Shift+B, or after 10 minutes ([#1075](https://github.com/cuonghuunguyen/claude-code-ui/issues/1075)).
- **Open file by path…** (command palette, New session tab) opens any absolute path in a file tab, also outside the project: a file outside the allowed folders opens read-only after a confirm, until claude-ui restarts, in a browser on the computer that runs claude-ui. `claude-ui open <file|folder>` opens a file in the running app, or asks to add a folder as a project ([#1112](https://github.com/cuonghuunguyen/claude-code-ui/issues/1112)).
- Project picker: **New project** (creates a folder, optional git init) and **Clone repository** (URL, parent folder, progress, **Cancel**), on this computer and on Sides ([#1018](https://github.com/cuonghuunguyen/claude-code-ui/issues/1018)).
- Files: an `.html` file has a **Source** and **Preview** toggle, per tab, also on Sides ([#1020](https://github.com/cuonghuunguyen/claude-code-ui/issues/1020)).
- Files: **Download** in the file tree menu for a file of an SSH or container Side.
- Markdown: `<details>` renders as a collapsible card in replies and in the Markdown preview; Claude and OpenCode now answer first by default ([#1052](https://github.com/cuonghuunguyen/claude-code-ui/issues/1052)).
- New session: the project chip popup has a search field (name, path, Side) ([#1017](https://github.com/cuonghuunguyen/claude-code-ui/issues/1017)).
- Artifact preview works for sessions on WSL, Docker and SSH Sides ([#336](https://github.com/cuonghuunguyen/claude-code-ui/issues/336)).
- OpenCode 1: subagents can run in the background ([#1014](https://github.com/cuonghuunguyen/claude-code-ui/issues/1014)).
- Recommendations: **Quick compact** after a long context, and **Run in terminal** after copying from a second shell block ([#1015](https://github.com/cuonghuunguyen/claude-code-ui/issues/1015)).
- Launcher opens the installed app (PWA) instead of a browser tab when claude-ui is installed as an app ([#1016](https://github.com/cuonghuunguyen/claude-code-ui/issues/1016)).
- Open in app, Reveal and Open with Default App show in every paired browser ([#1021](https://github.com/cuonghuunguyen/claude-code-ui/issues/1021)).
- Visualize: a `visualize` block can use a built-in component kit: cards, callout, badge, list, table, matrix, stat, progress, steps, bar, line and donut charts (tooltip on hover, tap and keyboard focus) and diff. The kit follows the theme; bad JSON in a component shows an error box with the reason; **Download** keeps the kit. Works on Claude and OpenCode ([#1146](https://github.com/cuonghuunguyen/claude-code-ui/issues/1146)).
- Session search: `@` in **Search sessions** lists the filters project, side, branch, engine and status, then their values; a picked value becomes a chip. Different filters combine with AND, values of one filter with OR; `@project=my-app` typed by hand still works. `/resume` fills a project chip ([#1134](https://github.com/cuonghuunguyen/claude-code-ui/issues/1134)).

### Changed

- Settings: 11 groups under 4 headings (App, Sessions, Integrations, System). Tuning settings are removed and fixed: terminal position, inline task max turns, orchestration limits, git scan limits, Sides keep-running time. A few rarely used options sit under **Advanced**. An old remembered group opens the group that holds it now ([#1078](https://github.com/cuonghuunguyen/claude-code-ui/issues/1078)).
- Quick compact keeps the session id on Claude Code and on OpenCode 1. With OpenCode 2 (and OpenCode 1 when in place is not possible) the source session is archived beside the new one, after a running background task ends; Quick compact is refused while a turn runs ([#1019](https://github.com/cuonghuunguyen/claude-code-ui/issues/1019), [#1116](https://github.com/cuonghuunguyen/claude-code-ui/issues/1116)).
- Sidebar filter **Needs attention** also lists unread finished and failed sessions, and keeps every project listed ([#1115](https://github.com/cuonghuunguyen/claude-code-ui/issues/1115)).
- Focus: recent context shows the last two call descriptions, a turn summary and the last paragraph, and never the waiting question ([#1118](https://github.com/cuonghuunguyen/claude-code-ui/issues/1118)).
- Tab strip: one group per merged project across Sides, with a Side badge in place of each tab icon; the classic sidebar layout shows the Side as a badge ([#1051](https://github.com/cuonghuunguyen/claude-code-ui/issues/1051)).
- Shake to locate also reveals the active session row in the sidebar.
- A coordinator's question no longer blocks its turn; the answer reaches it later as a new prompt ([#851](https://github.com/cuonghuunguyen/claude-code-ui/issues/851), [#1077](https://github.com/cuonghuunguyen/claude-code-ui/issues/1077)).
- **Clean up** keeps a worktree and worker while its worker tree is busy ([#663](https://github.com/cuonghuunguyen/claude-code-ui/issues/663)).
- Opening a session on a folder starts fewer git processes; the Changes panel reads `git.diff` once when you switch repository; scrolling the Graph commit list and session events re-render less ([#1114](https://github.com/cuonghuunguyen/claude-code-ui/issues/1114), [#1121](https://github.com/cuonghuunguyen/claude-code-ui/issues/1121), [#1132](https://github.com/cuonghuunguyen/claude-code-ui/issues/1132), [#1131](https://github.com/cuonghuunguyen/claude-code-ui/issues/1131)).

### Fixed

- Quick compact in place keeps the session listed when the digest is over 64 KB; focus stays in the prompt box after Quick compact, so the next prompt does not rename the session ([#1129](https://github.com/cuonghuunguyen/claude-code-ui/issues/1129), [#1071](https://github.com/cuonghuunguyen/claude-code-ui/issues/1071)).
- OpenCode: an agent's ask rule after its deny no longer overrides **Always allow**; exceptions after a deny on `*` or a wildcard keep their order; **Always allow** sends only its own new rule ([#713](https://github.com/cuonghuunguyen/claude-code-ui/issues/713), [#714](https://github.com/cuonghuunguyen/claude-code-ui/issues/714), [#1057](https://github.com/cuonghuunguyen/claude-code-ui/issues/1057), [#1063](https://github.com/cuonghuunguyen/claude-code-ui/issues/1063)).
- OpenCode 2: a late `/redo` or `/undo` event of your own is not taken for an external revert ([#1108](https://github.com/cuonghuunguyen/claude-code-ui/issues/1108)); a wake of the event stream while it connects is no longer lost.
- OpenCode 1: an inline task asks before a granted `Bash` or edit step in **Ask before edits** ([#1098](https://github.com/cuonghuunguyen/claude-code-ui/issues/1098)).
- OpenCode: the permission card, the Stop label and the working placeholder name OpenCode on OpenCode sessions ([#1102](https://github.com/cuonghuunguyen/claude-code-ui/issues/1102)).
- Edit Commit Message: a refused reword names the leftover `amend!` commit and how to drop it, and names `rebase --abort` when a rebase stays open ([#1065](https://github.com/cuonghuunguyen/claude-code-ui/issues/1065), [#1067](https://github.com/cuonghuunguyen/claude-code-ui/issues/1067)).
- Run in terminal starts one shell, not two.
- Windows: Reveal and Open with Default App show the Explorer window; inline visualization files with a drive path are written correctly ([#807](https://github.com/cuonghuunguyen/claude-code-ui/issues/807)).

## 1.7.0 - 2026-11-26

### Added

- Quick compact: **Quick compact** in the session menu, or `/quick-compact` alone in the prompt box, digests a session into a new one without a model call (Claude Code, OpenCode 1 and OpenCode 2). The new session keeps the Engine, model and effort; its first message is a folded digest card that links to the source. A small model condenses the oldest part only when the digest is over 30 % of the context window ([#987](https://github.com/cuonghuunguyen/claude-code-ui/issues/987)).
- Addons: capability `ui.effect` draws an addon page in a sandboxed frame over a part of the app that does not scroll, or over the window; it gets the size, state and public attributes, never content. The approval card lists it as **Draws on** ([#1009](https://github.com/cuonghuunguyen/claude-code-ui/issues/1009)).
- A project remembers the Engine, model and effort of its last session for the next new session. Order: your pick, the Project override, the project's last choice, the global last Engine.

### Changed

- Addons dialog: the **Enabled** and **Dev mode** switches have text labels, and a long description shows two lines with **Show more**.

### Fixed

- Quick compact works for projects in a deep folder path, and its progress toast ends with the run ([#987](https://github.com/cuonghuunguyen/claude-code-ui/issues/987)).

## 1.6.0 - 2026-11-25

### Added

- OpenCode: `/clear`, `/new` and `/reset` start a new session with the model, agent, permission mode and effort of the old one; the old session stays in the list ([#972](https://github.com/cuonghuunguyen/claude-code-ui/issues/972)).
- OpenCode 2: a subagent card shows the steps of the subagent, including its permission asks, stays running until OpenCode ends it, and **Stop agent** interrupts it; its background commands show in **Shells** ([#975](https://github.com/cuonghuunguyen/claude-code-ui/issues/975), [#977](https://github.com/cuonghuunguyen/claude-code-ui/issues/977)).
- OpenCode: inline task steps and the **Denied** mark stay after a reload ([#980](https://github.com/cuonghuunguyen/claude-code-ui/issues/980)).
- OpenCode 2: the todo list shows in the todo dock, live and in history ([#974](https://github.com/cuonghuunguyen/claude-code-ui/issues/974)).
- OpenCode 2: question forms have typed fields (date, date and time, email, URL, number, range and more) with an error line and a blocked **Submit** until valid; a form from an MCP server reaches the right session ([#976](https://github.com/cuonghuunguyen/claude-code-ui/issues/976)).
- OpenCode: a retry line shows the link that OpenCode gives with the reason (OpenCode 1) ([#982](https://github.com/cuonghuunguyen/claude-code-ui/issues/982)).
- OpenCode: after a provider usage or rate limit, the session continues when the limit resets, at most 3 tries ([#973](https://github.com/cuonghuunguyen/claude-code-ui/issues/973)).
- OpenCode: `@` in the prompt box lists the subagents; a mentioned subagent gets the task ([#983](https://github.com/cuonghuunguyen/claude-code-ui/issues/983)).
- OpenCode: the MCP dialog adds and removes servers of the user config next to the Project ones; Plugins uninstalls plugins of the user config ([#978](https://github.com/cuonghuunguyen/claude-code-ui/issues/978)).
- Commit message generator: **Settings › Git** picks Claude or OpenCode and the model of each; a Project can override them. When Claude is not logged in, OpenCode writes the message if its model is set ([#984](https://github.com/cuonghuunguyen/claude-code-ui/issues/984)).
- Sidebar: **Create worktree** for any Side of a merged repository group, from the group menu and from the main row of each Side ([#991](https://github.com/cuonghuunguyen/claude-code-ui/issues/991)).

### Changed

- Sidebar: rows show the branch only; the kind (main checkout or worktree) and the Side are icons, with the details in the tooltip. Main checkouts come first, and worktrees without sessions take one line ([#986](https://github.com/cuonghuunguyen/claude-code-ui/issues/986)).
- Sidebar: **Clean up** of a merged repository group covers the worktrees and workers of every Side, and the group menu has **Project settings** for each Side ([#986](https://github.com/cuonghuunguyen/claude-code-ui/issues/986)).
- The web app opens faster: **Find in files** loads when first opened, and the first load is about 30 KB smaller.

### Fixed

- OpenCode: **Stop** no longer leaves a question or permission card that nobody can answer and that blocks an OpenCode restart.

## 1.5.0 - 2026-11-23

### Added

- OpenCode 2: sessions run on the OpenCode 2 binary; the adapter follows the binary's version. They can be created, renamed, archived, deleted, rewound and asked an Aside; `/compact`, `/undo`, `/redo`, OpenCode commands, bash mode and questions work ([#863](https://github.com/cuonghuunguyen/claude-code-ui/issues/863), [#862](https://github.com/cuonghuunguyen/claude-code-ui/issues/862)).
- OpenCode: **MCP servers**, **Skills** and **Plugins** dialogs edit the project's `opencode.json`; a change saved while a session is busy applies when the folder is idle ([#864](https://github.com/cuonghuunguyen/claude-code-ui/issues/864), [#891](https://github.com/cuonghuunguyen/claude-code-ui/issues/891)).
- OpenCode: **Don't ask** mode, the configured default agent, and `/undo` puts the text back in the prompt box ([#865](https://github.com/cuonghuunguyen/claude-code-ui/issues/865)).
- OpenCode: the agent can start a **Fork** card; Local history keeps the content before the agent's edit ([#866](https://github.com/cuonghuunguyen/claude-code-ui/issues/866), [#885](https://github.com/cuonghuunguyen/claude-code-ui/issues/885)).
- OpenCode 2: provider login, **Shells** for background commands, forms with any field type, and the same inline tasks and claude-ui tools as OpenCode 1 ([#879](https://github.com/cuonghuunguyen/claude-code-ui/issues/879), [#922](https://github.com/cuonghuunguyen/claude-code-ui/issues/922), [#923](https://github.com/cuonghuunguyen/claude-code-ui/issues/923), [#863](https://github.com/cuonghuunguyen/claude-code-ui/issues/863)).
- OpenCode: inline visualizations draw, and `/visualize` is in the `/` popup ([#867](https://github.com/cuonghuunguyen/claude-code-ui/issues/867), [#930](https://github.com/cuonghuunguyen/claude-code-ui/issues/930)).
- Project settings: a Project sets its own Engine, model, effort, Permission mode, Claude account, inline task model, local history, Jira URL, email, ticket filter and branch template. The Label editor and the commit message instruction moved there; a Settings row that the current Project overrides is marked ([#894](https://github.com/cuonghuunguyen/claude-code-ui/issues/894), [#901](https://github.com/cuonghuunguyen/claude-code-ui/issues/901), [#902](https://github.com/cuonghuunguyen/claude-code-ui/issues/902)).
- Usage ring: shows the Project's own Claude account, with a chip and a Project switcher ([#900](https://github.com/cuonghuunguyen/claude-code-ui/issues/900)).
- Sidebar: one group per repository across Sides and clones, with a row per Side and worktree ([#591](https://github.com/cuonghuunguyen/claude-code-ui/issues/591)).
- Add-on themes: stable `data-part` elements to style, a per-mode background image with veil and panel alpha, select, slider and colour options, custom CSS variables, lifecycle attributes (`data-phase`, `data-just-finished`, `data-motion` …) ([#868](https://github.com/cuonghuunguyen/claude-code-ui/issues/868), [#870](https://github.com/cuonghuunguyen/claude-code-ui/issues/870)).
- Add-on themes: replace the loader, done icon, send icon and Thinking phrases; build on another theme; an add-on that needs a newer Claude UI shows why it is off ([#870](https://github.com/cuonghuunguyen/claude-code-ui/issues/870)).
- Add-on authoring: `claude-ui addon dev <path>` installs a local folder in Dev mode and reloads it on change; a preview page at `#/addon-preview` shows every part in every state; lint warnings for contrast, unknown parts, missing files and files over 256 KB ([#871](https://github.com/cuonghuunguyen/claude-code-ui/issues/871), [#957](https://github.com/cuonghuunguyen/claude-code-ui/issues/957), [#949](https://github.com/cuonghuunguyen/claude-code-ui/issues/949)).
- Orchestration: the coordinator hears when a waiting worker goes quiet or its CLI closes ([#852](https://github.com/cuonghuunguyen/claude-code-ui/issues/852)).

### Changed

- Add-on theme CSS applies only while its theme is picked, in a cascade layer after the app styles, so it wins without `!important` ([#868](https://github.com/cuonghuunguyen/claude-code-ui/issues/868)).
- Add-on theme CSS that is broken or over the size cap is ignored instead of leaking into other themes; keyframe, counter-style and palette names are renamed per theme ([#938](https://github.com/cuonghuunguyen/claude-code-ui/issues/938), [#939](https://github.com/cuonghuunguyen/claude-code-ui/issues/939)).
- Project settings save only the edited Project ([#903](https://github.com/cuonghuunguyen/claude-code-ui/issues/903)).
- Jira tokens are saved per site and shared by the Projects on it ([#894](https://github.com/cuonghuunguyen/claude-code-ui/issues/894), [#915](https://github.com/cuonghuunguyen/claude-code-ui/issues/915)).
- Inline task: runs no hooks when the session turned hooks off; a Bash deny hook of the parent also denies inside it; steps stay after a daemon restart; a denied step shows **Denied** ([#857](https://github.com/cuonghuunguyen/claude-code-ui/issues/857)).
- OpenCode 1 on a database that OpenCode 2 created says so and how to recover ([#874](https://github.com/cuonghuunguyen/claude-code-ui/issues/874)).

### Fixed

- OpenCode: an undone and redone prompt is shown once and not sent again at a reconnect ([#920](https://github.com/cuonghuunguyen/claude-code-ui/issues/920)).
- OpenCode: a late update of an earlier message no longer switches the agent back after a switch to Plan ([#905](https://github.com/cuonghuunguyen/claude-code-ui/issues/905)).
- OpenCode: sessions show in the list after a restart when the last session was Claude ([#862](https://github.com/cuonghuunguyen/claude-code-ui/issues/862)).
- OpenCode: changing the binary path refreshes the session list and the status ([#880](https://github.com/cuonghuunguyen/claude-code-ui/issues/880)).
- OpenCode: an Aside left open by a stopped daemon is deleted at the next start; errors keep their code when the server is down ([#944](https://github.com/cuonghuunguyen/claude-code-ui/issues/944), [#907](https://github.com/cuonghuunguyen/claude-code-ui/issues/907), [#945](https://github.com/cuonghuunguyen/claude-code-ui/issues/945)).
- Aside: a refused `/btw` no longer leaves its text in the message box ([#908](https://github.com/cuonghuunguyen/claude-code-ui/issues/908)).
- Project settings (Jira): a refused URL keeps the input and gives its own reason; clearing a shared token asks first ([#912](https://github.com/cuonghuunguyen/claude-code-ui/issues/912), [#913](https://github.com/cuonghuunguyen/claude-code-ui/issues/913), [#914](https://github.com/cuonghuunguyen/claude-code-ui/issues/914)).
- A Project's own Claude account no longer writes the global plan meter; its CLIs, models and commit message use that account ([#900](https://github.com/cuonghuunguyen/claude-code-ui/issues/900)).
- Visualize images and files load from the session's Side.
- claude-ui starts again with the bundled JSON-with-comments parser.
- Worker waiting on a Monitor is no longer closed by the daemon when the Monitor expires ([#852](https://github.com/cuonghuunguyen/claude-code-ui/issues/852)).

## 1.4.0 - 2026-11-19

### Added

- Agent terminal access: the session agent can list, read and run commands in the project's open terminals. Secrets in the output are hidden ([#709](https://github.com/cuonghuunguyen/claude-code-ui/issues/709)).
- Terminal: selected output goes to the chat from a floating menu and the context menu **Add to chat** ([#710](https://github.com/cuonghuunguyen/claude-code-ui/issues/710)).
- Diff and editor: selected text shows an **Add to chat** / **Quote** menu ([#706](https://github.com/cuonghuunguyen/claude-code-ui/issues/706)).
- Files: drag files and folders from the Files tree into a prompt box; multi-select rows; folders get **Add to prompt** ([#707](https://github.com/cuonghuunguyen/claude-code-ui/issues/707)). Several selected rows move or copy onto a folder after one confirm ([#757](https://github.com/cuonghuunguyen/claude-code-ui/issues/757)).
- Inline task: the agent runs a mid-size task as one call on a small model, shown as a collapsible card ([#734](https://github.com/cuonghuunguyen/claude-code-ui/issues/734)). A denied step shows its reason; Stop ends a waiting inline task ([#791](https://github.com/cuonghuunguyen/claude-code-ui/issues/791)).
- Fork subagents: a fork shows as a **Fork** card with collapsed steps. Settings can turn forking off ([#718](https://github.com/cuonghuunguyen/claude-code-ui/issues/718)).
- Math: `\( \)` and `\[ \]` formulas render in chat ([#798](https://github.com/cuonghuunguyen/claude-code-ui/issues/798)).
- Always allow: on a tool call that auto mode denied, **Allow and retry** and **Always allow** save the rule for the session or project ([#711](https://github.com/cuonghuunguyen/claude-code-ui/issues/711), [#756](https://github.com/cuonghuunguyen/claude-code-ui/issues/756)).
- Git graph: **New Tag…** (with signing) and **Remove Tag…** (opt-in remote delete) ([#666](https://github.com/cuonghuunguyen/claude-code-ui/issues/666)). **Compare with Local**, **Compare Before with Local** and **Edit Commit Message** (amend or rebase) ([#667](https://github.com/cuonghuunguyen/claude-code-ui/issues/667)).
- Git graph: the commit list width is resizable.
- Session: **Run in terminal** button on shell code blocks.
- Inline visualizations: fullscreen view and standalone download.
- Add-ons: install from git subfolders with a picker.
- Aside popup: resizes from every edge and corner, opens larger.
- Neon: cyberpunk colour theme with a **Rain** switch and a **Light rain** option.
- Settings › About: export and clear this browser's logs.

### Changed

- Changes: **Generate commit message** answers in about 5 s instead of 20 s, with an optional warm process ([#668](https://github.com/cuonghuunguyen/claude-code-ui/issues/668), [#758](https://github.com/cuonghuunguyen/claude-code-ui/issues/758)).
- Opening a session shows a skeleton of the session layout until it loads ([#774](https://github.com/cuonghuunguyen/claude-code-ui/issues/774)).
- A reloaded page shows the cached session at once and resumes incrementally ([#771](https://github.com/cuonghuunguyen/claude-code-ui/issues/771)).
- The entry chunk is 69% smaller: dialogs, panels, diffs and markdown plugins load on first use ([#775](https://github.com/cuonghuunguyen/claude-code-ui/issues/775)).
- Reconnect: the visible tab catches up first, only changed session rows are fetched, and a phone stays connected with hundreds of sessions ([#767](https://github.com/cuonghuunguyen/claude-code-ui/issues/767), [#760](https://github.com/cuonghuunguyen/claude-code-ui/issues/760)).
- Workers: permission requests and questions go straight to you, not to the coordinator ([#835](https://github.com/cuonghuunguyen/claude-code-ui/issues/835)). Auto-mode workers write their scratch folder without a prompt ([#755](https://github.com/cuonghuunguyen/claude-code-ui/issues/755)).
- Default mode, plan folders and skill overrides use the local settings file Claude Code reads, also in a linked worktree ([#763](https://github.com/cuonghuunguyen/claude-code-ui/issues/763)).

### Fixed

- Chat replies show markdown images, not only their alt text.
- Chat math renders once, with KaTeX fonts; math and mermaid keep their height while loading ([#790](https://github.com/cuonghuunguyen/claude-code-ui/issues/790)).
- Inline visualizations: in Ask and Plan mode a visualization draws without a Write permission prompt ([#807](https://github.com/cuonghuunguyen/claude-code-ui/issues/807)).
- Inline visualizations stay inside a narrow (phone) frame.
- A first send repeated after a lost reply no longer creates a second session or message ([#838](https://github.com/cuonghuunguyen/claude-code-ui/issues/838)).
- A subagent hand-back no longer blocks the prompt ([#130](https://github.com/cuonghuunguyen/claude-code-ui/issues/130)).
- Stop generating and Clean up cancel on the Side that runs the job ([#818](https://github.com/cuonghuunguyen/claude-code-ui/issues/818)).
- A full transcript scan no longer blocks the daemon ([#837](https://github.com/cuonghuunguyen/claude-code-ui/issues/837), [#836](https://github.com/cuonghuunguyen/claude-code-ui/issues/836)).
- A Session opened while the reconnect queue waited keeps its hold ([#819](https://github.com/cuonghuunguyen/claude-code-ui/issues/819)).
- Git graph branch popup works in WebKit; Escape on a phone returns to the list ([#777](https://github.com/cuonghuunguyen/claude-code-ui/issues/777), [#787](https://github.com/cuonghuunguyen/claude-code-ui/issues/787)).
- No CSP error for the KaTeX font on page load ([#799](https://github.com/cuonghuunguyen/claude-code-ui/issues/799)).
- Changes: the file list fills the panel height.

## 1.3.0 - 2026-11-14

### Added

- OpenCode engine: a session can run on [OpenCode](https://opencode.ai) instead of Claude. The new-session tab has an **Engine** chip, the sidebar tags OpenCode sessions, and the UI is the same: prompt, steering, permissions, questions, Rewind, Aside, slash commands, `/compact`, `/undo`, `/redo`, orchestration as coordinator or worker, and SSH, WSL and Docker Sides. Settings › OpenCode sets the binary and restarts the server ([#654](https://github.com/cuonghuunguyen/claude-code-ui/issues/654), [#655](https://github.com/cuonghuunguyen/claude-code-ui/issues/655), [#656](https://github.com/cuonghuunguyen/claude-code-ui/issues/656), [#658](https://github.com/cuonghuunguyen/claude-code-ui/issues/658), [#665](https://github.com/cuonghuunguyen/claude-code-ui/issues/665)).
- OpenCode: Settings › OpenCode › Providers connects and disconnects providers (API key, OAuth, plugin login) ([#657](https://github.com/cuonghuunguyen/claude-code-ui/issues/657)).
- OpenCode: the model picker lists every model OpenCode can run, has a search field from 8 models, reports a failed list with **Retry** and links to **Connect a provider…** ([#679](https://github.com/cuonghuunguyen/claude-code-ui/issues/679), [#680](https://github.com/cuonghuunguyen/claude-code-ui/issues/680)).
- OpenCode: an agent chooser (Build, Plan, custom agents) next to the permission chooser. Shift+Tab cycles the agents ([#684](https://github.com/cuonghuunguyen/claude-code-ui/issues/684)).
- OpenCode: new sessions use **Use OpenCode config** as permission mode: the OpenCode defaults, `opencode.json` and the agent decide ([#705](https://github.com/cuonghuunguyen/claude-code-ui/issues/705)).
- OpenCode: a retry of a busy or rate-limited model shows the reason and a countdown in place of Thinking ([#683](https://github.com/cuonghuunguyen/claude-code-ui/issues/683)).
- Find in files: **Ctrl+Shift+F** (Cmd+Shift+F) searches file contents with regex, file globs, ignored files and context lines. Selected text prefills the query ([#649](https://github.com/cuonghuunguyen/claude-code-ui/issues/649)).
- Find in files: **Replace** rewrites the checked matches, with a per-match preview, skipped files for stale or unsaved files, and one-step Undo ([#650](https://github.com/cuonghuunguyen/claude-code-ui/issues/650)).
- Inline visualizations: Claude draws charts, diagrams and small interactive widgets in its replies. Settings › Sessions › Chat › **Inline visualizations** turns it off. Works on Docker, WSL and SSH Sides and with OpenCode ([#690](https://github.com/cuonghuunguyen/claude-code-ui/issues/690), [#693](https://github.com/cuonghuunguyen/claude-code-ui/issues/693)).
- I'll be back: a button on a finished reply marks it for later. The session writes a short brief, you can add a note and a reminder, and the Focus page lists the marks under **Come back to** ([#622](https://github.com/cuonghuunguyen/claude-code-ui/issues/622)).
- Changes: **Commit** the checked files, with **Amend** and **Commit and Push** ([#566](https://github.com/cuonghuunguyen/claude-code-ui/issues/566)). **Generate commit message** writes the message for the checked files, with a global and a per-project instruction ([#559](https://github.com/cuonghuunguyen/claude-code-ui/issues/559)).
- Changes: **Rollback** of checked files and single hunks ([#558](https://github.com/cuonghuunguyen/claude-code-ui/issues/558)).
- Git: **Merge** and **Rebase** from the branch menu, and a conflict banner with **Resolve with Claude**, **Continue** and **Abort** ([#560](https://github.com/cuonghuunguyen/claude-code-ui/issues/560)).
- Git: **New branch**, **Checkout** and **Smart checkout** from the Git graph branch menu ([#561](https://github.com/cuonghuunguyen/claude-code-ui/issues/561)).
- Git graph: the commit menu has Undo Commit, Revert, Cherry-Pick, Reset Current Branch to Here and **Copy Revision Number** ([#562](https://github.com/cuonghuunguyen/claude-code-ui/issues/562), [#670](https://github.com/cuonghuunguyen/claude-code-ui/pull/670)).
- Git graph: a branch popup with search and the branch actions replaces the branch filter list ([#671](https://github.com/cuonghuunguyen/claude-code-ui/issues/671)).
- Git graph: **Stashes**: stash, list, apply, pop and drop ([#563](https://github.com/cuonghuunguyen/claude-code-ui/issues/563)).
- Files: **Annotate** shows who changed each line and opens the commit in the Git graph ([#564](https://github.com/cuonghuunguyen/claude-code-ui/issues/564)).
- Local history: every file write is kept, and a **Timeline** under the file tree compares, restores, renames and deletes entries, next to the file's commits. Settings › Local history ([#565](https://github.com/cuonghuunguyen/claude-code-ui/issues/565)).
- Git: shortcuts for **Commit** (Alt+K) and **Push** (Alt+Shift+K), Mod+Enter in the commit box, Alt+M for Amend, and a folder checkbox in the Changes tree ([#702](https://github.com/cuonghuunguyen/claude-code-ui/pull/702)).
- Files: copy, cut, paste and drag and drop of files and folders in the file tree, also across Sides ([#555](https://github.com/cuonghuunguyen/claude-code-ui/issues/555)).
- Settings › **Launcher**: saves the start options and creates an OS launcher shortcut ([#553](https://github.com/cuonghuunguyen/claude-code-ui/issues/553)).
- Claude account: **Log in…** from Settings or after a failed login runs the Claude CLI login in a terminal; token accounts switch from the usage ring or Settings ([#615](https://github.com/cuonghuunguyen/claude-code-ui/issues/615), [#616](https://github.com/cuonghuunguyen/claude-code-ui/issues/616)).
- Orchestration: Settings › Orchestration › **Keep coordinator cache warm** keeps the prompt cache of an idle coordinator warm while its workers run ([#730](https://github.com/cuonghuunguyen/claude-code-ui/pull/730)).
- Prompt: a file copied in Explorer or Finder and pasted or dropped in the prompt box is attached ([#613](https://github.com/cuonghuunguyen/claude-code-ui/issues/613)).
- Prompt: **Expand** turns a pasted-text chip into plain text, and Undo restores the chip. A copied token pasted back is inlined ([#620](https://github.com/cuonghuunguyen/claude-code-ui/issues/620)).
- Changes: **Add to prompt** adds a changed file to the prompt, and **Send selection to Claude** sends the selected diff lines ([#611](https://github.com/cuonghuunguyen/claude-code-ui/issues/611)).
- Changes: untracked files show a red **U** badge, apart from added files ([#610](https://github.com/cuonghuunguyen/claude-code-ui/issues/610)).
- Files: the file menus open a file or folder in the file manager, an editor or the default app. This works for a WSL daemon and WSL projects. Settings › Open in app sets your own editor command ([#612](https://github.com/cuonghuunguyen/claude-code-ui/issues/612), [#645](https://github.com/cuonghuunguyen/claude-code-ui/issues/645), [#646](https://github.com/cuonghuunguyen/claude-code-ui/issues/646)).
- Settings: **Test** checks a Claude token account ([#627](https://github.com/cuonghuunguyen/claude-code-ui/issues/627)).
- Settings › New sessions › **Default permission mode**: the mode of a new Claude session when the Claude settings set none. Default: auto.
- Git: Reset hard, Smart checkout, stash drop and Abort keep the replaced file text in the Timeline ([#606](https://github.com/cuonghuunguyen/claude-code-ui/issues/606)).
- SSH Sides: a macOS host installs from the bundle, like a Linux host, without npm ([#589](https://github.com/cuonghuunguyen/claude-code-ui/issues/589)).
- SSH Sides: commands on the host run with the environment of your login shell, so PATH entries from `~/.zprofile` and `~/.bashrc` apply ([#592](https://github.com/cuonghuunguyen/claude-code-ui/issues/592)).
- SSH Sides: a failed install shows one summary line in the sidebar and the npm output behind **Details**. **Open project** offers **Retry install** and **Check again** ([#617](https://github.com/cuonghuunguyen/claude-code-ui/issues/617), [#618](https://github.com/cuonghuunguyen/claude-code-ui/issues/618)).

### Changed

- Changes: the tab opens in **Uncommitted** when no default diff view is saved ([#669](https://github.com/cuonghuunguyen/claude-code-ui/pull/669)).
- SSH Sides: a Side attaches to a running Hub of a schema-compatible build without an install ([#619](https://github.com/cuonghuunguyen/claude-code-ui/issues/619)).
- SSH Sides: the **Details** of a failed Side stay open across **Retry**, and a setup error is not retried automatically ([#640](https://github.com/cuonghuunguyen/claude-code-ui/issues/640)).
- Git: a repository whose config points outside the allowed folders (`include.path`, `core.hooksPath` and similar) is refused ([#319](https://github.com/cuonghuunguyen/claude-code-ui/issues/319), [#323](https://github.com/cuonghuunguyen/claude-code-ui/issues/323)).
- Orchestration: workers in auto mode are no longer asked for git commands ([#628](https://github.com/cuonghuunguyen/claude-code-ui/issues/628)).
- Changes: the diff header keeps the file name on a narrow screen, and its buttons are 44px high below the `md` breakpoint.
- Artifacts: the list column is narrower and shows a tooltip with the full title ([#614](https://github.com/cuonghuunguyen/claude-code-ui/issues/614)).

### Fixed

- Popup menus cap their height to the free screen space and scroll, so every item of a long menu stays reachable on a phone ([#585](https://github.com/cuonghuunguyen/claude-code-ui/pull/585)).
- Find in files ends within 5 s, and a cut line never splits an emoji ([#652](https://github.com/cuonghuunguyen/claude-code-ui/issues/652)).
- A restored idle session with a placeholder title shows the text, not a skeleton ([#634](https://github.com/cuonghuunguyen/claude-code-ui/issues/634)).
- A session whose transcript was deleted leaves the list instead of showing **New session** ([#635](https://github.com/cuonghuunguyen/claude-code-ui/issues/635)).
- OpenCode: a turn in a folder with slow MCP servers gets its reply, and a turn OpenCode ends on its own says why ([#682](https://github.com/cuonghuunguyen/claude-code-ui/issues/682)).
- OpenCode: a restart after a crash or a dead server resends a safe request, and the first prompt on a cold server is not lost ([#685](https://github.com/cuonghuunguyen/claude-code-ui/issues/685), [#729](https://github.com/cuonghuunguyen/claude-code-ui/pull/729)).
- First load: the web app no longer floods the daemon with subscribes and transcript restores when many sessions of stopped Sides exist ([#731](https://github.com/cuonghuunguyen/claude-code-ui/pull/731)).
- A session with no CLI no longer drops its first new CLI after a login or an account change ([#615](https://github.com/cuonghuunguyen/claude-code-ui/issues/615)).
- Git: the repository safety check no longer starts git's fsmonitor daemon.

## 1.2.1 - 2026-11-05

### Fixed

- Tailscale: Ctrl+C on `claude-ui --tailscale`, a closed terminal or a SIGTERM no longer leaves `tailscale serve` running. The next start then refused with "served by a foreground tailscale serve/funnel command".

## 1.2.0 - 2026-11-05

### Added

- SSH Sides: **Open project** lists the hosts of your ssh config (`Include` files too) as `SSH: <alias>`. The first time, **Install** copies claude-code-ui to the host over ssh, or installs it with npm on a machine the bundle does not fit. **Add SSH host** takes an ssh command and shows the parsed host before it is saved ([#546](https://github.com/cuonghuunguyen/claude-code-ui/issues/546), [#547](https://github.com/cuonghuunguyen/claude-code-ui/issues/547)).
- SSH Sides survive a dropped connection: the Side keeps its turns, terminals and prompts, shows **Reconnecting** and comes back when the Hub attaches again. After a Hub restart the Hub attaches again to the hosts it had attached. A newer Hub updates an older Side once no turn runs and no terminal is open ([#548](https://github.com/cuonghuunguyen/claude-code-ui/issues/548), [#549](https://github.com/cuonghuunguyen/claude-code-ui/issues/549)).
- Custom name and icon: a project (**Change name and icon…** in its row menu) and a machine (Settings › Sides) can have your own name and an icon (an emoji or an image). The name shows everywhere the project or machine is named, also in the Open project host and container lists and on the tab group chip ([#515](https://github.com/cuonghuunguyen/claude-code-ui/issues/515), [#554](https://github.com/cuonghuunguyen/claude-code-ui/issues/554)).
- App name and icon: Settings › Appearance › **App name and icon** lets you set your own name and icon (an emoji or an image) for every browser of this Claude UI. They show in the browser tab and in the installed app.
- Updates: Settings › About has an **Updates** row with **Check for updates** and **Update and restart**; the palette has "Check for updates". A version hidden with "Not yet" stays reachable there.
- Changes: folders with a single child compact into one row, and a list view toggle shows the files flat by path, kept per browser.
- Chat: a bare file name in a reply opens the matching project file, or a filtered file picker when several match, or says File not found.
- Orchestration: a coordinator is told when a worker stalls (ended without a result, did not start, or silent for **Stall alert after** minutes) ([#418](https://github.com/cuonghuunguyen/claude-code-ui/issues/418)).
- Orchestration: **Close finished workers** (on by default) closes a worker's Claude process when its turn ends; the session stays and `worker_send` resumes it ([#574](https://github.com/cuonghuunguyen/claude-code-ui/issues/574)).
- Orchestration: a coordinator can read a worker's whole final reply with `worker_read` ([#576](https://github.com/cuonghuunguyen/claude-code-ui/issues/576)).

### Changed

- One Hub per machine: when the machine of a Side already runs a Claude UI, the Hub attaches to it instead of starting a second one. A version mismatch in Open project names both versions and offers **Update there** ([#578](https://github.com/cuonghuunguyen/claude-code-ui/issues/578)).
- Orchestration: shorter worker tool descriptions and server instructions (9100 to 3680 characters), so workers spend less context on them ([#577](https://github.com/cuonghuunguyen/claude-code-ui/issues/577)).
- Sidebar: the Side badge uses the OpenCode tag look, and a long Side name no longer squeezes the project name.

### Fixed

- Tailscale: `tailscale serve` ends when the daemon dies, also on SIGKILL.
- Orchestration: a coordinator is woken for queued worker events and when a worker below it exits by itself, instead of staying idle. Closing or stopping a coordinator no longer restarts it for unread events.
- Files: a revealed file row is no longer hidden under the filter box.
- Git graph: a big file in a commit's diff is no longer highlighted again on every render.

## 1.1.0 - 2026-11-03

### Added

- Addons: browser customizations installed from a git repository or a local folder on the Hub. Type `/addons` or run "Manage addons" in the palette (also Settings › Addons › **Manage…**). An addon can add colour themes to the theme picker, panes in the side panel, the bottom panel or the main area, a band above the prompt box, slash commands `/<addon>:<command>` that put text in the prompt box, and drawings for code blocks of one language or the results of one tool (each with **Show raw**). Nothing runs before you approve the capabilities it asks for; an update that asks for more stays off until you approve again. **Check for updates** shows the new commit and the changed capabilities; the switch turns an addon off, **Uninstall** removes it. An addon in a project folder is never run ([#516](https://github.com/cuonghuunguyen/claude-code-ui/issues/516)).
- Addon log: each addon has a log in the Addons dialog, like VS Code's output channel, that the addon can write to. It keeps the newest 200 lines across reloads, is shared by the tabs of a browser, can be cleared, and is removed when the addon is uninstalled ([#520](https://github.com/cuonghuunguyen/claude-code-ui/issues/520)).
- Addon SDK: typed definitions for the addon API, and a `write-addon` skill that helps Claude write and test an addon ([#541](https://github.com/cuonghuunguyen/claude-code-ui/issues/541)).
- Vietnamese: Settings › General › **Language** switches the app between English and Vietnamese (System follows the browser; kept per browser). Every UI string, relative time and keyboard shortcut name is translated. The docs site has a Vietnamese version under `/vi/` with a language switcher ([#510](https://github.com/cuonghuunguyen/claude-code-ui/issues/510)).
- Claude in Chrome: Settings can turn on **Claude in Chrome**, so sessions can use your Chrome through the Claude in Chrome extension, like `claude --chrome` (palette: "Toggle Claude in Chrome"). It needs Chrome with the extension on the daemon's computer. It applies to sessions started or resumed after the change, never to orchestration workers. Screenshots taken by an MCP tool show in its tool card ([#514](https://github.com/cuonghuunguyen/claude-code-ui/issues/514)).
- Keep computer awake: Settings › General › Screen › **Keep computer awake** stops idle sleep of the daemon's computer while a session runs, on macOS and Linux. Closing the lid can still sleep a laptop. After the computer slept during a run, the app offers to turn it on ([#523](https://github.com/cuonghuunguyen/claude-code-ui/issues/523)).
- Recommendations: a setting or feature is suggested once in a toast, at the moment it helps (for example cleanup and compact tabs, the Jira hint in Create worktree, push notifications after a phone reconnects, a half-full context). At most 5 a day; Settings › General › **Show recommendations** turns them off ([#518](https://github.com/cuonghuunguyen/claude-code-ui/issues/518)).
- Shake to locate: a quick left-right shake of the mouse scrolls to the active tab and session row and outlines them. Settings › Layout › Tabs › **Shake mouse to locate the active session** turns it off; it stays quiet behind a confirm dialog ([#517](https://github.com/cuonghuunguyen/claude-code-ui/issues/517)).
- Git graph: the branch menu has **Push**, **Force push…** (with lease) and **Pull**. They refuse a remote branch that moved meanwhile and work in WSL projects; the Windows credential manager never prompts for a WSL repository ([#309](https://github.com/cuonghuunguyen/claude-code-ui/issues/309)).
- Artifacts: a link to an artifact offers **Preview**, **Open in tab** and **Open on claude.ai**. Pane tabs that do not fit, also on a phone, move into a more-panes menu ([#512](https://github.com/cuonghuunguyen/claude-code-ui/issues/512)).
- Git graph: a ref chip shows its full name on hover.

### Changed

- Auto-continue after a usage limit resets is on by default ([#524](https://github.com/cuonghuunguyen/claude-code-ui/issues/524)).
- Sidebar: the project menu no longer has **New worktree**; **Create worktree…** stays ([#527](https://github.com/cuonghuunguyen/claude-code-ui/issues/527)).
- Settings › Sides: one row per side with a status dot and **Auto-start** and **Auto-update** columns.
- Push, Force push and Pull dialogs: shorter text; the command box keeps the exact command but scrolls.
- Files tree: the clicked or focused row keeps a selected background, different from hover ([#525](https://github.com/cuonghuunguyen/claude-code-ui/issues/525)).
- Orchestration: an escalation of a grouped worker pushes its reason with sound, and a grouped push puts the worker count first.

### Fixed

- Esc after an interrupt: Esc stops a turn the CLI starts after an interrupt, and the CLI's own notification is no longer shown as a terminal CLI turn ([#513](https://github.com/cuonghuunguyen/claude-code-ui/issues/513), [#539](https://github.com/cuonghuunguyen/claude-code-ui/issues/539)).
- A taken-back or rewound prompt no longer comes back as a draft on each tab switch.
- The breadcrumb is hidden for a file at the session root, where it showed only the file name.
- An outdated page is told to reload.

## 1.0.0 - 2026-10-30

### Added

- Panes in the main area: Plan, Files, Git graph, Terminal and Artifacts can each be a tab next to your sessions, in the project's group of the tab strip ("Plan · *session*", "Terminal · *project*"), and keep showing their project or session while you work in another one. Right-click a pane tab (also Shift+F10 or a long press) and pick **Move to main area**; the tab's own menu has **Move Plan to side panel**, **Move Plan to bottom panel** and so on, and closing the tab that way offers **Undo** in a toast. Git graph always takes the whole area; Changes stays in its panel ([#395](https://github.com/cuonghuunguyen/claude-code-ui/issues/395), [#396](https://github.com/cuonghuunguyen/claude-code-ui/issues/396)).
- Terminal in the main area: Settings › Layout › Terminal › **Terminal position** has a third choice, **Main area**. Ctrl+`, **New terminal** and the terminal buttons then open or focus one "Terminal · *project*" tab per project folder; moving it keeps the running shells. After a reload each folder shows the terminal you selected in it ([#397](https://github.com/cuonghuunguyen/claude-code-ui/issues/397), [#490](https://github.com/cuonghuunguyen/claude-code-ui/issues/490), [#491](https://github.com/cuonghuunguyen/claude-code-ui/issues/491)).
- Plan pane: the session's newest plan, with the same text as the plan card. It is listed only while the session has a plan; while the plan waits for your answer it says so, with **Go to request**. **Open in tab** on a plan card or on the plan approval, and the palette command "Show plan", show it wherever it lives ([#395](https://github.com/cuonghuunguyen/claude-code-ui/issues/395)).
- Split view with a pane (screens from 1024px): **Split right** and **Split down** (tab menu, palette, or a drag to an edge of the session area) work on Plan, Files, Terminal, file and artifact tabs too, so a session sits beside its plan, its project's terminal, a file or an artifact. A split always holds at least one session. After a split the typing focus is in the new split, also in a terminal ([#398](https://github.com/cuonghuunguyen/claude-code-ui/issues/398), [#501](https://github.com/cuonghuunguyen/claude-code-ui/issues/501)).
- A file as a tab: **Open in tab** on a file tree row (or a middle click on it), in the header of the Files editor and of the file dialog, in an editor tab's menu, in the palette, or Alt+Enter (or a middle click) in "Open file" moves the file into its own tab right of its session's tab. It is the same editor and has the keyboard focus. **Move to Files** puts it back; a file is open in one place only ([#399](https://github.com/cuonghuunguyen/claude-code-ui/issues/399), [#504](https://github.com/cuonghuunguyen/claude-code-ui/issues/504)).
- Artifacts pane: lists the artifacts a session published with Claude's Artifact tool, shown only while the session has published one (palette: "Show artifacts"). Pick one to preview it. **Open in tab** there or on a published Artifact card shows the page in its own tab at full height; **Move to Artifacts** puts it back ([#176](https://github.com/cuonghuunguyen/claude-code-ui/issues/176), [#400](https://github.com/cuonghuunguyen/claude-code-ui/issues/400)).
- Session in the side or bottom panel (screens from 1024px): right-click a session tab and pick **Move to side panel** or **Move to bottom panel**, or run "Move session to side panel" / "Move session to bottom panel" in the palette. The session stays there with its timeline, prompt box, requests, file links, **Quote**, **Open in tab** and image attachments while you work in other sessions, for example to watch a worker. **Move to main area** in its dock tab's menu brings it back; on a window narrower than 1024px it is a normal tab ([#401](https://github.com/cuonghuunguyen/claude-code-ui/issues/401), [#503](https://github.com/cuonghuunguyen/claude-code-ui/issues/503)).
- Drag panes (wide screens, mouse or pen): drag a pane tab onto the side panel, the bottom panel, the tab strip or the session area to move it there; dropped on an edge of the session area it opens in a split there. Every drag has a menu or palette equivalent ([#402](https://github.com/cuonghuunguyen/claude-code-ui/issues/402)).
- Aside: type `/btw` and a question in the prompt box, or run "Ask aside" in the palette, to ask a side question about the session in a floating popup, also while a turn runs; the turn goes on undisturbed. The aside is read-only (no Edit, Write or NotebookEdit, no workers) and has its own timeline, prompt box and requests; Focus lists them as "Aside: *title*". Drag the popup by its header, resize it at its corner, or click **Minimize aside** to fold it into a chip at the bottom right. **Close aside** deletes it, **Keep as session** turns it into a normal session in a tab. On a phone the popup fills the screen. An aside that is not kept is deleted when no longer needed, also one of a daemon on another port, so it does not show in `claude --resume` ([#465](https://github.com/cuonghuunguyen/claude-code-ui/issues/465), [#466](https://github.com/cuonghuunguyen/claude-code-ui/issues/466), [#467](https://github.com/cuonghuunguyen/claude-code-ui/issues/467), [#495](https://github.com/cuonghuunguyen/claude-code-ui/issues/495)).
- Settings › Appearance › Theme: Catppuccin, Tokyo Night, Solarized, Nord, Dracula and One next to Default. A theme recolors the app, the editor, diffs, the terminal and the git graph at once, and is kept per browser. The titlebar theme button still cycles System, Light and Dark inside the theme; Dracula has no light colors and shows Default in light mode ([#468](https://github.com/cuonghuunguyen/claude-code-ui/issues/468)).
- Nested repositories and submodules: found as VS Code finds them, with VS Code's `git.*` settings in Settings › Git (**Auto repository detection**, **Repository scan max depth**, **Detect submodules** and the others). A project folder that only holds repositories gets the Changes git modes and the Git graph too. A **repository selector** in the Changes toolbar (git modes) and first in the Git graph filter row picks the repository; the choice is kept per project in this browser and shared by both. **Fetch** and the branch menu's push and pull act on the selected repository. A changed submodule shows as a **submodule** row ("modified content (N files)" for uncommitted changes) with **Show changes in** *path*; a commit that moved a submodule offers **Show graph of** *path* ([#388](https://github.com/cuonghuunguyen/claude-code-ui/issues/388), [#389](https://github.com/cuonghuunguyen/claude-code-ui/issues/389), [#390](https://github.com/cuonghuunguyen/claude-code-ui/issues/390), [#391](https://github.com/cuonghuunguyen/claude-code-ui/issues/391)).
- File tree with nested repositories: a file gets the git mark of its own repository; a repository folder shows a repository icon and a submodule an archive icon. Right-click one for **Show changes** or **Show graph**, which switch the repository selector. **Filter files** and `@` in the prompt box also find files inside nested repositories and submodules, also on WSL and in large workspaces ([#392](https://github.com/cuonghuunguyen/claude-code-ui/issues/392), [#393](https://github.com/cuonghuunguyen/claude-code-ui/issues/393), [#502](https://github.com/cuonghuunguyen/claude-code-ui/issues/502)).
- Run in background: on the card of a running Bash command, also one a subagent runs or a `!` command of bash mode, click **Run in background**, press Ctrl+Shift+B or run "Run in background" in the palette. The command keeps running, the turn goes on, and Claude learns when the command ends ([#440](https://github.com/cuonghuunguyen/claude-code-ui/issues/440), [#485](https://github.com/cuonghuunguyen/claude-code-ui/issues/485), [#492](https://github.com/cuonghuunguyen/claude-code-ui/issues/492)).
- Background shells list: click **N shells** in the status bar under the prompt box, run "Background shells" in the palette, or type `/tasks` (or `/bashes`). It lists the session's shells, running ones first, with status and run time; open one for its output, live while it runs, and **Kill** to stop it. A shell started before `/clear` still shows its output. **Stop** and Esc stop the turn, not the background shells ([#442](https://github.com/cuonghuunguyen/claude-code-ui/issues/442), [#496](https://github.com/cuonghuunguyen/claude-code-ui/issues/496)).
- Pasted text: a paste of more than 800 characters or more than 2 line breaks shows as `[Pasted text #1 +120 lines]` in the prompt box and in the sent message, with a chip above the box to view or remove it. Backspace deletes it like one character; Claude gets the whole text ([#441](https://github.com/cuonghuunguyen/claude-code-ui/issues/441)).
- `.worktreeinclude`: a new worktree gets a copy of each gitignored file of the main checkout that `.worktreeinclude` at its root lists (`.gitignore` syntax), for example `.env`. Tracked files and links are never copied; files beyond 2 GiB or 50,000 files per worktree are skipped with a warning in the daemon log ([#439](https://github.com/cuonghuunguyen/claude-code-ui/issues/439)).
- Sidebar: **Copy path** in the menu of a project row and of a worktree row (right click, long press or Shift+F10) copies the folder path; for a WSL or Docker side, the path inside the side ([#456](https://github.com/cuonghuunguyen/claude-code-ui/issues/456)).
- Focus page: a session stopped by the usage limit gets a row also while auto-continue is off ("Wait for the usage limit to reset: resets at *time*", with **Open session** instead of **Cancel continue**); a worker's row sits under its coordinator's ([#305](https://github.com/cuonghuunguyen/claude-code-ui/issues/305), [#306](https://github.com/cuonghuunguyen/claude-code-ui/issues/306)).
- Settings › Focus › **Next for you** (off by default): after a turn Claude predicts your next prompt, and the session's finished row on the Focus page shows it as a chip. Click the chip to put the text into that session's prompt box ([#307](https://github.com/cuonghuunguyen/claude-code-ui/issues/307), [#505](https://github.com/cuonghuunguyen/claude-code-ui/issues/505)).
- Orchestration, worker trees: a worker can start workers of its own. Settings › Orchestration has **Maximum workers per tree** (1 to 20, default 4: one coordinator you start and every worker below it), **Maximum workers in total** (0 to 100 for the whole daemon, 0 = no limit, the default), **Maximum tree depth** (1 to 5, default 2) and **Maximum workers per coordinator** (1 to 20, default 4). A worker's workers show in the sidebar under the same coordinator, named `parent › child` ([#454](https://github.com/cuonghuunguyen/claude-code-ui/issues/454), [#484](https://github.com/cuonghuunguyen/claude-code-ui/issues/484)).
- Orchestration plugin: `claude plugin marketplace add cuonghuunguyen/claude-code-ui`, then `claude plugin install orchestration@claude-ui` (or the Plugins dialog), adds the agent types `orchestration:planner`, `orchestration:implementer`, `orchestration:ui-tester` and `orchestration:reviewer`, which `worker_start` takes as `agent`, and the `orchestrate-tickets` skill that runs a ticket through them ([#454](https://github.com/cuonghuunguyen/claude-code-ui/issues/454)).
- Orchestration: `worker_start` takes a project or worktree name instead of a folder path, and the new `worker_targets` tool lists the coordinator's projects and worktrees with the live sessions in each ([#457](https://github.com/cuonghuunguyen/claude-code-ui/issues/457)).

### Changed

- Settings: the groups sit under four headings, App, Sessions, Integrations and System. **General** holds Timeline, Sending and Screen, **Layout** holds Sidebar, Tabs, Changes and Terminal, **Help & about** holds Guide and About.
- Files tab: open editor tabs, their order, the active one and preview tabs come back after a page reload (kept per browser); unsaved edits come back in the same browser tab. A file deleted meanwhile is dropped ([#366](https://github.com/cuonghuunguyen/claude-code-ui/issues/366)).
- Bash mode: a `!` command sent while Claude works waits in the queue like a message and runs when the session is idle, instead of being rejected ([#443](https://github.com/cuonghuunguyen/claude-code-ui/issues/443)).
- Clean up: the worktree scan is much faster and no longer stalls the status bar; it shows the fetch of the default branch ("Fetching…", "Fetched … ago" or "Fetch failed: …"). A worktree whose branch was squash-merged counts as **Safe**. Every worktree queued for removal shows **Removing…** at once ([#461](https://github.com/cuonghuunguyen/claude-code-ui/issues/461), [#494](https://github.com/cuonghuunguyen/claude-code-ui/issues/494)).
- Remove worktree (a worktree row's trash icon; on a phone its menu › **Delete worktree…**): the dialog opens at once with **Checking…**; after you confirm, the row shows **Removing…** while the removal runs in the background ([#462](https://github.com/cuonghuunguyen/claude-code-ui/issues/462)).
- Worktree status is cached, so the remove dialog and Clean up show results at once with their age ("checked 5m"); removing always checks again ([#463](https://github.com/cuonghuunguyen/claude-code-ui/issues/463)).
- WSL and Docker sides come back with Claude UI: a side that ran once starts with it, and starts again by itself when it stops (after 2 s, 10 s and 60 s; a fourth stop within ten minutes shows the error with **Retry**). After a new Claude UI build the side updates from the bundle; one that needs npm shows **Needs an update** with **Update** under its project in the sidebar. Its projects stay in the sidebar while it starts. Settings › Sides › **Start with Claude UI** and **Update automatically** turn this off per side ([#458](https://github.com/cuonghuunguyen/claude-code-ui/issues/458)).
- WSL and Docker: a distro or container that has Node.js 22 or newer (also from nvm) runs Claude UI with it; the bundle brings Node.js only when there is none ([#464](https://github.com/cuonghuunguyen/claude-code-ui/issues/464)).
- Sidebar: a coordinator's workers start collapsed.

### Fixed

- Themes: text, borders and controls meet the contrast targets in every theme, light and dark, instead of some colors being too faint to read ([#468](https://github.com/cuonghuunguyen/claude-code-ui/issues/468)).
- Focus page: the side and bottom panels stay while Focus shows, so the prompt box no longer jumps when you switch between Focus and a session; Focus opens also while the bottom panel is maximized; a request's detail shows the tool and its command once, in the request card, instead of repeating it above; error rows and unread finished rows are still there after a page reload or a daemon restart ([#367](https://github.com/cuonghuunguyen/claude-code-ui/issues/367), [#499](https://github.com/cuonghuunguyen/claude-code-ui/issues/499), [#455](https://github.com/cuonghuunguyen/claude-code-ui/issues/455), [#308](https://github.com/cuonghuunguyen/claude-code-ui/issues/308)).
- Settings › Jira: the token is sent only to the Jira host it was saved for, and changing the host clears it; the Jira URL must be https (http only for `localhost` and `127.0.0.1`); a damaged `secrets.json` no longer puts the token into the daemon log ([#451](https://github.com/cuonghuunguyen/claude-code-ui/issues/451), [#487](https://github.com/cuonghuunguyen/claude-code-ui/issues/487)).
- Create worktree: a long ticket summary is shortened to a valid name instead of failing over the 64-character folder limit, and an error shows only for a name you typed; the **Branch** tab checks out a branch whose name is over 64 characters, with a shortened folder name; `fix-123` with no such ticket also searches summaries; a slow branch list no longer replaces the fetched one; `feat/x` next to a branch `feat` gets a clear message instead of a generic git error; your own `worktree-*` branch checked out through the **Branch** tab is kept when the worktree is deleted; a ticket key typed in upper case on the **Name** tab keeps its case ([#452](https://github.com/cuonghuunguyen/claude-code-ui/issues/452), [#453](https://github.com/cuonghuunguyen/claude-code-ui/issues/453), [#460](https://github.com/cuonghuunguyen/claude-code-ui/issues/460), [#486](https://github.com/cuonghuunguyen/claude-code-ui/issues/486)).
- Worker row › **Remove worker…** with "Also remove worktree": the worktree is checked again before removal, instead of being removed on the status the dialog showed ([#493](https://github.com/cuonghuunguyen/claude-code-ui/issues/493)).
- Docker side bundle: two installs on a cold cache share one download; the fallback reasons read right (a checksum mismatch, a failed probe no longer shown as an unknown CPU, a failed `docker exec` quotes its error); leftover temporary tars are removed; parts of an older Claude UI version are removed 7 days after their last use ([#448](https://github.com/cuonghuunguyen/claude-code-ui/issues/448), [#449](https://github.com/cuonghuunguyen/claude-code-ui/issues/449), [#450](https://github.com/cuonghuunguyen/claude-code-ui/issues/450)).
- Settings: a second number field edited right after the first keeps its value instead of being reset; on a phone, saving a field such as the Jira URL stays in its group instead of returning to the Settings list ([#498](https://github.com/cuonghuunguyen/claude-code-ui/issues/498), [#500](https://github.com/cuonghuunguyen/claude-code-ui/issues/500)).
- Markdown file preview: tables show at full height instead of being cut at 300px ([#444](https://github.com/cuonghuunguyen/claude-code-ui/issues/444)).
- Phone: swiping on the tab name moves it with your finger and settles on the next or previous tab, or springs back, instead of animating badly ([#507](https://github.com/cuonghuunguyen/claude-code-ui/issues/507)).

## 0.8.0 - 2026-10-25

### Added

- Create worktree modal: the project row's branch-plus button, "Create worktree…" in the project menu and "New worktree…" in the palette open a modal with three branch sources. **Ticket** picks a Jira ticket and names the branch after it (or checks out an existing branch with its key), **Branch** checks out an existing local or remote branch, **Name** takes any name. A new branch starts from a **Base** (default: the remote default branch). Shift+click, or "New worktree" in the project menu, still creates one at once ([#447](https://github.com/cuonghuunguyen/claude-code-ui/issues/447)).
- Create worktree: paste a pull request link (GitHub, GitLab, Bitbucket Server) to list the branch it was opened from, or a ticket link or key to list the branches named after the ticket ([#447](https://github.com/cuonghuunguyen/claude-code-ui/issues/447)).
- Settings › Jira: Jira URL, email, an API token or personal access token (kept on the daemon's computer only, in `secrets.json`, never shown again), a branch template and a Ticket filter (JQL) for the tickets the Ticket tab lists. Works with Jira Cloud and Data Center ([#447](https://github.com/cuonghuunguyen/claude-code-ui/issues/447)).

### Changed

- Docker containers on Linux x86_64 or arm64 with glibc 2.28+ install from a bundle your computer assembles: Node.js, the terminal support, the Claude Agent SDK and Claude Code are downloaded once, checked against their published checksums and cached in `~/.cache/claude-ui/side`. The container needs no Node.js, npm, network or build tools (`--network none` works). Other containers (Alpine, other CPUs) install with npm as before, and the dialog says why. Open project shows **What this container needs** with a ✓ or ✗ per item ([#446](https://github.com/cuonghuunguyen/claude-code-ui/issues/446)).
- WSL distros with the same requirements install from the same checked parts, read from the cache on Windows: no npm, network or compile in the distro. A first install takes about 10 to 15 seconds, a new build with the same parts about a second. Musl distros install with npm as before.
- WSL and Docker: the side check no longer looks for a Claude login. A session started without a login says so. The Open project dialog drops the login row and **Install anyway**.
- Deleting a worktree deletes every branch claude-ui created for it (marked in git config), not only `worktree-*` branches ([#447](https://github.com/cuonghuunguyen/claude-code-ui/issues/447)).

## 0.7.1 - 2026-10-19

### Changed

- New session tab (screens from 1024px): it shows the side panel and the bottom panel of its project, so sending the first message no longer makes the panels (and a remembered terminal) appear at once; Files, Graph and Terminal work as for a session, Changes shows "No changes yet" while its git modes work, and switching the project moves the panels ([#430](https://github.com/cuonghuunguyen/claude-code-ui/issues/430)).
- Terminal: a terminal remembered as open shows only when its folder has running shells, and a shell starts only when you open the terminal (Toggle terminal, Ctrl+`, New terminal, a click on its tab), never on a reload, a session or project switch or a reconnect; a terminal that shows without being asked for never takes the focus ([#430](https://github.com/cuonghuunguyen/claude-code-ui/issues/430)).
- Compact tab groups: on desktop the group chip's hover menu lists only the group's tabs; Move group, Clean up group, Close other groups and Close group are in the chip's right-click menu (also Shift+F10, or a long press on a touch tablet) ([#431](https://github.com/cuonghuunguyen/claude-code-ui/issues/431)).

### Fixed

- The titlebar terminal button shows the terminal icon, and it and the side panel's terminal button use the same quiet pressed style as the sidebar toggle instead of a heavy outline, also in dark mode ([#430](https://github.com/cuonghuunguyen/claude-code-ui/issues/430), [#434](https://github.com/cuonghuunguyen/claude-code-ui/issues/434)).
- Phone: a long project name in the New session tab's project chip ends with "…" instead of being cut off at both screen edges ([#435](https://github.com/cuonghuunguyen/claude-code-ui/issues/435)).

## 0.7.0 - 2026-10-17

### Added

- Settings > Orchestration > Notifications from workers: turn it off and a worker that finishes, needs input or fails no longer sends push, desktop or in-app notifications (its coordinator still hears); a request the coordinator escalates to you still does ([#387](https://github.com/cuonghuunguyen/claude-code-ui/issues/387)).
- File dialog: the Files tab's Pop out button opens the tree, editor tabs and editor in a large dialog on the same state, so open tabs, unsaved edits, cursor and undo history carry over and back; a Read card, a file reference in assistant text and the tree's "Open in file dialog" open the file there at its line, and Open in editor returns to the Files tab ([#394](https://github.com/cuonghuunguyen/claude-code-ui/issues/394)).
- Files tab and file dialog look like the Changes tab: the tree sits beside the editor from 672px of panel width and is a drawer (Files button or Ctrl+\) below it, a path header with the breadcrumb, Pop out or Open in editor, Changes-style tabs, gutter and font, 44px targets on a phone, and the editor has the keyboard focus right after Pop out ([#394](https://github.com/cuonghuunguyen/claude-code-ui/issues/394)).
- Terminal docked at the bottom by default, under the session view and the side panel; Settings > Terminal or a move of its pane tab puts it back into the side panel. The bottom terminal resizes, maximizes, and has a titlebar toggle ([#354](https://github.com/cuonghuunguyen/claude-code-ui/issues/354)).
- Movable panes: Changes, Files, Git graph and Terminal are tabs of the side panel or the bottom panel. Move a pane with its tab's context menu (right click, Shift+F10, long press), the panel's ⋯ menu, or drag and drop; the side panel docks left or right; the layout is kept per browser and "Reset layout" restores the default. A moved pane keeps its state and its tab keeps the focus ([#355](https://github.com/cuonghuunguyen/claude-code-ui/issues/355), [#374](https://github.com/cuonghuunguyen/claude-code-ui/issues/374)).
- Movable panes: the side panel and the bottom panel reopen on the tab selected last after a reload, and on a phone the pane switcher reopens on the last selected pane; "Reset layout" forgets them ([#381](https://github.com/cuonghuunguyen/claude-code-ui/issues/381)).
- Clean up dialog: remove worktrees and workers in bulk from the palette, a project's or coordinator's menu, with Safe / Has work / Blocked badges, filters and a result summary. Any linked worktree inside the roots can be removed now, also one made by hand or by another tool (not a locked or symlinked one) ([#377](https://github.com/cuonghuunguyen/claude-code-ui/issues/377)).
- Sidebar context menus: right click, long press or Shift+F10 on a project or worktree row (new session or worktree, Hide inactive sessions, Archive idle sessions older than 1, 7 or 30 days, remove), on a worker row (Close worker, Remove worker… with an option to remove its worktree), on a coordinator or its "N workers" row (Close finished workers, Remove closed workers…) and on any session row (Copy session ID, Close tab) ([#358](https://github.com/cuonghuunguyen/claude-code-ui/issues/358)).
- Split view on screens from 1024px wide: show two session tabs side by side or stacked, each with its own timeline, prompt box and scroll. Use "Split right" or "Split down" in a session tab's context menu, or the palette; focus and layout shortcuts are rebindable in the keymap ([#356](https://github.com/cuonghuunguyen/claude-code-ui/issues/356)).
- Better file view: file-type icons and git status marks in the file tree, preview tabs (single click previews in italics, double click pins), a breadcrumb path and an unsaved marker above the editor, a rendered Markdown preview, clear messages for binary or large files, and file paths in chat that open in the Files tab at the line ([#357](https://github.com/cuonghuunguyen/claude-code-ui/issues/357)).
- Tab context menu: Close other tabs, Close tabs to the right, Close all tabs (with a "Closed N tabs" toast and Undo), Pin tab, Copy session ID and Reveal in sidebar. The close and pin commands are also in the palette and the keymap ([#359](https://github.com/cuonghuunguyen/claude-code-ui/issues/359)).
- File tree context menu (right click, long press or Shift+F10): create a file or folder, rename (F2), duplicate, delete (Delete key, with confirmation), copy path, and add a file to the prompt as an @mention; the same actions are available on empty tree space ([#360](https://github.com/cuonghuunguyen/claude-code-ui/issues/360)).
- Keep screen awake: a coffee button in the titlebar, a switch in Settings > Screen and the palette command "Toggle keep screen awake" hold the screen on while claude-ui is open, optionally only while a session is running. It is kept per browser ([#361](https://github.com/cuonghuunguyen/claude-code-ui/issues/361)).
- Clean up tabs: "Clean up tabs…" in the tab menu and the palette, "Clean up group" on a group chip and the phone close button close idle, finished, archived or deleted, worker or long unused tabs by rule, with counts, a "Closed N tabs" toast and Undo. Active, pinned, running and unread tabs are kept ([#378](https://github.com/cuonghuunguyen/claude-code-ui/issues/378)).

### Changed

- Code colors: the editor and every diff (Changes tab, tool cards, popup) use one palette, pierre's hues made dark enough (light) or light enough (dark) to read at 4.5:1 on the code background, the active line and the added and removed lines; the dark diff sits on the card surface, and the editor now colours parameters, operators, decorators, JSON keys, CSS and Markdown like the diff does ([#394](https://github.com/cuonghuunguyen/claude-code-ui/issues/394)).
- The artifact preview loads the supporting files of a multi-file publish (CSS, scripts, images, fonts, JSON) that sit in the project or next to the page; files it does not serve are named under the preview ([#335](https://github.com/cuonghuunguyen/claude-code-ui/issues/335)).
- The "Run session in" chip and menu name the main checkout "Primary worktree" (were "Local" and "Local repository").

### Fixed

- Files tab: the file tree fills the tab while no file is open, instead of an empty editor area with "Open a file from the tree.".
- The Changes tab's file list beside the diff can be resized: drag its edge or press ←/→ on it (kept per browser, double click restores the default width).
- Moving a pane tab on a slow connection: a key pressed before the terminal has loaded no longer lets the terminal take the focus from the control you tabbed to ([#382](https://github.com/cuonghuunguyen/claude-code-ui/issues/382)).
- Phone: sending the first message from the New session tab shows the new session, instead of jumping back to another open tab once the tab switcher had been used; a /clear keeps showing its new session the same way ([#417](https://github.com/cuonghuunguyen/claude-code-ui/issues/417)).

## 0.6.0 - 2026-10-15

### Added

- `claude-ui` opens the web UI in this computer's browser when it starts. Turn it off with `--no-open` or `CLAUDE_UI_OPEN=0`. It does not open after an update restart, over SSH, or on Linux without a display.
- Queue a message while Claude works: Alt+Enter adds it as a chip above the prompt box, and it is sent when Claude is idle. Settings > Sending picks what Enter does while Claude works (steer, the default, or queue); Alt+Enter does the other, and a hint above the send button says which ([#77](https://github.com/cuonghuunguyen/claude-code-ui/issues/77)).
- Git graph: a Fetch button and a branch menu with push, force push and pull ([#221](https://github.com/cuonghuunguyen/claude-code-ui/issues/221)).
- The agent map shows orchestration workers with their live state ([#254](https://github.com/cuonghuunguyen/claude-code-ui/issues/254)).
- The artifact publish card shows a sandboxed local preview of the page ([#175](https://github.com/cuonghuunguyen/claude-code-ui/issues/175)).
- Client commands: `claude-ui status`, `open`, `sessions` (`ls`), `projects` and `workers` ask the running daemon from another terminal, with `--json`. The daemon writes `daemon.json` (port, pid, version) to its config folder. `claude-ui update` does not replace the global launcher: run `npm i -g claude-code-ui` to get the new launcher (an old launcher marks the new version as failed when a client command exits non-zero within 10 seconds, for example when the daemon is not running).

### Changed

- `/clear` in a coordinator session keeps its workers: notices, permission requests and `worker_start` follow the new session ([#334](https://github.com/cuonghuunguyen/claude-code-ui/issues/334)).
- Usage errors (a bad flag or an unknown command) now exit 2 (were 1).

### Fixed

- `claude-ui update` that fails within 10 seconds no longer marks the running version as failed to start.
- Windows: a terminal whose shell exits by itself (`exit`) no longer stays in the daemon's memory; an error in node-pty's output pipe, output worker or process-list helper ends only that terminal instead of the daemon; input typed before the shell's first output counts against the 1 MiB input cap ([#268](https://github.com/cuonghuunguyen/claude-code-ui/issues/268)).
- WSL projects: the Git graph and git status run inside the distro ([#275](https://github.com/cuonghuunguyen/claude-code-ui/issues/275)); projects opened by their `\\wsl$` path also search and run the safety scan inside the distro ([#298](https://github.com/cuonghuunguyen/claude-code-ui/issues/298)).
- A WSL or Docker side builds node-pty against the side's own installed Node headers ([#260](https://github.com/cuonghuunguyen/claude-code-ui/issues/260)).

## 0.5.1 - 2026-10-10

### Fixed

- A WSL or Docker side no longer stops with "exit code 1" about 15 seconds after you open it: the daemon's keep-alive ping crashed it. When a side does stop, the message now ends with the last lines it printed ([#263](https://github.com/cuonghuunguyen/claude-code-ui/issues/263)).
- Windows: the daemon no longer crashes with `write EAGAIN` when a terminal is closed, or its shell ends, while it still has unread input; Windows terminal input is now capped at 1 MiB (`input_backlog`) like on macOS and Linux ([#266](https://github.com/cuonghuunguyen/claude-code-ui/issues/266)).

## 0.5.0 - 2026-10-10

### Added

- Install as an app on Android and iOS: HTTPS through `--tailscale`, PNG and apple-touch icons, offline shell caching, reconnect on wake, a pairing field, and prompt drafts that survive a reload ([#177](https://github.com/cuonghuunguyen/claude-code-ui/issues/177)).
- Focus page: one place for every session that needs you ([#159](https://github.com/cuonghuunguyen/claude-code-ui/issues/159)).
- In-app notifications, with a Notifications group in Settings ([#158](https://github.com/cuonghuunguyen/claude-code-ui/issues/158)).
- Interactive guide on first use: a skippable tour of projects, tabs, files, diff, git, terminal and keyboard shortcuts ([#156](https://github.com/cuonghuunguyen/claude-code-ui/issues/156)).
- Keyboard shortcuts: one registry, Alt+1..9 to switch tabs, an Alt+A prefix and a shortcuts dialog ([#155](https://github.com/cuonghuunguyen/claude-code-ui/issues/155)).
- Shortcut recorder handles AltGr brackets, Option on Mac, Alt+numpad and editing keys ([#195](https://github.com/cuonghuunguyen/claude-code-ui/issues/195)).
- Compact tabs switch: tabs group into chips with a menu listing the group's sessions and their state ([#154](https://github.com/cuonghuunguyen/claude-code-ui/issues/154)).
- Close a tab group with a middle click, the menu or a shortcut; on the phone, swipe to close tabs and to switch tabs ([#209](https://github.com/cuonghuunguyen/claude-code-ui/issues/209)).
- Sidebar classic layout: sessions listed under each project with their state ([#222](https://github.com/cuonghuunguyen/claude-code-ui/issues/222)).
- Projects header actions like IntelliJ: select the active session, expand or collapse all, options menu ([#152](https://github.com/cuonghuunguyen/claude-code-ui/issues/152)).
- Changes panel can diff the session, your uncommitted work or a branch ([#148](https://github.com/cuonghuunguyen/claude-code-ui/issues/148)).
- Markdown formatting buttons in the prompt box and markdown with colored code in your own messages ([#153](https://github.com/cuonghuunguyen/claude-code-ui/issues/153)).
- Image thumbnails keep their shape and open in a lightbox ([#207](https://github.com/cuonghuunguyen/claude-code-ui/issues/207)).
- TodoWrite card shows its todo list after the turn ends ([#230](https://github.com/cuonghuunguyen/claude-code-ui/issues/230)).
- Copy response button on every finished assistant turn ([#151](https://github.com/cuonghuunguyen/claude-code-ui/issues/151)).
- Cards for Artifact, ArtifactComments and ArtifactData calls ([#101](https://github.com/cuonghuunguyen/claude-code-ui/issues/101)).
- `/resume` opens session search filtered to the current project ([#100](https://github.com/cuonghuunguyen/claude-code-ui/issues/100)).
- Sessions stopped by the plan usage limit continue by themselves after the reset (setting) ([#164](https://github.com/cuonghuunguyen/claude-code-ui/issues/164)).
- Usage ring setting: choose which usage window the titlebar ring shows.
- Settings: a two-pane dialog with a group list, and an About group with the web app and daemon versions.
- The terminal panel shows Nerd Font icons ([#149](https://github.com/cuonghuunguyen/claude-code-ui/issues/149)).

### Changed

- Signal only is one switch in Settings instead of a per-session control ([#205](https://github.com/cuonghuunguyen/claude-code-ui/issues/205)).
- One Stop button, in the prompt box, and more room to read the transcript on phones ([#165](https://github.com/cuonghuunguyen/claude-code-ui/issues/165), [#166](https://github.com/cuonghuunguyen/claude-code-ui/issues/166)).
- `/clear` keeps your prompt box and shows the new session at once ([#150](https://github.com/cuonghuunguyen/claude-code-ui/issues/150)).
- Open project picks WSL or Docker from one row and a dropdown ([#161](https://github.com/cuonghuunguyen/claude-code-ui/issues/161)).
- Compact tab chip: the group menu opens at once on hover ([#206](https://github.com/cuonghuunguyen/claude-code-ui/issues/206)).
- Graph: the branch filter defaults to HEAD.
- Reinstall builds the new install in a temporary folder and keeps the old one until the new one runs ([#197](https://github.com/cuonghuunguyen/claude-code-ui/issues/197)).
- Orchestration: a coordinator can stop workers, read-only git commands are low risk, and the worker mode is a setting ([#163](https://github.com/cuonghuunguyen/claude-code-ui/issues/163)).
- Orchestration: a new `worker_remove` tool lets the coordinator clear a finished worker ([#253](https://github.com/cuonghuunguyen/claude-code-ui/issues/253)).
- Open project: picking a WSL distro or Docker container no longer starts an install. Select inside the content, then use the Check button and the Install, Update or Reinstall button. The Docker tab always shows, with a hint when Docker is not found ([#248](https://github.com/cuonghuunguyen/claude-code-ui/issues/248)).

### Fixed

- Tab order stays put after reloading the page, and a tab that never resolves no longer hides group chips ([#196](https://github.com/cuonghuunguyen/claude-code-ui/issues/196), [#201](https://github.com/cuonghuunguyen/claude-code-ui/issues/201)).
- A session no longer stays "running" after its last turn ended ([#239](https://github.com/cuonghuunguyen/claude-code-ui/issues/239)).
- Docker side: installing claude-ui works on containers with a read-only file system, and errors name the missing file ([#231](https://github.com/cuonghuunguyen/claude-code-ui/issues/231)).
- A WSL or Docker side without the SDK's Linux binary is installed again.
- Scrolling a session with long code prompts no longer stutters ([#188](https://github.com/cuonghuunguyen/claude-code-ui/issues/188)).
- Colored code in your messages: a very long line, an error or a failed load no longer freezes the page ([#202](https://github.com/cuonghuunguyen/claude-code-ui/issues/202)).
- Settings and dialogs: Tab moves from the group list into the panel on desktop and skips controls in closed sections ([#214](https://github.com/cuonghuunguyen/claude-code-ui/issues/214), [#216](https://github.com/cuonghuunguyen/claude-code-ui/issues/216)).
- Notifications: focus no longer jumps into a card ([#217](https://github.com/cuonghuunguyen/claude-code-ui/issues/217)).
- Docker side on Windows: packing claude-ui no longer fails on a package path that ends in a backslash ([#246](https://github.com/cuonghuunguyen/claude-code-ui/issues/246)).
- Open project: a long error text scrolls inside the dialog and no longer covers the Docker container select ([#247](https://github.com/cuonghuunguyen/claude-code-ui/issues/247)).
- Compact tab chips no longer overlap on the phone ([#251](https://github.com/cuonghuunguyen/claude-code-ui/issues/251)).
- Header diff stats never run repository diff drivers; the session list no longer blocks the daemon.

## 0.4.1 - 2026-10-07

### Added

- `!` in the new-session prompt box: Enter starts the session with the chosen model, mode and effort and runs the command; a failed command keeps the session for the retry.

### Changed

- npm package links to the now public GitHub repository (repository, homepage, issues).

## 0.4.0 - 2026-10-07

### Added

- `--tailscale` (or `CLAUDE_UI_TAILSCALE=1`): checks Tailscale, runs `tailscale serve` and prints the `https://<machine>.ts.net` pairing link; refuses Funnel and a port 443 that serves something else ([#113](https://github.com/cuonghuunguyen/claude-code-ui/issues/113)).
- Docker containers as sides, like WSL distros ([#134](https://github.com/cuonghuunguyen/claude-code-ui/issues/134)).
- Tab grouping setting: by project, by worktree, or none ([#135](https://github.com/cuonghuunguyen/claude-code-ui/issues/135)).
- Graph tab filters by HEAD; ref labels colored by kind ([#136](https://github.com/cuonghuunguyen/claude-code-ui/issues/136)).

### Changed

- A session opens at its latest turns and loads older ones on scroll up ([#137](https://github.com/cuonghuunguyen/claude-code-ui/issues/137)).
- The first prompt shows at once; skeletons until the session arrives ([#133](https://github.com/cuonghuunguyen/claude-code-ui/issues/133)).
- Mobile sidebar keeps project and worktree names readable; secondary actions move into `...` menus ([#132](https://github.com/cuonghuunguyen/claude-code-ui/issues/132)).
- An idle session with no open tab closes its CLI and MCP servers after 10 minutes (`CLAUDE_UI_IDLE_CLOSE_MINUTES`, 0 = never); the next prompt resumes it with the same model, mode and session permissions ([#140](https://github.com/cuonghuunguyen/claude-code-ui/issues/140)).
- Orchestration: every session but a worker gets the worker tools while orchestration is on; coordinators can use every permission mode.
- Orchestration: a worker starts in its coordinator's permission mode (bypass becomes auto); a worker above the coordinator's mode needs the user's approval card ([#142](https://github.com/cuonghuunguyen/claude-code-ui/issues/142)).
- The prompt box grows with its content up to 240px, then scrolls ([#102](https://github.com/cuonghuunguyen/claude-code-ui/issues/102)).
- The permission mode picker stays in the permission and question panels ([#145](https://github.com/cuonghuunguyen/claude-code-ui/issues/145)).
- Tab group chips: tinted project color, readable in light and dark.

### Fixed

- Daemon memory: a long streamed reply or running `!` command no longer grows the event log per update ([#139](https://github.com/cuonghuunguyen/claude-code-ui/issues/139)).
- Windows: ending `npm start`, tsx or the launcher stops the daemon, `wsl.exe` and the WSL side; Ctrl+C and terminal close log an exit line ([#141](https://github.com/cuonghuunguyen/claude-code-ui/issues/141)).
- `npm start -- --lan` (and other flags) reach the daemon ([#143](https://github.com/cuonghuunguyen/claude-code-ui/issues/143)).
- The sent user message keeps its line breaks ([#126](https://github.com/cuonghuunguyen/claude-code-ui/issues/126)).
- Composing Vietnamese (Telex, Gboard) no longer sends, picks or cancels mid-word ([#138](https://github.com/cuonghuunguyen/claude-code-ui/issues/138)).
- The prompt box keeps a keyboard selection (Ctrl+A, Shift+arrows).
- Orchestration: a worker started with a full model ID offers auto mode; unknown models are refused.

### Known issues

- Mobile: timeline rows can overlap after attaching an image or returning to the app ([#131](https://github.com/cuonghuunguyen/claude-code-ui/issues/131)).
- Windows checks still open for #140 (npx MCP wrappers exit with claude.exe) and #141 (WSL side and installed launcher paths).

## 0.3.0 - 2026-10-06

### Added

- Worktree support: list, create and remove git worktrees of a project; remove works only under `.claude/worktrees` ([#55](https://github.com/cuonghuunguyen/claude-code-ui/issues/55)).
- Quote part of an answer into the prompt ([#56](https://github.com/cuonghuunguyen/claude-code-ui/issues/56)).
- Auto update from npm: the app restarts on the new version when idle and falls back to the previous version if it fails to start ([#73](https://github.com/cuonghuunguyen/claude-code-ui/issues/73)).
- Show or hide the file bar ([#75](https://github.com/cuonghuunguyen/claude-code-ui/issues/75)).
- Type a `/` command in the middle of a message, like Claude Code ([#76](https://github.com/cuonghuunguyen/claude-code-ui/issues/76)).
- Settings page for app-wide settings, opened from the bottom of the sidebar ([#78](https://github.com/cuonghuunguyen/claude-code-ui/issues/78)).
- Orchestration, off by default: a coordinator session starts and drives worker sessions. Shell commands and permission answers of workers go to you unless "Coordinator may answer permission requests" is on ([#79](https://github.com/cuonghuunguyen/claude-code-ui/issues/79)).
- Desktop notifications sent by the daemon when the page is not on HTTPS (browser notifications unavailable) ([#90](https://github.com/cuonghuunguyen/claude-code-ui/issues/90)).
- Read-only git graph tab: branches, search by text or hash, author filter ([#94](https://github.com/cuonghuunguyen/claude-code-ui/issues/94)).
- Images and videos open in the file explorer ([#95](https://github.com/cuonghuunguyen/claude-code-ui/issues/95)).
- Search chats by content from the command palette ([#96](https://github.com/cuonghuunguyen/claude-code-ui/issues/96)).
- `!` runs a shell command from the prompt box; Stop kills it ([#97](https://github.com/cuonghuunguyen/claude-code-ui/issues/97)).
- Sticky user message: the prompt of the turn in view stays at the top while scrolled up; click to go to it ([#106](https://github.com/cuonghuunguyen/claude-code-ui/issues/106)).
- Sessions sidebar resizes by dragging its edge.
- Tab groups like Chrome, desktop only ([#109](https://github.com/cuonghuunguyen/claude-code-ui/issues/109)).

### Changed

- Duplicated session info removed ([#66](https://github.com/cuonghuunguyen/claude-code-ui/issues/66)).
- Recent agent sessions limited per project ([#67](https://github.com/cuonghuunguyen/claude-code-ui/issues/67)).
- App-styled pickers replace the native selects on mobile ([#104](https://github.com/cuonghuunguyen/claude-code-ui/issues/104)).
- A session with background work still running shows as running ([#110](https://github.com/cuonghuunguyen/claude-code-ui/issues/110)).
- Light theme focus ring meets 3:1 contrast ([#115](https://github.com/cuonghuunguyen/claude-code-ui/issues/115)).

### Fixed

- The daemon survives the Claude CLI closing early; the exit reason is logged ([#59](https://github.com/cuonghuunguyen/claude-code-ui/issues/59)).
- Skill names are checked against the skills list; plugin URL passwords are fully hidden ([#60](https://github.com/cuonghuunguyen/claude-code-ui/issues/60)).
- Session sync and restore fixes ([#61](https://github.com/cuonghuunguyen/claude-code-ui/issues/61)).
- Skills and Plugins dialogs write the right settings file, insert commands, show pending states and errors ([#63](https://github.com/cuonghuunguyen/claude-code-ui/issues/63)).
- Changes tab handles binary files ([#65](https://github.com/cuonghuunguyen/claude-code-ui/issues/65)).
- A damaged `projects.json` no longer brings back removed projects or loses the list ([#103](https://github.com/cuonghuunguyen/claude-code-ui/issues/103)).
- Skills and commands load the first time a session opens ([#105](https://github.com/cuonghuunguyen/claude-code-ui/issues/105)).
- A subagent resumed by SendMessage updates in the UI ([#112](https://github.com/cuonghuunguyen/claude-code-ui/issues/112)).
- Mobile: the sticky user message hides at the bottom of the timeline and while the on-screen keyboard is shown.
- Removing a worktree closes its terminals first (Windows refused to delete the folder).

### Known issues

- Mobile: timeline rows can overlap after attaching an image or returning to the app ([#131](https://github.com/cuonghuunguyen/claude-code-ui/issues/131)).

## 0.2.0 - 2026-10-05

See the git history before `Release claude-code-ui 0.2.0`.
