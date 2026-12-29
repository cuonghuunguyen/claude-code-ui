# Settings

Open **Settings** with <kbd>Ctrl</kbd>+<kbd>,</kbd> (<kbd>⌘</kbd> <kbd>,</kbd> on Mac) or the **Settings** button at the bottom of the sidebar. Pick a group on the left.

![The Settings dialog](/screenshots/settings.png)

The 11 groups sit under four headings:

| Heading | Groups |
| --- | --- |
| App | Appearance, General, Layout |
| Sessions | Sessions, Orchestration |
| Integrations | Engines, Jira, Files & Git |
| System | Sides, Launcher, Help & diagnostics |

Most App settings are **kept in this browser** only. Sessions, Orchestration, Engines, Jira, Files & Git, Sides, Launcher, the performance monitor and desktop notifications are saved in the daemon and apply to every browser. Rarely changed rows sit in a collapsed **Advanced (n)** block at the end of their section.

## Appearance

| Setting | Options |
| --- | --- |
| Theme | Default, Catppuccin, Tokyo Night, Solarized, Nord, Dracula, One, Neon. Recolors the app, the editor, diffs, the terminal and the git graph at once. Dracula has no light colors: in light mode it shows Default. Kept in this browser. |
| Theme switches | A theme may have on/off switches, shown under the theme list for the picked theme only (Neon: **Rain**, **Light rain**). A change applies at once and is kept in this browser per theme. |

| App name and icon | Your own name and icon (an emoji or an image) for the browser tab and the installed app. **Change…** opens the editor; an empty name means "Claude UI". Saved in the daemon: it applies to every browser of this Claude UI. The tab changes at once. An installed app takes it when the browser next checks for updates (up to a day) or after you reinstall it. |
| Assistant bubble | Shows the round [Assistant](../features/assistant) button at the bottom right (on by default; this browser only). The shortcut <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>A</kbd> works while it is hidden. |

The theme button at the top right still cycles System, Light and Dark inside the theme.

## General

### Sending

| Setting | Does |
| --- | --- |
| While Claude works, Enter | **Steers the turn** (default; <kbd>Alt</kbd>+<kbd>Enter</kbd> queues) or **queues the message** (<kbd>Alt</kbd>+<kbd>Enter</kbd> steers). A queued message waits and starts its own turn when Claude is idle. The send button follows the choice. |

### Timeline

