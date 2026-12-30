# Assistant

The **Assistant** is a built-in session that operates claude-ui for you: it looks at your projects and sessions, starts and steers other sessions, watches them and tells you when one finishes or needs you, and changes settings. It is not a project and not a [coordinator](orchestration). It has **no access to a project until you approve it**.

![The Assistant open over a session from the round button, answering which sessions are working](/screenshots/assistant.png)

## How to use

1. Click **+** on the pinned **Assistant** group in the sidebar, under Focus. Or click the round Assistant button at the bottom right of the page (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>A</kbd>, <kbd>Cmd</kbd>+<kbd>Alt</kbd>+<kbd>A</kbd> on macOS) to open it over the current page. On a phone, use the Assistant button in the drawer.
2. Pick the engine and model in the new draft like in New session: Claude, or OpenCode.
3. Ask in plain words, for example: "Which sessions wait for me?", "Start a session in *project* that fixes the failing test and tell me when it is done", "Where do I turn on notifications?", "Every weekday at 9, triage the new issues in *project*".
4. When the Assistant needs a project it has no access to, a card asks you to **Approve** or **Deny**.

## Access

- Each project has **Assistant access** in Project settings: on or off. The default is off. A project without access is only named; its sessions, files, logs and settings stay hidden from the Assistant.
- Access applies to a folder inside the project and to its worktrees. A nested project never takes its parent's access.
- On OpenCode, access is per provider: a session on one provider does not give access to another.
- The Assistant can ask for access to several projects in one card. A project of a connected [side](wsl-docker) is listed with its side; the card names it.
- Once you give access to a project of a side, the Assistant can read its sessions and git changes. The side needs the same Claude UI version.
- The Assistant reads git changes only when every project you added in that repository has access: git shows the whole repository.
- The Assistant cannot change access itself, and cannot read tokens or secrets. It cannot loosen OpenCode Auto mode, the launcher options or the permission mode to bypass.

## What it can do

| Area | Examples |
| --- | --- |
| Look | List projects and sessions, read a transcript, search transcripts, git status and diff, usage |
| Drive | Start, send to, interrupt, close, configure, fork, rewind, rename, archive and delete sessions of projects with access. Sending to many sessions at once shows one card with a row per session; untick the rows you do not want |
| Schedule | Create, change, pause, run and delete scheduled tasks of projects with access, or one that runs in the Assistant itself and covers [several projects](scheduled-tasks#work-across-several-projects), and say what their runs did. Each change asks for your permission and shows the project, the schedule, the permission mode and the whole prompt. Of a task that continues an existing session it changes only the name and the times. This works also for projects on connected WSL, Docker and SSH machines that have Assistant access; the card then names the machine |
| Watch | Be woken when a watched session finishes, asks a question, needs a permission or fails. A session the Assistant starts is watched by default |
| Settings | Read and change settings, project settings, projects, worktrees and sides. A change asks for your permission |
| Mods, MCP, skills | List, install, enable or disable them (user scope) |
| Help | Read these docs, open a Settings group or a session for you (`ui_open`), check your setup (Claude CLI, login, first project, OpenCode, sides) |
| Debug | Read the daemon log, check health, draft a GitHub issue as a pre-filled link. The draft has secrets, emails, IPs and home paths removed and nothing is sent |

## Sessions it started or watches

- A prompt the Assistant sent shows a **from Assistant** caption. The sidebar row has a bot icon and the session header an **Assistant** chip.
- The Assistant never answers a session's question, plan approval or permission request. Those requests show in the Assistant chat, in a strip **Waiting for you in watched sessions**, and you answer them there or in the session.
- The Assistant header shows **Watching N**. Open it to see the watched sessions and click **Unwatch**, or **Unwatch all**. On a watched session the header chip **Watched** and the menu item **Stop Assistant watch** do the same.

## Codex sessions {#codex}

While [Codex](codex) (experimental) is on, the Assistant can start and steer Codex sessions, and its setup check says when Codex is missing, too old or signed out. The Assistant itself runs on Claude or OpenCode only.

## Good to know

- The Assistant has its own folder in the [config folder](../reference/cli#files) and reads only your user-level Claude settings, skills, plugins and MCP servers, not a project's `CLAUDE.md`.
- It keeps notes between turns (`notes_write`) so a long conversation stays on track.
- The Assistant button hides in **Settings › Appearance › Assistant bubble**. It is not shown in a popup window or on a screen narrower than 640 px (use the drawer button there).
- `/clear` works in the overlay as in a tab: it shows the new session. New conversation starts a new Assistant session in the overlay. `/btw` does not work in it.
- On OpenCode, the tools for mods, MCP servers and skills change Claude Code's settings, not OpenCode's.
