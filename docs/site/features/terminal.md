# Terminal

A real terminal in the session's folder, docked at the bottom of the window by default. It can also sit in the side panel or as a tab in the main area. It runs on the daemon's computer.

![Two terminals in the bottom panel, the second one showing test output](/screenshots/terminal.png)

## How to use

1. Press <kbd>Ctrl</kbd>+<kbd>`</kbd> to show or hide the terminal (or the terminal button in the side panel).
2. Type commands like in any terminal.
3. Click **+** (**New terminal**, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>`</kbd>) for another one. Each gets a tab in the row above the terminal: Terminal 1, Terminal 2…

## Which shell

| System | Shell |
| --- | --- |
| Linux, macOS | `$SHELL`, else `bash` |
| Windows | `SHELL` if it names a Windows file, else `pwsh`, else Windows PowerShell, else `cmd.exe` |
| WSL or Docker session | The shell of that side |

For Git Bash on Windows, set `SHELL` to `C:\Program Files\Git\bin\bash.exe` before you start claude-ui.

## Good to know

- The terminal is a [pane](panes): it sits in the bottom panel, under the session and the side panel. The bottom panel resizes and maximizes. A move of its tab (tab menu) puts it in the side panel or the main area.
- In the main area the terminals of a project are one tab ("Terminal · *project*") that stays while you work in another project. After a reload each folder shows the terminal you selected in it.

- Terminals live in the daemon. They survive a page reload or a lost connection, and the last output is replayed.
- A shell starts only when you open the terminal (Toggle terminal, New terminal, or a click on its tab), never on a reload, a session or project switch, or a reconnect. A terminal you left open shows again only while its folder has running shells, and then it does not take the focus.
- Select output and click **Add to chat** (in the menu next to the selection, or in the right-click menu) to put it in the prompt box as a code block with the terminal's name and folder. The block keeps the last 8,000 characters of a longer selection. Right click also has **Copy** and **Paste**; <kbd>Shift</kbd>+right click shows the browser's own menu, and a program that uses the mouse (vim, tmux) keeps the right click.
- Plain <kbd>Ctrl</kbd>+letter keys go to the shell. App shortcuts with <kbd>Alt</kbd> still work.
- Up to 8 terminals per browser tab, 32 in total.
- Nerd Font icons (as used by many shell prompts) display correctly.
- On Linux and WSL the terminal needs a C++ toolchain at install time. See [Install](../guide/install).
- An agent can open a terminal in this panel for its project (`terminal_open`) and close the ones it opened (`terminal_close`). The new tab does not take the selection or the focus. Neither runs a command, so no permission card shows; `terminal_run` still asks. It gets the same shell as a terminal you open, at most 4 per project.
