# Sessions & tabs

A **session** is one conversation with Claude in one folder. Sessions run in the daemon, so they keep going when you close the browser.

## How to start a session

1. Click **New session** (or press <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>).
2. Pick the project, model, mode and effort in the prompt box. The project chip opens a popup with a search field: type to filter the added projects by name, path or Side ("No projects match" when none does). **Open project…**, **New project…** and **Clone repository…** stay below the list (see [Projects](projects#new-project-and-clone)).
3. Type your prompt and press <kbd>Enter</kbd>.

To start in a specific project, use the **+** on that project's row in the sidebar.

On a wide screen (1024px and up), the New session tab already shows the project's side panel and bottom panel, so nothing moves when you send the first message. Files, Graph and Terminal work as in a session, and Changes shows "No changes yet". Picking another project in the prompt box switches the panels to it.

![The New session tab with the Changes panel and a terminal](/screenshots/new-session.png)

## How to find a session

- Type in **Search sessions** at the top of the sidebar. It matches title, project and branch.
- Type `@` to filter: project, side, branch, engine, status. Pick a filter, then a value; it becomes a chip. Different filters combine with AND, values of one filter with OR. Typing `@project=my-app` works too.
- To search inside messages, open the [command palette](palette) (<kbd>Ctrl</kbd>+<kbd>K</kbd>) and type.
- Type `/resume` in the prompt box to search the sessions of the current project; it fills a project chip.

## Session menu

Hover a session row and click `⋯`:

| Item | Does |
| --- | --- |
| Rename | Changes the title. |
| Archive / Unarchive | Hides the session from the list without deleting it. |
| Quick compact | Digests the session into a new one ([Quick compact](#quick-compact)). Off until the session has a transcript. |
| Continue on Side… | Moves the work to a new session on another Side ([Continue on Side](#continue-on-side)). Listed with more than one Side; off while a turn runs. |
| Copy session ID | Copies the ID. |
| Close tab | Closes its tab, while one is open. |
| Delete… | Deletes the session and its history for good (asks first). |

The same menu opens with a right click. See [Context menus](context-menus).

## Quick compact {#quick-compact}

Shrinks a long session without asking a model to rewrite it (the Engine's own `/compact` does that). Works for Claude Code, OpenCode 1 and OpenCode 2. Claude Code and OpenCode 1 compact the session in place: it keeps its ID, so workers and background reports keep arriving. OpenCode 2 makes a new session. So does OpenCode 1 when its database does not fit; the toast then starts with "In place was not possible" and the reason. Choose **Quick compact** in the session menu, or type `/quick-compact` alone in the prompt box (it is never sent to the Engine).

- Claude Code and OpenCode 1: the card **Compacted in place** appears in the same conversation, and the next message sees only the digest and what follows. Messages you send meanwhile wait and go out when it is done. It is refused while a terminal Claude Code has the session open.
- OpenCode 2 (and OpenCode 1 when in place is not possible): the new session opens at once, with the same Engine, folder, model, effort and permission mode. Its first message is the digest. The old session is archived and its tab gives its place to the new one (Unarchive in the sidebar brings it back). If a background task of the old session still runs, the old session stays open beside the new one and is archived when the task ends. Sending a message in the old session before that cancels the archive.
- The **digest** is shown as a folded card with the size (about tokens); in a new session it links to the source. **Show digest** unfolds it.
- The digest keeps the user and assistant text and one line per tool call with its input. Tool outputs and long inputs are saved as files that the new session can read; the line names the file. The most recent part stays word for word.
- The digest is limited to 30 % of the model's context window. Over the limit, old tool lines collapse into counts; if still over, a small model condenses only the oldest part (the card says **oldest part summarised**). Under the limit no model runs.
- In a new session workers of the session move to it and report there. While a turn runs the item is disabled ("Turn running"). In place (Claude Code, OpenCode 1) a running background task disables it too ("Background task running"). For a new session a dialog asks first: the task keeps running in the old session and reports there; the old session opens beside the new one and is archived when the task ends.
- A progress toast shows while the digest is built and ends with the run, also for a project in a deep folder path. A failure shows **Quick compact failed** with the reason, and no half-made session stays.

**On a cold cache.** A prompt to a session that has been idle past its prompt cache (1 hour on a subscription, 5 minutes with an API key) rewrites the whole context into the cache. When the context is also over 70 %, and the session is idle and has not been compacted since your last prompt, the prompt box can compact in place first (Claude Code, and OpenCode 1 with an Anthropic model). With the setting **Quick compact on a cold cache** on **Ask**, a choice shows above the box: "Cache expired. Quick compact first?" with **Compact and send** and **Send** (Esc sends). Tick **Don't ask again** to turn the pick into the setting. If the compact is busy or fails, the prompt is still sent and the toast gives the reason.

## Continue on Side {#continue-on-side}

Moves the work of a session to a new session on another Side (a WSL distro, a Docker container, an SSH host), on the same branch. Choose **Continue on Side…** in the session menu. The dialog has four steps:

1. **Target**: pick a ready Side. Claude UI finds the same project there by its repository (else by its Label). Without one, it offers to clone the repository to a folder you choose.
2. **Handoff**: the agent writes a handoff (goal, done, left, decisions, open questions, files, how to verify). Read it, edit it, regenerate it.
3. **Materials**: your uncommitted files are committed and the branch is pushed so the other Side can get it. Nothing is committed or pushed until you click **Commit and push** (the click is always needed; Bypass permissions mode only changes the text); the dialog shows the exact command.
4. **Start**: the branch is checked out on the Side (a new worktree when the main checkout is busy or has changes), a session starts there, files the handoff names are copied, and the handoff is sent as its first message.

Both sessions link to each other: the new one starts with a card **Continued from …**, the old one shows **Continued on …** at the handoff. The old session keeps running; nothing in it is stopped or closed.

## Tabs

Right-click a tab for **Close others**, **Pin tab**, **Reveal in sidebar** and more: [Context menus](context-menus). To show two sessions at once, see [Split view](split-view). To close many tabs by rule, see [Clean up](clean-up).

Each open session is a tab at the top. Tabs are grouped by project, like Chrome tab groups. A repository that is open on several Sides is one group, not one per Side, while **Merge sides of one repository** is on (see [Merged repository group](projects#merged-repository-group)). In such a group a Side badge replaces the icon of each tab: a running or needs-input mark stays before the badge, an unread dot sits on it. The tab tooltip names the Side and the Engine.

![Tabs grouped by project: the demo-shop group open, the demo-api group collapsed to its chip](/screenshots/sessions.png)

| To | Do |
| --- | --- |
| Switch tab | Click it, or <kbd>Alt</kbd>+<kbd>1</kbd>…<kbd>8</kbd> (<kbd>⌃</kbd> <kbd>1</kbd>…<kbd>8</kbd> on Mac). <kbd>Alt</kbd>+<kbd>9</kbd> goes to the last tab. |
| Close a tab | Its **×**, or <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>W</kbd> |
| Close a whole group | Middle-click the group chip, or right-click it › **Close group** |
| Reorder | Drag a tab or a group chip |

With **Compact tabs** on, each group shows only its chip: hover or click it to pick one of its tabs, and right-click it for the group actions ([Context menus](context-menus#group-chips)).

More tab keys (reopen a closed tab, close a group): [Keyboard shortcuts](../reference/shortcuts).

On a phone, tap the tab switcher to see all tabs. Swipe a row left to close it. Swipe up or down on the switcher to go to the previous or next tab: the tab name follows your finger and settles on the next tab, or springs back.

## Good to know

- A session whose transcript file was deleted outside claude-ui leaves the list and its tab closes, as after **Delete…**.
- `/clear` (or `/reset`, `/new`) starts a fresh session in the same tab and keeps what you typed.
- **Idle close:** a session that no tab shows closes its Claude process after 10 minutes idle. It stays in the list. The next prompt resumes it. Change the time with [`CLAUDE_UI_IDLE_CLOSE_MINUTES`](../reference/cli#environment-variables).
- Change how tabs group (by project, by worktree, or none) and turn on **Compact tabs** in [Settings › Layout › Tabs](../reference/settings#tabs).
- Sidebar grouping **Worktree** and **Project** (also in the sidebar options menu), and "Show only sessions that need attention", are in [Settings › Layout › Sidebar](../reference/settings#sidebar).