| Setting | Does |
| --- | --- |
| Signal only | Folds each run of tool calls into one line, like "4 tool calls · Read 3 · Grep 1". Your prompts, Claude's text, errors and waiting requests stay. Also <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>S</kbd>. |
| Show thinking | Shows Claude's and OpenCode's thinking as a collapsed **Thinking** row with a one-line preview and its duration. Off by default; this browser only. See [Reading a session](../features/timeline#thinking). |

### Screen

| Setting | Does |
| --- | --- |
| Keep screen awake | Holds the screen on while claude-ui is open. See [Keep screen awake](../features/keep-awake). |
| Only while a session is running | Holds it only while a session runs or waits for you. |

### Notifications

| Setting | Does |
| --- | --- |
| In-app notifications | A card in this page when another session needs input or finishes. On by default. |
| Push notifications | Notifications from this browser, also with the page closed. Needs HTTPS or localhost. |
| Desktop notifications on *computer* | The daemon's computer shows a system notification when no browser has push on. For every browser. |

See [Notifications](../features/notifications).

### Keyboard

Opens the [Keyboard shortcuts](shortcuts) dialog, where you can rebind every shortcut. **Show shortcut tips**: after the 2nd, 5th and 10th click on a button, a tip shows its shortcut or offers to assign one. Not on touch screens.

### Addons

**Manage…** opens the Addons dialog, which installs, approves and updates addons.

### Recommendations

| Setting | Does |
| --- | --- |
| Show recommendations | Suggests a setting or feature once, at the moment it helps. At most 5 a day. Kept in this browser. |

Two of the recommendations:

- **Quick compact:** the session you look at has used over 70 % of its context window and has a transcript. **Show me** opens the session menu in the sidebar with **Quick compact** ringed. It does not run it.
- **Run in terminal:** you copied a shell code block for the 2nd time. **Show me** rings the **Run in terminal** button of that block.

## Layout

### Sidebar

| Setting | Does |
| --- | --- |
| Show only sessions that need attention | Lists only sessions that run, need input, or finished or failed since you last saw them. Every project stays listed. Search still finds all. |
| Group by | **Worktree** groups a project's sessions by worktree. **Project** lists them right under the project, with their state as text. |

### Tabs

| Setting | Does |
| --- | --- |
| Tab grouping | By project, By worktree, or None |
| Compact tabs | Shows each group as one chip. Open its tabs from the chip. Needs a tab grouping. |
| Auto-close idle tabs after | Off, 1 hour or 1 day. Never closes pinned, running or unread tabs, or tabs with a draft. Sessions keep running. |
| Shake mouse to locate the active session (in **Advanced**) | A quick left-right shake of the mouse scrolls to the active tab and outlines it. The session row in the sidebar is revealed as **Select active session** does (groups that hold it open, the search clears) and outlined. Not on phones. |

### Changes

| Setting | Options |
| --- | --- |
| Default diff view | Session changes, Uncommitted, Against branch |

The terminal is a tab like Files and Git graph: move it with its tab menu. See [Panes & layout](../features/panes).

## Sessions

### New sessions

| Setting | Does |
| --- | --- |
| Quick compact on a cold cache | What happens when you send a prompt to a session that has been idle longer than its prompt cache lasts (1 hour on a subscription, 5 minutes with an API key) and whose context is over 70 %. **Ask** (default) shows a choice above the prompt box: **Compact and send** or **Send**. **Always** compacts in place, then sends, and a toast says so. **Never** sends as is. |
| Default permission mode | The [permission mode](../features/permissions) of a new Claude session when the Claude settings (`permissions.defaultMode`) set none. Default: **Auto**, which runs as Default on a model without auto mode. OpenCode sessions start in **Use OpenCode config**. |

A project's last choice of Engine, model and effort is kept by the daemon and used by its next new session ([Projects](../features/projects#last-choice-of-a-project)); it has no row.

### Features

| Setting | Does |
| --- | --- |
| Inline visualizations | Claude can draw charts, diagrams and small interactive widgets in its replies ([details](../features/visualize)). On by default. Applies to sessions started or resumed after the change; off: they show as code. |
| Next for you | After a turn, Claude predicts your next prompt; finished rows on Focus show it as a chip. Off by default. Uses a small extra request per turn that reuses the prompt cache. |
| Let the agent fork itself | The agent may start a subagent as a fork that inherits the conversation and returns only its result. On by default. |
| Let sessions use open terminals | The agent can list and read the terminals of its project and, after you allow it, run a command in one. On by default. |
| Let the agent run inline tasks | The agent can hand a mid-size task to a small model and get only the result back. On by default. An inline task has no turn limit unless the call sets one. |
| Claude model / OpenCode model | Model of an inline task per engine. Claude default `haiku`; OpenCode empty = OpenCode's small model. |

### Usage

| Setting | Does |
| --- | --- |
| Continue automatically after a usage limit resets | Sends "continue" to a session that the plan limit stopped, once the limit resets. |
| Usage ring shows | Highest usage, Session (5 h) or Weekly. Kept in this browser. |

## Orchestration

Lets a session start and steer worker sessions. Off by default.

| Setting | Does |
| --- | --- |
| Enable orchestration | Every session may start and supervise worker sessions; a worker may start its own, two levels deep at most. |
| Maximum workers per tree | Workers one root coordinator's tree may run at the same time (1 to 20, default 4). |
| Close finished workers | A worker that ends its turn with nothing pending closes its Claude process. |
| Worker mode | Permission mode of a new worker when the coordinator names none. |
| Notifications from workers | Notifications when a worker finishes or fails. |

Fixed limits: a coordinator runs at most 4 workers of its own, workers nest two levels deep, a silent worker raises a stall after 55 minutes, a waiting coordinator gets a keep-warm message 55 minutes after its last turn, and the daemon has no total worker limit. See [Orchestration](../features/orchestration#settings).

## Engines

### Claude account

Picks the account that the Claude CLI processes of the daemon use. The list holds **CLI login** (the login of the official Claude CLI), your **token accounts**, and **Default (daemon environment)** when the daemon starts with a Claude token in its environment. The checked row is active.

| Item | Does |
| --- | --- |
| Account row | Click to switch the active account. |
| **Log in…** | Runs the official Claude CLI login in a terminal of the open project. |
| **Test** | On a token account: checks that the token works. Shows "Token works" or "Token refused: *reason*". The result is not saved. |
| **Remove** | Deletes a token account. |
| **Add a token account** | **Name** and **Token**, then **Add**. Create the token with `claude setup-token`. It is stored on the daemon's computer and never shown again (the row says **Token set**). |

With two or more accounts you can also switch from the plan meter (the usage ring) or with **Switch Claude account…** in the [command palette](../features/palette). With a cloud provider (Bedrock, Vertex, Foundry) in the daemon's environment the CLI uses it and the account has no effect.

### Claude Code settings

Claude Code's own settings, also opened by `/config` in a Claude session ([details](../features/config-dialogs#claude-settings)). Saved for the terminal CLI too; new sessions use them. When the open project's own settings override a value, the control shows your value and says so.

| Setting | Does |
| --- | --- |
| Default model | The model Claude Code starts with. |
| Output style (this project) | Claude Code's output style, saved per project. Shown only with a project open. |
| Reply language | The language Claude replies in. Empty the field to remove it. |
| Thinking | Turns thinking on or off. |
| Compact automatically | Compacts the conversation when the context is nearly full. |
| Workflows | Turns workflows on or off. |
| Workflow size guideline | How large Claude Code should make a workflow. |
| Start a workflow by keyword | Lets a keyword in your prompt start a workflow. |
| Base of new worktrees | The commit a new worktree of Claude Code starts from. |

### Claude in Chrome

| Setting | Does |
| --- | --- |
| Claude in Chrome | Sessions can use your Chrome through the Claude in Chrome extension, like `claude --chrome`. Off by default. Never for orchestration workers. |

### OpenCode

For the [OpenCode engine](../features/opencode).

| Setting | Does |
| --- | --- |
| OpenCode binary path | Where to find `opencode`. Empty: `opencode` on the PATH (on Windows `opencode.exe` or `opencode.cmd`, then `~/.opencode/bin/opencode` elsewhere). Saved when you leave the field. |
| Status, **Check again** | Shows the version and whether the OpenCode server runs, or "Not found" or "Too old" (minimum 1.18.0). |
| **Restart OpenCode** | Restarts the server. Refused while an OpenCode session runs. |
| **Providers** | Lists the providers. **Connect** takes an API key, or opens the login page of the provider in your browser. **Log out** removes a saved login. A provider that comes from an environment variable or the OpenCode config shows without a button. **Show providers** starts the server when it is stopped. |
| Auto mode classifier model | `provider/model` that decides the permission asks in [auto mode](../features/permissions#tune-opencode-auto-mode). Empty: the session's own model. |
| Allow rules, Block rules, Environment | Your own rules for the classifier, added to the defaults. A block shows "Custom rule" on the card. Environment lists trusted hosts, buckets, registries and deploy targets. **Replace the default rules** uses yours instead of the defaults. |
| Never decide, Decide only | OpenCode permission names (`bash` on OpenCode 1, `shell` on OpenCode 2, `edit`, `webfetch`, ...). A name in **Never decide** always shows the card. When **Decide only** is not empty, every other ask shows the card. |
| When the classifier is unsure | **Ask** (default) shows the card. **Block** rejects the call with `[Unsure]`, which suits unattended runs. A failed or slow classifier call still shows the card. |
| Auto mode decision log | On by default. Records each [auto mode](../features/permissions#tune-opencode-auto-mode) decision of an OpenCode session and your answers on its cards, for `/auto-mode-eval` and `/auto-mode-improve`. Stored only on this machine, in the `auto-mode-log` folder of the daemon's config folder. It can contain commands and file contents from your sessions. Off: nothing new is written, existing files stay. |
| Decision log size limit (MB) | From 1 to 1000, default 20. Past the limit the log starts a new file and keeps the previous one. |

### Codex (experimental)

For the [Codex engine](../features/codex). It has never been tested with a real Codex account.

| Setting | Does |
| --- | --- |
| **Use Codex** | Turns the engine on, at once. Off by default. Turned off, Codex sessions are hidden and nothing is deleted. |
| Codex binary path | Where to find `codex` (0.179.0 or newer). Empty: `codex` on the PATH. |
| **Account** | Shows the login of Codex, signs in and signs out ([Sign in](../features/codex#sign-in)). claude-ui keeps no key and no login. |

The model of an [inline task](../features/inline-tasks) in a Codex session is **Codex model** under **Settings › Sessions › Features**; a project can override it. It also applies on a [side](../features/wsl-docker) that knows this setting.

While Codex is on, it is also a **Commit message engine** in **Settings › Files & Git**, with its own row **Commit message Codex model** (empty: the default of Codex). See [Commit message engine](../features/git#commit-message-engine).

## Jira

One Jira connection for the **Ticket** tab of [Create worktree](../features/projects#create-a-worktree). Branch template and Ticket filter sit in the collapsed **Advanced** block at the end.

| Setting | Does |
| --- | --- |
| Jira URL | Cloud: `https://<site>.atlassian.net`. Data Center or Server: the https address of your Jira (http only for `localhost` and `127.0.0.1`). Changing the host clears the saved token. |
| Email | Your Atlassian account email. Only for Jira Cloud. |
| API token / Personal access token | Cloud: an API token from id.atlassian.com › Security › API tokens. Data Center or Server: a personal access token from your Jira profile. Saved on the daemon's computer only (`secrets.json`), never shown again: the row then says **Token set**, with **Replace** and **Clear**. |
| Branch template (in **Advanced**) | How a ticket names its branch. Default `{type}/{key}-{summary}`: `{type}` is `bugfix` for a Bug, `feature` for a Story, Task or New Feature, else empty; `{key}` is the ticket key; `{summary}` is the summary, shortened. |
| Ticket filter (JQL) (in **Advanced**) | The tickets the Ticket tab lists, e.g. `project = ABC AND statusCategory != Done`. Typed text searches inside it; a key or ticket URL ignores it. Empty: your open tickets. |
| Test connection | Shows "Connected as *your name*" or the error. |

## Files & Git

### Git repositories

The same settings as VS Code's Git extension, with the same names and values. They apply to every project and decide which repositories the repository selector and the file tree marks find. Repositories are scanned one folder deep, at most 10 submodules are listed, and a repository in a parent folder always opens.

| Setting | Does |
| --- | --- |
| Auto repository detection | `true` (default), `subFolders`, `openEditors` or `false`. |
| Repository scan ignored folders (in **Advanced**) | Folder names skipped while scanning. Default `node_modules`. |
| Scan repositories (in **Advanced**) | Extra paths to search, relative to the project folder. |
| Ignored repositories (in **Advanced**) | Repositories to leave out. |
| Detect submodules (in **Advanced**) | Find submodules. |
| Ignore submodules (in **Advanced**) | Ignore submodule changes in the file tree. |

### Commit message

| Setting | Does |
| --- | --- |
| Commit message engine | `claude` (default), `opencode` or `codex` (while Codex is on): which engine writes the commit message ([Commit message engine](../features/git#commit-message-engine)). A Project can override it. |
| Commit message model (Claude) | Model used by Claude. Default `haiku`. Empty: the default. |
| Commit message model (OpenCode) | Model used by OpenCode, as `provider/model`. Needed for the engine `opencode`, and for the fallback when Claude is not logged in. |
| Commit message instruction | What Claude is asked when it writes a commit message for the checked files ([Git operations](../features/git#commit-message-instruction)). Empty: the built-in instruction. |
| Keep commit message generator warm | Keeps one Claude process ready for Generate (faster start, one idle process). Claude only. Off by default. |
| Commit message instruction for *project* | Only for that project; wins over the instruction above. Empty: use the instruction above. |

### Local history

| Setting | Does |
| --- | --- |
| Keep local history | On by default. Keeps the previous content of a file each time you save it, Claude edits it or a git action replaces it, so you can compare and restore it from the Timeline in [Files](../features/timeline#local-history-file-timeline). Up to 50 entries and 256 KB per file, in the daemon's config folder. |
| Excluded paths | Glob patterns of files that never get a history, matched on the absolute path with `/` separators. Example: `**/dist/**`. |

### Open in app

**Editor command** and **Name in the menu** add your own program to the file menus (**Open in** *name*). Use `{path}` for the file or folder and `{root}` for the session folder. Only a browser on the daemon's computer can change it; other browsers see it read-only. See [Files](../features/files#open-in-the-file-manager-an-editor-or-the-default-app).

## Sides

Shown when a WSL distro, container or SSH host is listed. This computer is always listed, with a pencil button for its [name and icon](../features/projects#custom-names-and-icons). Per side:

| Setting | Does |
| --- | --- |
| Start with Claude UI | Starts the side with Claude UI, from the next start. Off also removes the side's projects from the sidebar. |
| Update automatically | Installs a new Claude UI build from the bundle. Needs Start with Claude UI. |
| Update | Shown when the Claude UI on an SSH host is older than yours: runs `claude-ui update` there. |

A Hub that Claude UI started on a side keeps running for 30 minutes with no Claude UI attached, no browser connected and no turn running; a Hub you started there never ends by it. See [WSL, Docker & SSH](../features/wsl-docker).

## Launcher

Start options of claude-ui on the daemon's computer. They apply from the next start; a command-line flag or an environment variable of that start wins (see [CLI flags](cli)).

| Setting | Does |
| --- | --- |
| Launcher shortcut | Adds Claude UI to Applications (macOS), the app menu (Linux) or the Start menu (Windows). A click opens claude-ui in the installed app (PWA) when there is one, else in the browser, when it runs; else it starts in a terminal window. Same as `claude-ui launcher install` / `uninstall` in a terminal. |
| Port | Port of the web UI. Default 4280. |
| Roots | Directories claude-ui may open. Empty: the home directory. |
| Open browser at start | Opens the web UI in this computer's installed app (PWA) if there is one, else in its browser, at start. |
| Tailscale | Serves on your tailnet and prints the https link. |
| LAN | Also listens on the local network, plain HTTP. Read the warning in the dialog. |
| Allow bypass permissions | Offers the Bypass permissions mode. |
| Check for updates | Checks npm for a newer version at start. |
| Desktop notification on this computer | A desktop notification when no browser has push on. |

## Help & diagnostics

### Guide

**Guided tour:** restart the short tour of projects, tabs, files, changes, git graph and terminal.

### About

The version of the web app and of the daemon. Include both in a bug report.

### Performance

| Setting | Does |
| --- | --- |
| Performance monitor | Measures responsiveness on the daemon's computer. Durations and counts only; nothing leaves the computer. Below it: the results, **Clear** and **Export JSON**. |

### Browser logs

**Keep browser logs**: errors, warnings and messages of this browser, kept on this device for 7 days (at most 5000 entries). Pairing tokens are removed; nothing is sent anywhere.

## Not in Settings

- **Mode:** the theme button at the top right cycles System → Light → Dark, inside the colour theme you picked in Settings › Appearance.
- **Model, mode, effort:** per session, in the [prompt box](../features/prompt-box).
- **Server options** (port, roots, remote access): [CLI flags](cli).
