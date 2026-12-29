# Command palette

One search box for commands, sessions, files and message text.

![The command palette](/screenshots/palette.png)

## How to use

1. Press <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>⌘</kbd> <kbd>K</kbd> on Mac), or <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>, or click the search icon at the top right.
2. Type a few letters.
3. Pick a row with the arrows and press <kbd>Enter</kbd>.

## What it finds

| Group | Examples |
| --- | --- |
| **Commands** | New session, New worktree…, Toggle terminal, Show git graph, Toggle signal only, Open settings, Show guide, Open Focus, Stop, Change model, Change thinking effort, Change permission mode, Rewind, Switch Claude account…, Open in file manager, Add file to prompt, Add selection to chat, Open file by path…, New project…, Clone repository…, Switch workspace…, New workspace…, Edit workspace…, Open Scheduled, New scheduled task, Toggle Assistant, Ask aside, Jump to message, Fork from message (Claude: Fork session), Rename session, Quick compact, Export transcript, Open session in popup window, Move files to popup window, Show thinking, Show timestamps, Instruction files, Status, Usage |
| **Git** | Git: Commit, Git: Push, Git: Rollback…, Git: New branch…, Git: Checkout…, Git: Smart checkout…, Git: Stash…, Git: Annotate (Blame), Git: Merge…, Git: Rebase… |
| **Customize** | MCP servers, Slash commands, Manage plugins, Manage addons |
| **Sessions** | Your sessions, newest first |
| **Files** | Files of the current project |
| **Messages** | Text inside your sessions, newest first |

## Good to know

- Only commands that make sense right now are listed. For example, Rewind is hidden while Claude works. Commands of a session show only while a session is open, and only when its engine has them. **Instruction files** and **Usage** can also show on the New session tab.
- The git commands show in a git repository. Rollback, Checkout, Merge and Rebase open the matching dialog or the branch list in the Git graph, so you pick the branch there. **Add selection to chat** shows while diff lines are selected in Changes, and **Switch Claude account…** with two or more accounts.
- Many commands have no default key; the [Keyboard shortcuts](../reference/shortcuts#commands-without-a-default-key) page lists them. Bind one in **Keyboard shortcuts**.
- **Move … to popup window** moves a kind of pane; **Open session in popup window** moves the session. See [Panes & layout](panes#a-popup-window).
- Each command shows its keyboard shortcut. All of them are on the [Keyboard shortcuts](../reference/shortcuts) page.
- To open a file directly, <kbd>Ctrl</kbd>+<kbd>P</kbd> (**Open file**) is faster.
